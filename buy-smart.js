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
  var edition = document.documentElement.getAttribute('data-edition') || 'en';
  var VALID_LANGS = ['en','ja','ko','es','pt','cs','de','fr','hi'];
  function validLang(x) {
    var l = String(x || '').toLowerCase().split('-')[0];
    if (l === 'jp') l = 'ja';
    return VALID_LANGS.indexOf(l) !== -1 ? l : null;
  }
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
      var TZLANG = { 'Asia/Tokyo':'ja','Asia/Seoul':'ko','Europe/Prague':'cs','Europe/Berlin':'de','Europe/Vienna':'de','Europe/Zurich':'de','Europe/Paris':'fr','Europe/Madrid':'es','America/Mexico_City':'es','America/Sao_Paulo':'pt','Asia/Kolkata':'hi','Asia/Calcutta':'hi' };
      bareWant = TZLANG[tz2] || null;
    }
    if (bareWant) edition = bareWant;
  }
  try { localStorage.setItem(cfg.EDITION_KEY, edition); } catch (e) {}

  /* Region, decided the same way i18n.js picks a first-visit language —
     the reader's saved locale choice first (that choice is the buyer's
     override), then browser language, then timezone. A static site has
     no server to read an IP, and we run no trackers. Only 'en-US'
     counts as US; every other locale routes to Paddle. The country the
     buyer pays from is collected by Paddle itself at checkout. */
  function effectiveLocale() {
    var saved = null;
    try { saved = localStorage.getItem('bom_locale'); } catch (e) {}
    if (saved) return saved;
    var nav = (navigator.language || '').toLowerCase();
    if (nav) {
      if (nav === 'en-us') return 'en-US';
      var lang = nav.split('-')[0];
      var byLang = { ja: 'ja-JP', ko: 'ko-KR', es: 'es-MX', pt: 'pt-BR', cs: 'cs-CZ', fr: 'fr-FR', de: 'de-DE', hi: 'hi-IN' };
      if (byLang[lang]) return byLang[lang];
      if (lang !== 'en') return 'en-GB'; /* unknown non-English locale: Paddle MoR, not Stripe */
      var region = nav.split('-')[1];
      if (region === 'gb') return 'en-GB';
      if (region === 'ca') return 'en-CA';
      if (region === 'au') return 'en-AU';
      if (region === 'sg') return 'en-SG';
      if (region && region !== 'us') return 'en-GB';
      return 'en-US';
    }
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    var TZ = {
      'Asia/Tokyo': 'ja-JP', 'Asia/Seoul': 'ko-KR', 'Europe/Berlin': 'de-DE', 'Europe/Vienna': 'de-DE',
      'Europe/Zurich': 'de-DE', 'Europe/Paris': 'fr-FR', 'Europe/Prague': 'cs-CZ',
      'Europe/Madrid': 'es-MX', 'America/Mexico_City': 'es-MX', 'America/Sao_Paulo': 'pt-BR',
      'Asia/Singapore': 'en-SG', 'Asia/Kolkata': 'hi-IN', 'Asia/Calcutta': 'hi-IN',
      'Europe/London': 'en-GB'
    };
    if (TZ[tz]) return TZ[tz];
    if (/^Australia\//.test(tz)) return 'en-AU';
    if (/^America\/(Toronto|Vancouver|Winnipeg|Halifax|St_Johns|Edmonton|Regina|Whitehorse|Yellowknife)$/.test(tz)) return 'en-CA';
    return 'en-US';
  }
  function region() { return effectiveLocale() === 'en-US' ? 'US' : 'NON-US'; }

  function decideRail() {
    var fromUrl = null;
    try { fromUrl = new URLSearchParams(window.location.search).get('rail'); } catch (e) {}
    if (fromUrl === 'stripe' || fromUrl === 'paddle') {
      try { localStorage.setItem('bom-rail', fromUrl); } catch (e) {}
      return fromUrl;
    }
    if (edition === 'ja') return 'paddle'; /* ¥1,000 promise; explicit ?rail= above still wins */
    var pin = null;
    try { pin = localStorage.getItem('bom-rail'); } catch (e) {}
    if (pin === 'stripe' || pin === 'paddle') return pin;
    return region() === 'US' ? 'stripe' : 'paddle';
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
  var tier = null;
  try { tier = new URLSearchParams(window.location.search).get('tier'); } catch (e) {}
  if (['public-8','waitlist-5','addon-3'].indexOf(tier) === -1) {
    tier = document.documentElement.getAttribute('data-tier');
  }
  var url = tier === 'waitlist-5' ? cfg.STRIPE_WAITLIST_5 : tier === 'addon-3' ? cfg.STRIPE_ADDON_3 : cfg.STRIPE_PUBLIC_8;
  try {
    var q = new URLSearchParams(window.location.search), u = new URL(url);
    q.forEach(function (v, k) { if (/^utm_/.test(k) || k === 'ref') u.searchParams.set(k, v); });
    if (bare && bareWant) u.searchParams.set('locale', bareWant);
    url = u.toString();
  } catch (e) {}
  destination = url;
  window.location.replace(url);
})();
