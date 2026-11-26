# renewal360.in (static site)

Plain HTML/CSS/JS built by a small Node script. No dependencies. Replaces the React app in the repo root.
Plan and targets: [../docs/seo-rebuild-plan-2026-11.md](../docs/seo-rebuild-plan-2026-11.md).

## Work on it

```
npm run dev      # http://localhost:4322, rebuilds on save
npm run build    # writes dist/
python scripts/check.py   # crawler check: text, one H1, canonical, JSON-LD, broken links, long dashes
```

The build fails on a long dash and warns when a search title or description is out of range.

## Where things live

| What | Where |
|---|---|
| Site settings (app URL, email, profiles for `sameAs`, IndexNow key) | `src/site.mjs` |
| Layout, header, footer, schema helpers | `src/layout.mjs` |
| Pages | `src/pages/*.mjs` |
| FAQ answers (used on home, pricing, FAQ) | `src/pages/faq-data.mjs` |
| Blog posts, search titles, per-post CSS | `src/blog/` (`posts.json`, `seo.json`, `posts/`, `styles/`) |
| Terms and privacy text | `src/legal/terms.html` |
| Product tour chapters and transcript | `src/data/tutorial.json` |
| Images and videos | `public/img`, `public/video` |
| nginx | `deploy/renewal360.in.nginx.conf` |

Forms (trial sign-up, Google sign-up, talk to us, set password) call the app at `site.appUrl` (copilot.renewal360.in), so they only work while the app is up.

## Release (needs the owner's OK)

From the repo root on your laptop (needs `~/.ssh/gcp_key`, Node and Python):

```
bash site/deploy/deploy.sh               # build, check, server security preflight, upload, nginx, switch, live check, IndexNow
bash site/deploy/deploy.sh --rollback    # point the site back at the previous release
```

It keeps the last 5 releases in `/var/www/renewal360/releases/`; `dist` is a symlink switched in one atomic rename, and a failed live check switches straight back. If the server's nginx config was edited by hand, the script shows the difference and asks before replacing it: copy any server-only lines into `deploy/renewal360.in.nginx.conf` first. After a big content change, also resubmit `https://renewal360.in/sitemap.xml` in Search Console (`sc-domain:renewal360.in`).

The VM itself (hardening, nginx default server, certificates, the app) is set up by `scripts/startup.sh` in the renewal_copilot repo.

Never remove `public/googlea03baa7136a2a67e.html` (Search Console verification) or the IndexNow key lines in the nginx config.
