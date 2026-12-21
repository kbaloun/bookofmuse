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
      var byLang = { ja: 'ja-JP', es: 'es-MX', pt: 'pt-BR', cs: 'cs-CZ', fr: 'fr-FR', de: 'de-DE', hi: 'hi-IN' };
      if (byLang[lang]) return byLang[lang];
      if (lang !== 'en') return 'en-US'; /* unknown language: stay on the default rail */
      var region = nav.split('-')[1];
      if (region === 'gb') return 'en-GB';
      if (region === 'ca') return 'en-CA';
      if (region === 'au') return 'en-AU';
      if (region === 'sg') return 'en-SG';
      return 'en-US';
    }
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    var TZ = {
      'Asia/Tokyo': 'ja-JP', 'Europe/Berlin': 'de-DE', 'Europe/Vienna': 'de-DE',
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
    var pin = null;
    try { pin = localStorage.getItem('bom-rail'); } catch (e) {}
    if (pin === 'stripe' || pin === 'paddle') return pin;
    return region() === 'US' ? 'stripe' : 'paddle';
  }

  if (decideRail() === 'paddle') {
    window.location.replace('/p' + window.location.pathname + window.location.search);
    return;
  }
  var tier = null;
  try { tier = new URLSearchParams(window.location.search).get('tier'); } catch (e) {}
  if (!tier) tier = document.documentElement.getAttribute('data-tier');
  var url = tier === 'waitlist-5' ? cfg.STRIPE_WAITLIST_5 : tier === 'addon-3' ? cfg.STRIPE_ADDON_3 : cfg.STRIPE_PUBLIC_8;
  window.location.replace(url);
})();
