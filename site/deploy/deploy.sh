#!/bin/bash
# Release renewal360.in (the static site in site/) to the VM. Run from the repo, on your laptop:
#
#   bash site/deploy/deploy.sh                 # build, check, upload, switch, verify, IndexNow
#   bash site/deploy/deploy.sh --rollback      # point the site back at the previous release
#   bash site/deploy/deploy.sh --no-indexnow   # skip the search-engine ping
#
# Layout on the server: /var/www/renewal360/releases/<timestamp>/ and dist -> releases/<live>.
# The switch is one atomic rename; if the live check fails, it switches straight back.
set -euo pipefail

HOST="${R360_HOST:-pratik@136.111.136.219}"
KEY="${R360_KEY:-$HOME/.ssh/gcp_key}"
WEB=/var/www/renewal360
SITE_URL=https://renewal360.in
KEEP=5
INDEXNOW=1
ROLLBACK=0
while [ $# -gt 0 ]; do
    case "$1" in
        --rollback) ROLLBACK=1; shift ;;
        --no-indexnow) INDEXNOW=0; shift ;;
        --keep) KEEP="${2:?--keep needs a number}"; shift 2 ;;
        -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
        *) echo "Unknown argument: $1 (try --help)"; exit 1 ;;
    esac
done

SITE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SSH=(ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=20 "$HOST")
step() { echo ""; echo "== $* =="; }
remote() { "${SSH[@]}" "$@"; }

live_check() {   # live_check -> 0 when the site serves the expected release
    local code h1
    code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 "$SITE_URL/") || return 1
    [ "$code" = 200 ] || { echo "home page: HTTP $code"; return 1; }
    h1=$(curl -s -m 20 "$SITE_URL/" | grep -c '<h1') || true
    [ "${h1:-0}" -ge 1 ] || { echo "home page has no <h1>"; return 1; }
    for p in /pricing /product /blog /sitemap.xml /llms.txt /index.md /googlea03baa7136a2a67e.html; do
        code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 "$SITE_URL$p")
        [ "$code" = 200 ] || { echo "$p: HTTP $code"; return 1; }
    done
    code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 "$SITE_URL/this-page-does-not-exist")
    [ "$code" = 404 ] || { echo "unknown page: HTTP $code (expected 404)"; return 1; }
    echo "live check: ok"
}

