(function () {
  "use strict";
  document.documentElement.classList.add("js");
  var API = document.documentElement.getAttribute("data-api") || "https://app.renewal360.in";

  // Header border once the page scrolls
  var header = document.querySelector(".site-header");
  var onScroll = function () { header && header.classList.toggle("scrolled", window.scrollY > 8); };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // Mobile menu
  var btn = document.querySelector(".menu-btn");
  var menu = document.getElementById("mobile-nav");
  if (btn && menu) {
    btn.addEventListener("click", function () {
      var open = btn.getAttribute("aria-expanded") === "true";
      btn.setAttribute("aria-expanded", String(!open));
      btn.setAttribute("aria-label", open ? "Open menu" : "Close menu");
      menu.hidden = open;
    });
  }

  // Reveal on scroll
  var items = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -40px 0px", threshold: 0.01 });
    items.forEach(function (el) { io.observe(el); });
  } else {
    items.forEach(function (el) { el.classList.add("in"); });
  }

  // LinkedIn ad click id, kept for 30 days so a trial can be credited to the ad.
  var AD_KEY = "r360_li_fat_id";
  try {
    var li = new URLSearchParams(location.search).get("li_fat_id");
    if (li) localStorage.setItem(AD_KEY, JSON.stringify({ id: li, t: Date.now() }));
  } catch (e) { /* storage blocked */ }
  var adClick = function () {
    try {
      var v = JSON.parse(localStorage.getItem(AD_KEY) || "null");
      if (v && Date.now() - v.t < 30 * 864e5) return { li_fat_id: v.id };
    } catch (e) { /* storage blocked */ }
    return null;
  };

  // Count the page view: the page and the site the visitor came from, nothing
  // about them. No cookie, and none is sent. Only on the live site.
  try {
    var nav = (performance.getEntriesByType("navigation")[0] || {}).type;
    if (/^(www\.)?renewal360\.in$/.test(location.hostname) && !navigator.webdriver && nav !== "reload") {
      fetch(API + "/api/website/visit", {
        method: "POST", mode: "no-cors", credentials: "omit", keepalive: true,
        body: JSON.stringify({
          path: location.pathname.slice(0, 200),
          from: document.referrer ? new URL(document.referrer).hostname : "",
          tag: (new URLSearchParams(location.search).get("utm_source") || "").slice(0, 60)
        })
      }).catch(function () { /* not counted */ });
    }
  } catch (e) { /* not counted */ }

  var noteOf = function (form) {
    var note = form.querySelector(".form-note");
    return function (msg, cls) { note.textContent = msg; note.className = "form-note " + (cls || ""); };
  };
  var emailOk = function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()); };
  var markBad = function (f, bad) { f.closest(".field").classList.toggle("invalid", bad); };
  var post = function (path, body) {
    return fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) throw new Error(d.message || d.detail || "That did not go through. Please try again.");
          return d;
        });
      });
  };

  // Start a trial: work email + company, or Google or Outlook. Terms must be ticked first.
  var trial = document.getElementById("trial-form");
  if (trial) {
    var say = noteOf(trial);
    var terms = trial.querySelector("#t-terms");
    var submit = trial.querySelector("button[type=submit]");
    var sso = trial.querySelectorAll("[data-sso]");
    var syncTerms = function () {
      submit.disabled = false;
      var p = new URLSearchParams({ terms: "1" });
      var ad = adClick();
      if (ad) p.set("li_fat_id", ad.li_fat_id);
      sso.forEach(function (a) {
        a.setAttribute("aria-disabled", String(!terms.checked));
        a.href = terms.checked ? API + "/api/auth/sso/" + a.dataset.sso + "/signup?" + p.toString() : "#";
      });
    };
    var termsBox = terms.closest(".check");
    var needTerms = function () {
      termsBox.classList.add("needed");
      terms.focus();
      say("Please tick the box to agree to the terms first.", "err");
    };
    terms.addEventListener("change", function () {
      termsBox.classList.remove("needed");
      if (terms.checked) say("");
      syncTerms();
    });
    syncTerms();
    sso.forEach(function (a) {
      a.addEventListener("click", function (ev) {
        if (!terms.checked) { ev.preventDefault(); needTerms(); }
      });
    });

    // After an email signup the form gives way to a "check your inbox" panel,
    // because the email can land in Spam and people need to know to look.
    var fields = trial.querySelector(".fields"), sent = trial.querySelector(".sent");
    var sentTo = "";
    var showSent = function (address) {
      sentTo = address;
      sent.querySelector(".sent-to").textContent = address;
      fields.hidden = true;
      sent.hidden = false;
    };
    trial.querySelector("#t-restart").addEventListener("click", function () {
      sent.hidden = true;
      fields.hidden = false;
      say("");
      trial.email.focus();
    });
    var resend = trial.querySelector("#t-resend");
    resend.addEventListener("click", function () {
      resend.disabled = true;
      say("Sending...");
      post("/api/trial/resend-activation?email=" + encodeURIComponent(sentTo), {})
        .then(function () { say("Sent again. Check Spam and Promotions too.", "ok"); })
        .catch(function (e) {
          var m = e.message || "";
          if (/already set/i.test(m)) return say("Your password is already set, so you can sign in now.", "ok");
          if (/few minutes ago/i.test(m)) return say("We sent one a few minutes ago. Please wait 10 minutes before asking again.", "err");
          say("That did not go through. Please try again, or write to contact@ganvix.in.", "err");
        })
        .finally(function () { setTimeout(function () { resend.disabled = false; }, 30000); });
    });

    trial.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (trial.website.value) return;
      if (!terms.checked) return needTerms();
      var email = trial.email, company = trial.company;
      var bad1 = !emailOk(email.value), bad2 = !company.value.trim();
      markBad(email, bad1); markBad(company, bad2);
      if (bad1 || bad2) { (bad1 ? email : company).focus(); return say("Please add your work email and company.", "err"); }
      submit.disabled = true;
      say("Setting up your trial...");
      var address = email.value.trim();
      post("/api/request-demo", { company_name: company.value.trim(), email_address: address, accepted_terms: terms.checked, ad_click: adClick() })
        .then(function (d) {
          trial.reset();
          syncTerms();
          if (/already have an account/i.test(d.message || "")) return say(d.message, "ok");
          say("");
          showSent(address);
        })
        .catch(function (e) { say(e.message + " You can also write to contact@ganvix.in.", "err"); })
        .finally(function () { syncTerms(); });
    });
  }

  // Talk to us: reaches a person.
  var talk = document.getElementById("talk-form");
  if (talk) {
    var sayT = noteOf(talk);
    talk.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (talk.website.value) return;
      var bad = false;
      ["name", "email", "company"].forEach(function (n) {
        var f = talk[n];
        var b = !f.value.trim() || (n === "email" && !emailOk(f.value));
        markBad(f, b);
        if (b && !bad) { f.focus(); bad = true; }
      });
      if (bad) return sayT("Please fill in your name, work email and company.", "err");
      var b2 = talk.querySelector("button[type=submit]");
      b2.disabled = true;
      sayT("Sending...");
      post("/api/talk-to-us", {
        company_name: talk.company.value.trim(), contact_person_name: talk.name.value.trim(),
        email_address: talk.email.value.trim(), phone_number: talk.phone.value.trim() || null, message: talk.message.value.trim() || null,
      })
        .then(function (d) { talk.reset(); sayT(d.message || "Thanks. We will reply within one business day.", "ok"); })
        .catch(function (e) { sayT(e.message + " You can also write to contact@ganvix.in.", "err"); })
        .finally(function () { b2.disabled = false; });
    });
  }

  // Set password (link from the trial email)
  var pw = document.getElementById("password-form");
  if (pw) {
    var sayP = noteOf(pw);
    var token = new URLSearchParams(location.search).get("token");
    if (!token) sayP("This page needs the link from your email. Open it from there.", "err");
    pw.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (!token) return sayP("This page needs the link from your email. Open it from there.", "err");
      var a = pw.password.value, b = pw.confirm.value;
      if (a.length < 8) { markBad(pw.password, true); return sayP("Use at least 8 characters.", "err"); }
      markBad(pw.password, false);
      if (a !== b) { markBad(pw.confirm, true); return sayP("The two passwords do not match.", "err"); }
      markBad(pw.confirm, false);
      var b3 = pw.querySelector("button[type=submit]");
      b3.disabled = true;
      post("/api/trial/set-password", { token: token, password: a })
        .then(function () { pw.reset(); pw.querySelector(".fields").hidden = true; sayP("Your password is set. You can sign in now.", "ok"); document.getElementById("pw-signin").hidden = false; })
        .catch(function (e) { sayP(e.message, "err"); })
        .finally(function () { b3.disabled = false; });
    });
  }

  // Pricing: the currency follows the visitor's location (their time zone, no lookup
  // service); monthly or yearly is the only choice on the page.
  var plans = document.getElementById("plans");
  if (plans) {
    var data = JSON.parse(document.getElementById("price-data").textContent);
    var tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* old browser */ }
    var EURO = /^(Europe\/(Amsterdam|Athens|Berlin|Bratislava|Brussels|Busingen|Dublin|Helsinki|Lisbon|Ljubljana|Luxembourg|Madrid|Malta|Monaco|Paris|Riga|Rome|San_Marino|Tallinn|Vatican|Vienna|Vilnius|Zagreb|Andorra|Podgorica|Nicosia)|Atlantic\/(Azores|Madeira|Canary)|Asia\/Nicosia)$/;
    var cur = /^Asia\/(Kolkata|Calcutta)$/.test(tz) ? "INR"
      : /^Europe\/(London|Belfast|Guernsey|Isle_of_Man|Jersey)$/.test(tz) ? "GBP"
      : EURO.test(tz) ? "EUR" : "USD";
    var yearly = false;
    var render = function () {
      Object.keys(data.plans[cur]).forEach(function (name) {
        var p = data.plans[cur][name];
        var card = plans.querySelector('[data-plan="' + name + '"]');
        if (!card) return;
        card.querySelector(".amount").textContent = yearly ? p.y : p.m;
        card.querySelector(".per").textContent = name === "Free" ? "free forever" : yearly ? "per month, billed yearly (" + p.yt + " a year)" : "per month";
      });
      var add = document.getElementById("addon-price");
      if (add) add.textContent = data.addon[cur];
      document.querySelectorAll("[data-cycle]").forEach(function (b) { b.setAttribute("aria-pressed", String((b.getAttribute("data-cycle") === "yearly") === yearly)); });
    };
    document.querySelectorAll("[data-cycle]").forEach(function (b) { b.addEventListener("click", function () { yearly = b.getAttribute("data-cycle") === "yearly"; render(); }); });
    document.querySelectorAll(".price-controls").forEach(function (c) { c.hidden = false; });
    render();
  }

  // Video chapters: links like #t=90 jump the YouTube player (reloaded at that time, playing).
  var player = document.getElementById("tour-video");
  if (player) {
    var base = player.src.split("?")[0];
    document.querySelectorAll("[data-seek]").forEach(function (a) {
      a.addEventListener("click", function (ev) {
        ev.preventDefault();
        player.src = base + "?rel=0&autoplay=1&start=" + Math.floor(Number(a.getAttribute("data-seek")));
        player.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }
})();
