/* Book of Muse — Paddle overlay checkout for non-US buyers.
   Paddle is the merchant of record outside the US (it handles the VAT and
   sales-tax side); US buyers keep the Stripe payment links untouched.

   This module is INERT unless paddle-config.js has ENABLED: true and a
   real client-side token: it registers no handlers, loads nothing from
   Paddle's CDN, and the homepage behaves exactly as it does today.
   Design note: files/paddle-checkout-design-2026-12-16.md */
(function () {
  var cfg = window.BOM_PADDLE_CONFIG;
  if (!cfg || !cfg.ENABLED) return;

  var TOKEN_PENDING = !cfg.CLIENT_TOKEN || cfg.CLIENT_TOKEN.indexOf('PENDING') === 0;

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

  function tierFromUrl() {
    try {
      return new URLSearchParams(window.location.search).get('tier') === 'waitlist-5'
        ? 'waitlist-5' : 'public-8';
    } catch (e) { return 'public-8'; }
  }
  function priceIdFor(tier) {
    if (tier === 'waitlist-5') return cfg.PRICE_ID_WAITLIST_5;
    if (tier === 'addon-3') return cfg.PRICE_ID_ADDON_3;
    if (tier === 'gift-5') return cfg.PRICE_ID_GIFT_5;
    return cfg.PRICE_ID_PUBLIC_8;
  }

  var paddleLoading = null;
  function loadPaddle() {
    if (window.Paddle) return Promise.resolve();
    if (paddleLoading) return paddleLoading;
    paddleLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://cdn.paddle.com/paddle/v2/paddle.js';
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('Paddle.js failed to load')); };
      document.head.appendChild(s);
    });
    return paddleLoading;
  }

  var initialized = false;
  function onPaddleEvent(data) {
    if (!data || !data.name) return;
    if (data.name === 'checkout.completed') {
      /* The successUrl setting normally performs this redirect; doing it
         here too makes the handoff to the thank-you page (and from there
         into the download-code flow) not depend on one mechanism.
         NOTE: arriving here is not proof of payment — fulfillment codes
         are issued only against payments verified on Paddle's side
         (webhook / transactions list). See the design note's TODO. */
      var url = cfg.SUCCESS_URL;
      /* Session door (Dec 20, 2026): if the completed event carries the
         transaction id, hand it to the thank-you page as ?txn= so the
         page can present it to the fulfillment receiver, which verifies
         the payment with Paddle server-side and releases the downloads
         right there (the emailed code stays the backup).
         TODO(verify at the Paddle live switch): confirm the field name
         against a real checkout.completed event from this build of
         Paddle.js — if it names the id differently, nothing breaks:
         the redirect just stays the plain success URL and the buyer's
         emailed code remains the path. */
      var txnId = data.data && data.data.transaction_id;
      var ed = document.documentElement.getAttribute('data-edition') || effectiveLocale().split('-')[0];
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'edition=' + encodeURIComponent(ed);
      if (txnId) {
        url += '&txn=' + encodeURIComponent(txnId);
      }
      window.location.assign(url);
    }
    /* checkout.closed / checkout.error: nothing to do — the buyer is
       still on the homepage and can try again. */
  }

  function openCheckout(tier, extra) {
    tier = tier || tierFromUrl();
    if (!priceIdFor(tier)) return Promise.resolve(false); // tier not wired yet (e.g. add-on before its Paddle price exists)
    if (TOKEN_PENDING) {
      if (window.console) console.error('BomPaddle: client token not configured; checkout unavailable.');
      return Promise.resolve(false);
    }
    return loadPaddle().then(function () {
      if (!initialized) {
        if (cfg.ENVIRONMENT === 'sandbox' && window.Paddle.Environment) {
          window.Paddle.Environment.set('sandbox');
        }
        window.Paddle.Initialize({ token: cfg.CLIENT_TOKEN, eventCallback: onPaddleEvent });
        initialized = true;
      }
      var ed2 = document.documentElement.getAttribute('data-edition') || effectiveLocale().split('-')[0];
      var opts = {
        items: [{ priceId: priceIdFor(tier), quantity: 1 }],
        settings: { displayMode: 'overlay', locale: ed2 },
        customData: Object.assign({ tier: tier, source: 'bookofmuse-homepage', edition: ed2 }, extra || {})
      };
      /* Japanese pages price in yen (gift ¥800): prefill JP so Paddle
         shows yen, not USD, even for an en-US browser. Buyer can still
         change country at checkout. */
      if (ed2 === 'ja') opts.customer = { address: { countryCode: 'JP' } };
      window.Paddle.Checkout.open(opts);
      return true;
    });
  }

  /* Homepage wiring: for a non-US buyer, the pre-purchase button opens
     the Paddle overlay instead of following its Stripe href. US buyers
     are never touched — the anchor keeps its default behavior. If
     Paddle.js cannot load, the click falls back to the Stripe link so
     no buyer is ever stranded. */
  function wire() {
    if (region() !== 'NON-US') return;
    var btn = document.querySelector('a[href*="buy.stripe.com"]');
    if (!btn) return;
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      openCheckout(tierFromUrl()).then(function (opened) {
        if (!opened) window.location.href = btn.href;
      }).catch(function () {
        window.location.href = btn.href;
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wire);
  } else {
    wire();
  }

  window.BomPaddle = { openCheckout: openCheckout, region: region };
})();
