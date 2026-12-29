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
      if (lang !== 'en') return 'en-GB'; /* unknown non-English locale: Paddle MoR, not Stripe (same as buy-smart.js) */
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

  /* One rail decision, identical to buy-smart.js / gift.js:
     forced family first (data-rail, /p/... , /s/...), then
     ?rail= pin, Japanese edition, remembered pin, then region.
     Price display (localizeBuyPrice) and the homepage button
     (wire) both use this, so the price shown is the price the
     rail that actually opens will charge. */
  function decideRail() {
    var forced = document.documentElement.getAttribute('data-rail');
    if (forced === 'stripe' || forced === 'paddle') return forced;
    if (/^\/p\//.test(location.pathname)) return 'paddle';
    if (/^\/s\//.test(location.pathname)) return 'stripe';
    var fromUrl = null;
    try { fromUrl = new URLSearchParams(location.search).get('rail'); } catch (e) {}
    if (fromUrl === 'stripe' || fromUrl === 'paddle') {
      try { localStorage.setItem('bom-rail', fromUrl); } catch (e) {}
      return fromUrl;
    }
    var ed = (document.documentElement.getAttribute('data-edition') ||
      document.documentElement.lang || 'en').split('-')[0].toLowerCase();
    if (ed === 'ja') return 'paddle';
    var pin = null;
    try { pin = localStorage.getItem('bom-rail'); } catch (e) {}
    if (pin === 'stripe' || pin === 'paddle') return pin;
    return region() === 'US' ? 'stripe' : 'paddle';
  }

  function tierFromUrl() {
    try {
      var tier = new URLSearchParams(window.location.search).get('tier');
      if (!tier) return 'public-8';
      /* Explicit tier passes through verbatim (waitlist-5, addon-3,
         gift-5, public-8 are the wired ones); priceIdFor fails
         closed on anything else instead of silently charging the
         $8 public price for a mistyped/unknown tier. */
      return tier;
    } catch (e) { return 'public-8'; }
  }
  function priceIdFor(tier) {
    if (tier === 'public-8') return cfg.PRICE_ID_PUBLIC_8;
    if (tier === 'waitlist-5') return cfg.PRICE_ID_WAITLIST_5;
    if (tier === 'addon-3') return cfg.PRICE_ID_ADDON_3;
    if (tier === 'gift-5') return cfg.PRICE_ID_GIFT_5;
    return null; /* fail closed: unknown tier never falls back to $8 */
  }

  function openingText() {
    var ed = (document.documentElement.getAttribute('data-edition') ||
      document.documentElement.lang || 'en').split('-')[0].toLowerCase();
    var m = { en: 'Opening secure checkout…', ja: '安全な決済を開いています…',
      ko: '안전한 결제를 여는 중…', es: 'Abriendo el pago seguro…',
      pt: 'Abrindo o pagamento seguro…', cs: 'Otevírám bezpečnou platbu…',
      fr: 'Ouverture du paiement sécurisé…', de: 'Sichere Kasse wird geöffnet…',
      hi: 'सुरक्षित चेकआउट खुल रहा है…' };
    return m[ed] || m.en;
  }
  function dispatchStatus(phase) {
    try {
      window.dispatchEvent(new CustomEvent('bom-paddle-status', { detail: { phase: phase } }));
    } catch (e) {}
    var el = document.querySelector('[data-paddle-status]');
    if (el && phase === 'loading') el.textContent = openingText();
  }

  var paddleLoading = null;
  function loadPaddle() {
    if (window.Paddle) return Promise.resolve();
    if (paddleLoading) return paddleLoading;
    dispatchStatus('loading');
    paddleLoading = new Promise(function (resolve, reject) {
      var settled = false;
      var s = document.createElement('script');
      s.src = 'https://cdn.paddle.com/paddle/v2/paddle.js';
      s.async = true;
      /* A hung CDN must not strand the buyer on a disabled button
         forever: time out, clear the cached promise (below), and
         let the next click retry the load from scratch. */
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        reject(new Error('Paddle.js load timed out'));
      }, 12000);
      s.onload = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      s.onerror = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (s.parentNode) s.parentNode.removeChild(s);
        reject(new Error('Paddle.js failed to load'));
      };
      document.head.appendChild(s);
    });
    /* Clear a rejected load so a later click retries instead of
       re-awaiting the same rejection for the life of the page. */
    paddleLoading.then(null, function () { paddleLoading = null; });
    return paddleLoading;
  }

  var initialized = false;
  var checkoutOpen = false;
  var openWatchdog = null;
  var lastCheckout = {};
  function clearWatchdog() {
    if (openWatchdog) { clearTimeout(openWatchdog); openWatchdog = null; }
  }
  /* bfcache restore: the overlay is gone but checkoutOpen would
     still read true, swallowing every later click as "already
     open". Reset on pageshow; first-load pageshow is a no-op. */
  window.addEventListener('pageshow', function () {
    checkoutOpen = false;
    clearWatchdog();
  });
  function onPaddleEvent(data) {
    if (!data || !data.name) return;
    if (data.name === 'checkout.loaded') {
      clearWatchdog();
      dispatchStatus('open');
      return;
    }
    if (data.name === 'checkout.closed' || data.name === 'checkout.error') {
      checkoutOpen = false;
      clearWatchdog();
      if (data.name === 'checkout.error' && window.console) {
        console.error('BomPaddle: checkout.error', data);
      }
      try {
        window.dispatchEvent(new CustomEvent('bom-paddle-' + data.name.split('.')[1], { detail: data }));
      } catch (e) {}
      return;
    }
    if (data.name === 'checkout.completed') {
      checkoutOpen = false;
      clearWatchdog();
      if (lastCheckout.tier === 'gift-5') {
        try { localStorage.removeItem('bom-gift'); } catch (e) {}
      }
      try { window.dispatchEvent(new Event('bom-paddle-completed')); } catch (e) {}
      /* The successUrl setting normally performs this redirect; doing it
         here too makes the handoff to the thank-you page (and from there
         into the download-code flow) not depend on one mechanism.
         NOTE: arriving here is not proof of payment — fulfillment codes
         are issued only against payments verified on Paddle's side
         (webhook / transactions list). See the design note's TODO. */
      var url = location.origin + '/thanks.html';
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
      var ed = lastCheckout.edition || document.documentElement.getAttribute('data-edition') || effectiveLocale().split('-')[0];
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'edition=' + encodeURIComponent(ed);
      if (lastCheckout.tier) url += '&tier=' + encodeURIComponent(lastCheckout.tier);
      if (lastCheckout.tier === 'gift-5') url += '&gift=1';
      var senderLang = lastCheckout.buyer_language || lastCheckout.sender_lang ||
        document.documentElement.lang || effectiveLocale().split('-')[0];
      if (senderLang) url += '&lang=' + encodeURIComponent(String(senderLang).split('-')[0]);
      if (txnId) {
        url += '&txn=' + encodeURIComponent(txnId);
      }
      window.location.assign(url);
    }
    /* checkout.closed / checkout.error: nothing to do — the buyer is
       still on the homepage and can try again. */
  }

  /* Paddle Checkout locales are a fixed allowlist (en, ja, ko, es, pt,
     de, fr, ...): there is no Czech (cs) or Hindi (hi) checkout locale,
     and passing one can make Checkout.open fail with checkout.error.
     Map unsupported editions to English checkout copy; the edition in
     customData still drives fulfillment language. */
  function paddleLocale(ed) {
    var supported = { en: 'en', ja: 'ja', ko: 'ko', es: 'es', pt: 'pt-BR',
                      de: 'de', fr: 'fr' };
    return supported[ed] || 'en';
  }

  function ensurePaddle() {
    return loadPaddle().then(function () {
      if (!initialized) {
        if (cfg.ENVIRONMENT === 'sandbox' && window.Paddle.Environment) {
          window.Paddle.Environment.set('sandbox');
        }
        window.Paddle.Initialize({ token: cfg.CLIENT_TOKEN, eventCallback: onPaddleEvent });
        initialized = true;
      }
    });
  }

  /* Localized price for display, from the same price ID checkout
     will charge. No address is passed, so Paddle localizes by the
     visitor's IP — the same country/currency the overlay will use
     (e.g. a German gift page opened from Japan previews ¥800, not
     the static $5). Resolves to Paddle's formatted total string,
     or null if unavailable; callers must not fall back to a static
     price that may not match the charge. */
  function previewPrice(tier) {
    tier = tier || tierFromUrl();
    var priceId = priceIdFor(tier);
    if (!priceId || TOKEN_PENDING) return Promise.resolve(null);
    var work = ensurePaddle().then(function () {
      if (!window.Paddle || !window.Paddle.PricePreview) return null;
      return window.Paddle.PricePreview({
        items: [{ priceId: priceId, quantity: 1 }]
      }).then(function (res) {
        var item = res && res.data && res.data.details &&
          res.data.details.lineItems && res.data.details.lineItems[0];
        var total = item && item.formattedTotals && item.formattedTotals.total;
        return total ? String(total) : null;
      });
    });
    var timeout = new Promise(function (resolve) {
      setTimeout(function () { resolve(null); }, 8000);
    });
    return Promise.race([work, timeout]).catch(function () { return null; });
  }

  function openCheckout(tier, extra) {
    if (checkoutOpen) return Promise.resolve(true);
    tier = tier || tierFromUrl();
    if (!priceIdFor(tier)) return Promise.resolve(false); // tier not wired yet (e.g. add-on before its Paddle price exists)
    if (TOKEN_PENDING) {
      if (window.console) console.error('BomPaddle: client token not configured; checkout unavailable.');
      return Promise.resolve(false);
    }
    return ensurePaddle().then(function () {
      var ed2 = document.documentElement.getAttribute('data-edition') || effectiveLocale().split('-')[0];
      var utm = {};
      try {
        new URLSearchParams(location.search).forEach(function (v, k) {
          if (/^utm_/.test(k) || k === 'ref') utm[k] = v;
        });
      } catch (e) {}
      lastCheckout = Object.assign({ tier: tier, edition: ed2 }, extra || {});
      var opts = {
        items: [{ priceId: priceIdFor(tier), quantity: 1 }],
        settings: { displayMode: 'overlay', locale: paddleLocale(ed2) },
        customData: Object.assign({ tier: tier, source: location.hostname, edition: ed2 }, utm, extra || {})
      };
      /* No customer country prefill: countryCode without a customer
         email is rejected by Paddle and the overlay never opens
         (checkout.error). Paddle collects/detects country itself. */
      dispatchStatus('opening');
      checkoutOpen = true;
      try { window.Paddle.Checkout.open(opts); }
      catch (e) { checkoutOpen = false; if (window.console) console.error('BomPaddle: Checkout.open threw', e); throw e; }
      /* Open watchdog: Checkout.open() returning is not proof the
         overlay appeared. If no loaded/closed/error/completed
         event arrives, unstick checkoutOpen and tell the page, so
         the buyer gets a retry instead of a permanently busy
         button. A late overlay is not harmed: a retry re-opens. */
      clearWatchdog();
      openWatchdog = setTimeout(function () {
        openWatchdog = null;
        if (!checkoutOpen) return;
        checkoutOpen = false;
        try { window.dispatchEvent(new Event('bom-paddle-error')); } catch (e) {}
        var el = document.querySelector('[data-paddle-status]');
        if (el) el.textContent = 'Checkout is taking a long time to open — please try again.';
      }, 12000);
      return true;
    });
  }

  /* Buy price display must match what checkout will charge — the
     gift-page lesson (Dec 29) applied to buy: a German homepage
     promising "8 \u20ac" opened a \u00a5800 Paddle overlay from Japan, and
     an en-US browser on that page would have paid Stripe's $8.
     Predict the rail exactly as buy-smart.js will decide it
     (?rail= pin, Japanese edition, remembered pin, then region):
     Stripe rail shows $8; Paddle rail shows Paddle's own
     IP-localized PricePreview total for the public price, with a
     placeholder while it loads and no price at all if the preview
     fails — never a static price from another country. Only the
     known buy-price tokens are swapped; the $5 founding link and
     the $8,825.23 savings figure are untouched. */
  function localizeBuyPrice() {
    if (document.getElementById('gift-form')) return; /* gift.js owns it */
    if (/thanks|redeem|download/.test(location.pathname)) return;
    /* Placeholder is ellipsis + a private-use marker, and only
       that exact sequence is a token: a bare ellipsis in the copy
       ("Opening secure checkout…", prose) must never be eaten. */
    var TOKEN = /\$8(?!\d|,\d|\.\d)|8\s*\u20ac|\u20ac\s*8(?!\d|,\d|\.\d)|\u00a51,?000|1,?000\s*\u5186|\u20a99,?000|\u20b9700|180\s*K\u010d|\u00a36(?!\d|,\d|\.\d)|\u2026\uE001/g;
    var nodes = [];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode && n.parentNode.nodeName;
        if (p === 'SCRIPT' || p === 'STYLE' || p === 'NOSCRIPT' || p === 'TEXTAREA') {
          return NodeFilter.FILTER_REJECT;
        }
        TOKEN.lastIndex = 0;
        return TOKEN.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var node;
    while ((node = walker.nextNode())) nodes.push(node);
    function swapAll(replacement) {
      nodes.forEach(function (n) {
        TOKEN.lastIndex = 0;
        n.nodeValue = n.nodeValue.replace(TOKEN, replacement)
          .replace(/\s{2,}/g, ' ').replace(/\s*\u2014\s*$/, '');
      });
      TOKEN.lastIndex = 0;
      if (TOKEN.test(document.title)) {
        TOKEN.lastIndex = 0;
        document.title = document.title.replace(TOKEN, replacement)
          .replace(/\s{2,}/g, ' ').replace(/\s*\u2014\s*$/, '');
      }
      TOKEN.lastIndex = 0;
    }
    var rail = decideRail();
    if (rail === 'stripe') { swapAll('$8'); }
    else {
      swapAll('\u2026\uE001');
      previewPrice('public-8').then(function (formatted) {
        swapAll(formatted ? formatted.replace(/\.00$/, '') : '');
      });
    }
    /* Founding/waitlist price on the same page ($5 / \u00a5800 / \u20a97,000 /
       \u20b9450 / 120 K\u010d / 5 \u20ac) has the identical cross-country
       mismatch; localize it against the waitlist price too. */
    var FTOKEN = /US\$\s*5(?!\d)|\$5(?!\d|,\d|\.\d)|5\s*\$(?!\d)|5\s*-\s*\u20ac|5\s*\u20ac|\u20ac\s*5(?!\d|,\d|\.\d)|\u00a5800|800\s*\u5186|5\s*\u30c9\u30eb|\u20a97,?000|\u20b9450|120\s*K\u010d|\u22ef\uE002/g;
    var fnodes = [];
    var fwalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode && n.parentNode.nodeName;
        if (p === 'SCRIPT' || p === 'STYLE' || p === 'NOSCRIPT' || p === 'TEXTAREA') {
          return NodeFilter.FILTER_REJECT;
        }
        FTOKEN.lastIndex = 0;
        return FTOKEN.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var fnode;
    while ((fnode = fwalker.nextNode())) fnodes.push(fnode);
    if (!fnodes.length) return;
    function fswap(replacement) {
      fnodes.forEach(function (n) {
        FTOKEN.lastIndex = 0;
        n.nodeValue = n.nodeValue.replace(FTOKEN, replacement).replace(/\s{2,}/g, ' ');
      });
      FTOKEN.lastIndex = 0;
    }
    if (rail === 'stripe') { fswap('$5'); return; }
    fswap('\u22ef\uE002'); /* distinct marked placeholder: both may share a text node, and a bare \u22ef in copy is never eaten */
    previewPrice('waitlist-5').then(function (formatted) {
      fswap(formatted ? formatted.replace(/\.00$/, '') : '');
    });
  }

  /* Homepage wiring: for a non-US buyer, the pre-purchase button opens
     the Paddle overlay instead of following its Stripe href. US buyers
     are never touched — the anchor keeps its default behavior. If
     Paddle.js cannot load, the click falls back to the Stripe link so
     no buyer is ever stranded. */
  function wire() {
    if (decideRail() !== 'paddle') return;
    var btn = document.querySelector('a[href*="buy.stripe.com"]');
    if (!btn) return;
    var status = document.createElement('p');
    status.setAttribute('data-paddle-status', '1');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    if (btn.parentNode) btn.parentNode.insertBefore(status, btn.nextSibling);
    var wireBusy = false;
    window.addEventListener('pageshow', function () { wireBusy = false; });
    window.addEventListener('bom-paddle-closed', function () { wireBusy = false; status.textContent = ''; });
    window.addEventListener('bom-paddle-error', function () { wireBusy = false; });
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      if (wireBusy) return;
      wireBusy = true;
      status.textContent = openingText();
      openCheckout(tierFromUrl()).then(function (opened) {
        if (!opened) { wireBusy = false; window.location.href = btn.href; }
      }).catch(function () {
        wireBusy = false;
        window.location.href = btn.href;
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { localizeBuyPrice(); wire(); });
  } else {
    localizeBuyPrice();
    wire();
  }

  window.BomPaddle = { openCheckout: openCheckout, previewPrice: previewPrice, region: region };
})();
