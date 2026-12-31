/* Smart buy stub (/buy, /<lang>/buy, /buy5, /<lang>/buy5): remember the
   purchased edition, then pick the rail. The rail is a DEFAULT, never a
   lock (Karel, Dec 20, 2026: "I don't ever want to force paddle"):
     1. ?rail=stripe|paddle in the URL wins, and is remembered as a pin.
     2. A remembered pin (localStorage 'bom-rail') wins.
     3. Otherwise region decides: US -> Stripe, non-US -> Paddle, using
        the exact effectiveLocale() logic from paddle-checkout.js.
   Paddle -> bounce to the matching /p/... page (same path + query).
   Stripe -> hand the buyer straight to the Stripe checkout link.
   To FORCE a rail, use the dedicated families instead: /s/... is
   always Stripe, /p/... is always Paddle. */
(function () {
  var cfg = window.BOM_BUY;
  var commerce = window.BOM_COMMERCE;
  var edition = document.documentElement.getAttribute('data-edition') || 'en';
  var validLang = commerce.validLang;
  /* Bare /buy, /buy5, /add follow the buyer's language, decided
     BEFORE the rail: a valid ?lang= wins, then saved locale, then
     navigator.language, then timezone. An invalid ?lang= is
     ignored and the fallback chain still runs (it used to block
     it). The chosen language is the purchased edition on either
     rail, so ?lang=ja means the Japanese edition (and, via
     decideRail, the Paddle rail) even for a US browser, unless
     ?rail= explicitly pins Stripe. An explicit /<lang>/ path
     keeps its own edition. */
  var bare = /^\/(buy|buy5|add)\/?$/.test(window.location.pathname);
  var bareWant = null;
  if (bare) {
    try { bareWant = validLang(new URLSearchParams(window.location.search).get('lang')); } catch (e) {}
    if (!bareWant) {
      var savedLoc = null;
      try { savedLoc = localStorage.getItem('bom_locale'); } catch (e) {}
      bareWant = validLang(savedLoc);
    }
    if (!bareWant) {
      var navLang = validLang(navigator.language);
      if (navLang && navLang !== 'en') bareWant = navLang;
    }
    if (!bareWant) {
      /* English-language browser physically in a localized market
         (e.g. en-US iPhone in Japan): timezone picks the edition. */
      var tz2 = '';
      try { tz2 = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
      var TZLANG = commerce.TZ_LANG;
      bareWant = TZLANG[tz2] || null;
    }
    if (bareWant) edition = bareWant;
  }
  try { localStorage.setItem(cfg.EDITION_KEY, edition); } catch (e) {}
  /* Japan pause (Dec 31, 2026): Japanese edition or Japan
     locale/timezone never reaches either rail. */
  var pauseEnv = { saved: (function(){try{return localStorage.getItem('bom_locale');}catch(e){return null;}})(),
      nav: navigator.language || '',
      tz: (function(){try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch(e){return '';}})() };
  if (commerce.japanPaymentPaused({ edition: edition,
        pathname: window.location.pathname,
        saved: pauseEnv.saved, nav: pauseEnv.nav, tz: pauseEnv.tz })) {
    commerce.showJapanPaused(edition);
    return;
  }

  /* Rail decision: single implementation in buy-config.js
     (BOM_COMMERCE.decideRail) — ?rail= pin, Japanese edition,
     remembered pin, then region. Display code uses the same
     function, so price shown = price charged. */
  function browserEnv() {
    var saved = null, tz = '';
    try { saved = localStorage.getItem('bom_locale'); } catch (e) {}
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    return { saved: saved, nav: navigator.language || '', tz: tz };
  }
  function decideRail() {
    var pin = null;
    try { pin = localStorage.getItem('bom-rail'); } catch (e) {}
    var env = browserEnv();
    return commerce.decideRail({
      pathname: window.location.pathname,
      search: window.location.search,
      edition: edition, pin: pin,
      saved: env.saved, nav: env.nav, tz: env.tz,
      onPin: function (r) {
        try { localStorage.setItem('bom-rail', r); } catch (e) {}
      }
    });
  }

  var destination = null;
  /* bfcache: Back from checkout restores this stub without
     re-running the script. Do NOT re-redirect (that traps the
     Back button); instead point the stub's "Continue" link at
     the destination this visit computed — the hardcoded href in
     the stub HTML is the $8 link even on /buy5 and /add. */
  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted || !destination) return;
    var a = document.querySelector('a[href]');
    if (a) a.href = destination;
  });

  if (decideRail() === 'paddle') {
    var path = window.location.pathname;
    if (bare && bareWant && bareWant !== 'en') {
      path = '/' + bareWant + path;
    }
    destination = '/p' + path.replace(/^\/ja2\//, '/ja/') + window.location.search; /* ja2 has no /p/ja2 stubs */
    window.location.replace(destination);
    return;
  }
  var tier = commerce.tierFromSearch(window.location.search,
    document.documentElement.getAttribute('data-tier'),
    ['public-8', 'waitlist-5', 'addon-3']) || 'public-8';
  var url = commerce.stripeUrlFor(tier);
  try {
    var q = new URLSearchParams(window.location.search), u = new URL(url);
    q.forEach(function (v, k) { if (/^utm_/.test(k) || k === 'ref') u.searchParams.set(k, v); });
    if (bare && bareWant) u.searchParams.set('locale', bareWant);
    url = u.toString();
  } catch (e) {}
  destination = url;
  window.location.replace(url);
})();
