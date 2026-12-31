/* Book of Muse — commerce configuration: THE single source for
   editions, tiers, prices, rails (Phase 1, Dec 30, 2026).
   Every commerce page loads this file (as buy-config.js, the name
   pages already reference); paddle-config.js is a shim that loads
   this file when a page references only it, then no-ops.
   QA matrix is generated from BOM_COMMERCE (qa-governance/suite/).
   Price shown = price charged invariant: display code and checkout
   code read the same TIERS entry; Paddle display uses PricePreview
   on the same paddlePriceId checkout charges, Stripe display is
   the tier's usd. No price/rail literals anywhere else in site JS
   (suite enforces). Cache stamp: VERSION must match the ?v= stamp
   on commerce script tags (suite enforces); bump both together. */
(function () {
  var TIERS = {
    'public-8':  { usd: 8, stripe: 'https://buy.stripe.com/00w6oG2DD1fVaR47pnaEE01',
                   paddlePriceId: 'pri_01ma0y5f6nw4tvr1jvjgx711zj' },
    'waitlist-5': { usd: 5, stripe: 'https://buy.stripe.com/4gMbJ0ced8IncZcbFDaEE02',
                   paddlePriceId: 'pri_01ma0y678s1m1fkkhs4ce6ad5x' },
    'gift-5':    { usd: 5, stripe: 'https://buy.stripe.com/dRmdR87XXf6L6AOaBzaEE04',
                   paddlePriceId: 'pri_01mag9qtnfjff92dw8p11djqwa' },
    'addon-3':   { usd: 3, stripe: 'https://buy.stripe.com/28E8wO2DD2jZ5wK7pnaEE03',
                   paddlePriceId: 'pri_01madr7pm3ff0we2n7eas67eyt' }
  };
  var LANGS = ['en', 'ja', 'ko', 'es', 'pt', 'cs', 'de', 'fr', 'hi'];

  function validLang(x) {
    var l = String(x || '').toLowerCase().split('-')[0];
    if (l === 'jp') l = 'ja';
    return LANGS.indexOf(l) !== -1 ? l : null;
  }
  /* Unknown tier fails closed to the caller's fallback (the stub's
     own data-tier), never silently to the $8 public tier. */
  function validTier(x, fallback, allowed) {
    var ok = function (t) {
      return Object.prototype.hasOwnProperty.call(TIERS, t) &&
        (!allowed || allowed.indexOf(t) !== -1);
    };
    return ok(x) ? x : (ok(fallback) ? fallback : null);
  }
  function tierFromSearch(search, fallback, allowed) {
    var tier = null;
    try { tier = new URLSearchParams(search || '').get('tier'); } catch (e) {}
    return validTier(tier, fallback, allowed);
  }
  function priceIdFor(tier) {
    var t = TIERS[tier];
    return t ? t.paddlePriceId : null;
  }
  function stripeUrlFor(tier) {
    var t = TIERS[tier];
    return t ? t.stripe : null;
  }
  /* Paddle Checkout locales are a fixed allowlist: no cs/hi.
     Map unsupported editions to English checkout copy; edition in
     customData still drives fulfillment language. */
  function paddleLocale(ed) {
    var supported = { en: 'en', ja: 'ja', ko: 'ko', es: 'es',
                      pt: 'pt-BR', de: 'de', fr: 'fr' };
    return supported[ed] || 'en';
  }
  /* Region, decided the same way i18n.js picks a first-visit
     language — saved locale first (buyer's override), then browser
     language, then timezone. Static site, no IP, no trackers.
     Only 'en-US' counts as US; every other locale routes to
     Paddle (merchant of record). Paddle collects/detects the
     paying country itself; display price localizes by IP via
     PricePreview, independent of this routing locale. */
  function effectiveLocale(env) {
    env = env || {};
    if (env.saved) return env.saved;
    var nav = String(env.nav || '').toLowerCase();
    if (nav) {
      if (nav === 'en-us') return 'en-US';
      var lang = nav.split('-')[0];
      var byLang = { ja: 'ja-JP', ko: 'ko-KR', es: 'es-MX', pt: 'pt-BR',
                     cs: 'cs-CZ', fr: 'fr-FR', de: 'de-DE', hi: 'hi-IN' };
      if (byLang[lang]) return byLang[lang];
      if (lang !== 'en') return 'en-GB';
      var region = nav.split('-')[1];
      if (region === 'gb') return 'en-GB';
      if (region === 'ca') return 'en-CA';
      if (region === 'au') return 'en-AU';
      if (region === 'sg') return 'en-SG';
      if (region && region !== 'us') return 'en-GB';
      return 'en-US';
    }
    var TZ = {
      'Asia/Tokyo': 'ja-JP', 'Asia/Seoul': 'ko-KR', 'Europe/Berlin': 'de-DE',
      'Europe/Vienna': 'de-DE', 'Europe/Zurich': 'de-DE', 'Europe/Paris': 'fr-FR',
      'Europe/Prague': 'cs-CZ', 'Europe/Madrid': 'es-MX',
      'America/Mexico_City': 'es-MX', 'America/Sao_Paulo': 'pt-BR',
      'Asia/Singapore': 'en-SG', 'Asia/Kolkata': 'hi-IN',
      'Asia/Calcutta': 'hi-IN', 'Europe/London': 'en-GB'
    };
    var tz = env.tz || '';
    if (TZ[tz]) return TZ[tz];
    if (/^Australia\//.test(tz)) return 'en-AU';
    if (/^America\/(Toronto|Vancouver|Winnipeg|Halifax|St_Johns|Edmonton|Regina|Whitehorse|Yellowknife)$/.test(tz)) return 'en-CA';
    return 'en-US';
  }
  function region(env) {
    return effectiveLocale(env) === 'en-US' ? 'US' : 'NON-US';
  }
  /* Japan payments paused (Karel, Dec 31, 2026; Yuko's Dec 30
     legal check): no Japanese-edition checkout and no checkout
     from a Japan locale/timezone until Japanese terms and the
     tokushoho (specified commercial transactions) page are ready.
     The Japanese edition is translation beta only meanwhile.
     Single switch: set false to reopen. Static site has no IP,
     so locale/timezone/edition are the proxies; direct processor
     links shared outside the site are out of this switch's reach. */
  var JAPAN_PAYMENTS_PAUSED = true;
  var JAPAN_PAUSED_MESSAGE = {
    ja: '日本語版の販売は現在一時停止しています。日本語の利用規約と特定商取引法に基づく表示の準備が整い次第、再開します。ご理解ありがとうございます。',
    en: 'Sales of the Japanese edition, and checkout from Japan, are temporarily paused while Japanese terms and the required commercial-transactions disclosure are prepared. Thank you for your patience.'
  };
  function japanPaymentPaused(opts) {
    if (!JAPAN_PAYMENTS_PAUSED) return false;
    opts = opts || {};
    var ed = String(opts.edition || '').split('-')[0].toLowerCase();
    if (ed === 'ja' || ed === 'jp') return true;
    if (/^\/(p\/|s\/)?(ja|ja2|jp)(\/|$)/.test(opts.pathname || '')) return true;
    if (opts.tz === 'Asia/Tokyo') return true;
    return effectiveLocale(opts) === 'ja-JP';
  }
  function japanPausedMessage(lang) {
    return JAPAN_PAUSED_MESSAGE[lang === 'ja' || lang === 'jp' ? 'ja' : 'en'];
  }
  /* Stub pages run commerce scripts in <head>, before <body>
     exists: paint the pause notice once the DOM is ready and
     strip every checkout link so no Continue path survives. */
  function showJapanPaused(lang) {
    var paint = function () {
      if (!document.body) return;
      document.body.innerHTML = '';
      var p = document.createElement('p');
      p.setAttribute('role', 'status');
      p.style.cssText = 'max-width:34em;margin:3em auto;padding:0 1em;line-height:1.6;font-family:system-ui,sans-serif;';
      p.textContent = japanPausedMessage(lang);
      document.body.appendChild(p);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', paint);
    } else { paint(); }
  }
  /* One rail decision for every commerce surface (buy-smart,
     gift, paddle-checkout display/wiring): forced family first
     (data-rail, /p/... , /s/...), then ?rail= pin (remembered via
     onPin), Japanese edition (¥1,000 promise), remembered pin,
     then region. Rail is a default, never a lock: ?rail= wins. */
  function decideRail(opts) {
    opts = opts || {};
    if (opts.forced === 'stripe' || opts.forced === 'paddle') return opts.forced;
    var path = opts.pathname || '';
    if (/^\/p\//.test(path)) return 'paddle';
    if (/^\/s\//.test(path)) return 'stripe';
    var fromUrl = null;
    try { fromUrl = new URLSearchParams(opts.search || '').get('rail'); } catch (e) {}
    if (fromUrl === 'stripe' || fromUrl === 'paddle') {
      if (opts.onPin) opts.onPin(fromUrl);
      return fromUrl;
    }
    var ed = String(opts.edition || 'en').split('-')[0].toLowerCase();
    if (ed === 'ja' || ed === 'jp') return 'paddle';
    if (opts.pin === 'stripe' || opts.pin === 'paddle') return opts.pin;
    return region(opts) === 'US' ? 'stripe' : 'paddle';
  }
  /* Bare /buy language by timezone (en-US browser in Japan). */
  var TZ_LANG = { 'Asia/Tokyo': 'ja', 'Asia/Seoul': 'ko',
    'Europe/Prague': 'cs', 'Europe/Berlin': 'de', 'Europe/Vienna': 'de',
    'Europe/Zurich': 'de', 'Europe/Paris': 'fr', 'Europe/Madrid': 'es',
    'America/Mexico_City': 'es', 'America/Sao_Paulo': 'pt',
    'Asia/Kolkata': 'hi', 'Asia/Calcutta': 'hi' };

  var commerce = {
    VERSION: '20261230phase1',
    LANGS: LANGS,
    TIERS: TIERS,
    TZ_LANG: TZ_LANG,
    PADDLE: {
      enabled: true,
      clientToken: 'live_166538a080115620c18ba51b3f8',
      environment: 'production',
      successUrl: 'https://bookofmuse.com/thanks.html'
    },
    /* Paid-fulfillment receiver /exec: thanks page presents Stripe
       ?cs= / Paddle ?txn= proof; receiver verifies with processor. */
    FULFILLMENT_ENDPOINT: 'https://script.google.com/macros/s/AKfycbwWYGDAub7sWH24RmdBsLKO2X7SQ4q1wtrq6bf18lJf4UO8hFiqyIWsmNGEsJbJJ1qo1g/exec',
    EDITION_KEY: 'bom-edition',
    EDITIONS: {
      en: 'English edition',
      ja: '日本語版 (Japanese edition)',
      es: 'Edición en español (Spanish edition)',
      pt: 'Edição em português (Portuguese edition)',
      cs: 'České vydání (Czech edition)',
      fr: 'Édition française (French edition)',
      de: 'Deutsche Ausgabe (German edition)',
      ko: '한국어판 (Korean edition)',
      hi: 'हिन्दी संस्करण (Hindi edition)',
      muse: 'For your Muse — the Muse edition (a small text file)'
    },
    validLang: validLang,
    validTier: validTier,
    tierFromSearch: tierFromSearch,
    priceIdFor: priceIdFor,
    stripeUrlFor: stripeUrlFor,
    paddleLocale: paddleLocale,
    effectiveLocale: effectiveLocale,
    region: region,
    decideRail: decideRail,
    JAPAN_PAYMENTS_PAUSED: JAPAN_PAYMENTS_PAUSED,
    japanPaymentPaused: japanPaymentPaused,
    japanPausedMessage: japanPausedMessage,
    showJapanPaused: showJapanPaused
  };
  window.BOM_COMMERCE = commerce;
  /* Legacy globals, derived — existing consumers keep working and
     can never disagree with TIERS above. */
  window.BOM_BUY = {
    STRIPE_PUBLIC_8: TIERS['public-8'].stripe,
    STRIPE_WAITLIST_5: TIERS['waitlist-5'].stripe,
    STRIPE_GIFT_5: TIERS['gift-5'].stripe,
    STRIPE_ADDON_3: TIERS['addon-3'].stripe,
    FULFILLMENT_ENDPOINT: commerce.FULFILLMENT_ENDPOINT,
    EDITION_KEY: commerce.EDITION_KEY,
    EDITIONS: commerce.EDITIONS
  };
  window.BOM_PADDLE_CONFIG = {
    ENABLED: commerce.PADDLE.enabled,
    CLIENT_TOKEN: commerce.PADDLE.clientToken,
    ENVIRONMENT: commerce.PADDLE.environment,
    PRICE_ID_PUBLIC_8: TIERS['public-8'].paddlePriceId,
    PRICE_ID_WAITLIST_5: TIERS['waitlist-5'].paddlePriceId,
    PRICE_ID_GIFT_5: TIERS['gift-5'].paddlePriceId,
    PRICE_ID_ADDON_3: TIERS['addon-3'].paddlePriceId,
    SUCCESS_URL: commerce.PADDLE.successUrl
  };
})();