if [ "$ROLLBACK" -eq 1 ]; then
    step "Rollback"
    remote "set -e; cd $WEB; cur=\$(basename \"\$(readlink dist)\"); prev=\$(for r in \$(ls -1 releases | sort); do [[ \"\$r\" < \"\$cur\" ]] && [ -f releases/\$r/index.html ] && echo \$r; done | tail -1)
        [ -n \"\$prev\" ] || { echo 'no previous release'; exit 1; }
        ln -sfn releases/\$prev dist.new && mv -T dist.new dist && echo \"dist: \$cur -> releases/\$prev\""
    live_check
    exit 0
fi

step "1. Build and check (from $(git -C "$SITE_DIR" rev-parse --abbrev-ref HEAD) @ $(git -C "$SITE_DIR" rev-parse --short HEAD))"
if [ -n "$(git -C "$SITE_DIR" status --porcelain -- . 2>/dev/null)" ]; then
    echo "NOTE: site/ has uncommitted changes; they will be deployed but are not in git yet."
fi
cd "$SITE_DIR"
SITE_OUT=dist-release node scripts/build.mjs
# First Python that really runs (on Windows "python3" can be a Store placeholder).
PY=""
for c in python3 python py; do
    if command -v "$c" >/dev/null && "$c" -c 'import sys' >/dev/null 2>&1; then PY="$c"; break; fi
done
[ -n "$PY" ] || { echo "No working Python found for scripts/check.py"; exit 1; }
PYTHONIOENCODING=utf8 "$PY" scripts/check.py dist-release | tail -3
[ -f dist-release/googlea03baa7136a2a67e.html ] || { echo "Search Console verification file missing from the build"; exit 1; }

step "2. Server preflight"
remote 'w=0
[ -f /var/run/reboot-required ] && { echo "WARN reboot pending"; w=1; }
n=$(apt list --upgradable 2>/dev/null | grep -ci security || true); [ "${n:-0}" -gt 0 ] && { echo "WARN $n security update(s) waiting"; w=1; }
systemctl is-active --quiet fail2ban || { echo "WARN fail2ban not running"; w=1; }
sudo -n sshd -T 2>/dev/null | grep -qi "^passwordauthentication no" || { echo "WARN SSH password login is on"; w=1; }
[ -L /etc/nginx/sites-enabled/00-default ] || { echo "WARN no default nginx server for unknown hostnames"; w=1; }
d=$(df --output=pcent / | tail -1 | tr -dc 0-9); [ "$d" -gt 85 ] && { echo "WARN disk ${d}% full"; w=1; }
[ $w -eq 0 ] && echo "preflight: clean" || true'

TS=$(date +%Y%m%d-%H%M%S)
step "3. Upload release $TS"
tar -C dist-release -czf - . | remote "mkdir -p $WEB/releases/$TS && tar -xzf - -C $WEB/releases/$TS && test -f $WEB/releases/$TS/index.html && echo \"uploaded: \$(find $WEB/releases/$TS -type f | wc -l) files\""

step "4. nginx config"
# Compare and upload with Unix line endings (a Windows checkout has CRLF). If the server's
# copy differs, show the difference first: someone may have edited it on the server, and
# that edit belongs in deploy/renewal360.in.nginx.conf or it is lost here.
CONF_LF="$(mktemp)"; tr -d '\r' < deploy/renewal360.in.nginx.conf > "$CONF_LF"
if remote "cat /etc/nginx/sites-available/renewal360.in" | cmp -s - "$CONF_LF"; then
    echo "unchanged"
else
    echo "server copy differs from the repo (lines starting '<' exist only on the server and will be REMOVED):"
    remote "cat /etc/nginx/sites-available/renewal360.in" | diff - "$CONF_LF" | sed 's/^/   /' || true
    if [ -t 0 ] && [ "${R360_YES:-0}" != 1 ]; then
        read -r -p "Replace the server's nginx config with the repo version? [y/N] " ans
        [ "$ans" = y ] || { echo "Stopped. Copy any server-only lines into deploy/renewal360.in.nginx.conf and run again."; exit 1; }
    fi
    scp -q -i "$KEY" "$CONF_LF" "$HOST:/tmp/renewal360.in.conf"
    # On a fresh VM (scripts/startup.sh) there is no old copy yet; the site is enabled here.
    remote "set -e; S=/etc/nginx/sites-available/renewal360.in; mkdir -p ~/nginx_backup; had=0
        [ -f \$S ] && { cp \$S ~/nginx_backup/renewal360.in.$TS; had=1; }
        sudo cp /tmp/renewal360.in.conf \$S; rm -f /tmp/renewal360.in.conf
        sudo ln -sfn \$S /etc/nginx/sites-enabled/renewal360.in
        if sudo nginx -t 2>/dev/null; then sudo systemctl reload nginx; echo 'installed and reloaded'
        elif [ \$had = 1 ]; then sudo cp ~/nginx_backup/renewal360.in.$TS \$S; echo 'nginx test FAILED, old config kept'; exit 1
        else sudo rm -f /etc/nginx/sites-enabled/renewal360.in; echo 'nginx test FAILED (is the renewal360.in certificate there? scripts/startup.sh gets it)'; exit 1; fi"
fi

step "5. Switch"
PREV=$(remote "readlink $WEB/dist || true")
remote "cd $WEB && ln -sfn releases/$TS dist.new && mv -T dist.new dist && echo \"dist: $PREV -> releases/$TS\""
echo "$TS" > .last_release

step "6. Live check"
if ! live_check; then
    echo "LIVE CHECK FAILED: switching back to $PREV"
    remote "cd $WEB && ln -sfn $PREV dist.new && mv -T dist.new dist"
    live_check || true
    exit 1
fi

step "7. Keep the last $KEEP releases"
remote "cd $WEB/releases && live=\$(basename \$(readlink $WEB/dist)) && ls -1 | sort | head -n -$KEEP | grep -v -x \"\$live\" | while read -r r; do rm -rf \"\$r\" && echo \"removed \$r\"; done; echo \"kept: \$(ls -1 | tr '\n' ' ')\""

if [ "$INDEXNOW" -eq 1 ]; then
    step "8. IndexNow"
    node scripts/indexnow.mjs || echo "IndexNow ping failed (the release is live; run node scripts/indexnow.mjs later)"
fi

echo ""
echo "Released $TS to $SITE_URL. Roll back with: bash site/deploy/deploy.sh --rollback"
