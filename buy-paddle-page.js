/* Paddle buy stub: remember the purchased edition, then auto-open the
   Paddle checkout overlay — no button press. If Paddle is not switched
   on yet (or fails to load), show the fallback note instead of stranding
   the buyer. Success lands on thanks.html (paddle-config SUCCESS_URL).

   Closed / error / bfcache (QA pass 22-24): paddle-checkout.js
   dispatches bom-paddle-closed / bom-paddle-error when the overlay
   goes away without a purchase — show the fallback with a retry
   button instead of leaving "checkout is opening…" forever. A
   bfcache restore (pageshow persisted, e.g. Back from thanks.html)
   likewise shows the fallback and must NOT auto-reopen checkout;
   reopening is the buyer's tap on the retry button. */
(function () {
  var cfg = window.BOM_BUY;
  var commerce = window.BOM_COMMERCE;
  var edition = document.documentElement.getAttribute('data-edition') || 'en';
  try { if (cfg) localStorage.setItem(cfg.EDITION_KEY, edition); } catch (e) {}

  var RETRY_LABEL = {
    en: 'Try checkout again',
    ja: '決済をもう一度開く',
    ko: '결제 다시 열기',
    es: 'Intentar el pago de nuevo',
    pt: 'Tentar o pagamento de novo',
    cs: 'Zkusit platbu znovu',
    fr: 'Réessayer le paiement',
    de: 'Zahlung erneut versuchen',
    hi: 'भुगतान फिर से खोलें'
  };
  var FALLBACK_TEXT = {
    en: "The checkout didn't open.",
    ja: '決済画面が開きませんでした。',
    ko: '결제 창이 열리지 않았습니다.',
    es: 'El pago no se abrió.',
    pt: 'O pagamento não abriu.',
    cs: 'Pokladna se neotevřela.',
    fr: "Le paiement ne s'est pas ouvert.",
    de: 'Die Kasse hat sich nicht geöffnet.',
    hi: 'चेकआउट नहीं खुला।'
  };
  function pageLang() {
    var l = String(document.documentElement.lang || edition || 'en')
      .split('-')[0].toLowerCase();
    if (l === 'jp') l = 'ja';
    return RETRY_LABEL[l] ? l : 'en';
  }

  var busy = false;
  var completed = false;

  /* The p/ stubs ship #paddle-fallback in the page (localized, with
     the support email); create it if a stub ever lacks one, so the
     buyer is never stranded on the "opening…" line. The retry
     button is injected either way — one tap reopens checkout. */
  function ensureFallback() {
    var el = document.getElementById('paddle-fallback');
    if (!el) {
      el = document.createElement('div');
      el.id = 'paddle-fallback';
      el.className = 'notice';
      var p = document.createElement('p');
      var strong = document.createElement('strong');
      strong.textContent = FALLBACK_TEXT[pageLang()];
      p.appendChild(strong);
      p.appendChild(document.createTextNode(' '));
      var a = document.createElement('a');
      a.href = 'mailto:karel@safertogether.us';
      a.textContent = 'karel@safertogether.us';
      p.appendChild(a);
      el.appendChild(p);
      var main = document.querySelector('main') || document.body;
      if (main) main.appendChild(el);
    }
    if (!el.querySelector('[data-paddle-retry]')) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn';
      btn.setAttribute('data-paddle-retry', '1');
      btn.textContent = RETRY_LABEL[pageLang()];
      btn.addEventListener('click', function () { go(); });
      el.appendChild(btn);
    }
    return el;
  }
  function fallback() {
    busy = false;
    if (completed) return; /* redirect to thanks.html is imminent */
    var el = ensureFallback();
    el.style.display = 'block';
    var btn = el.querySelector('[data-paddle-retry]');
    if (btn) btn.disabled = false;
  }
  function hideFallback() {
    var el = document.getElementById('paddle-fallback');
    if (el) el.style.display = 'none';
  }

  function go() {
    if (busy) return;
    /* Japan pause (Dec 31, 2026): show the pause, never open,
       never offer a retry that would re-block. */
    var pauseEnv = { saved: (function(){try{return localStorage.getItem('bom_locale');}catch(e){return null;}})(),
      nav: navigator.language || '',
      tz: (function(){try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch(e){return '';}})() };
    if (commerce.japanPaymentPaused({ edition: edition,
          pathname: window.location.pathname,
          saved: pauseEnv.saved, nav: pauseEnv.nav, tz: pauseEnv.tz })) {
      commerce.showJapanPaused(edition);
      return;
    }
    /* Unknown ?tier= fails closed to the stub's own data-tier
       (mirrors buy-smart.js) — never silently the $8 public tier. */
    var tier = commerce.tierFromSearch(window.location.search,
      document.documentElement.getAttribute('data-tier'),
    ['public-8', 'waitlist-5', 'addon-3']) || 'public-8';
    if (!window.BomPaddle) { fallback(); return; }
    busy = true;
    hideFallback();
    window.BomPaddle.openCheckout(tier).then(function (opened) {
      /* opened=true means the overlay was asked to open; busy stays
         set until closed/error/completed/pageshow so a stray second
         tap cannot stack overlays. */
      if (!opened) fallback();
    }).catch(fallback);
  }

  window.addEventListener('bom-paddle-closed', fallback);
  window.addEventListener('bom-paddle-error', fallback);
  window.addEventListener('bom-paddle-completed', function () { busy = false; completed = true; });
  window.addEventListener('pageshow', function (ev) {
    /* bfcache restore only: first-load pageshow (persisted=false)
       must not flash the fallback over the auto-opening checkout,
       and a restore must never auto-reopen it. */
    if (ev && ev.persisted) { completed = false; fallback(); }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', go);
  } else { go(); }
})();
