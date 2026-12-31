/* Stripe buy stub: remember the purchased edition, then hand the buyer
   straight to the Stripe checkout. One click from /buy to checkout. */
(function () {
  var cfg = window.BOM_BUY;
  var commerce = window.BOM_COMMERCE;
  var edition = document.documentElement.getAttribute('data-edition') || 'en';
  try { localStorage.setItem(cfg.EDITION_KEY, edition); } catch (e) {}
  /* Japan pause (Dec 31, 2026): /s/ forced-Stripe is not a bypass. */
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
     (mirrors buy-smart.js) — a mistyped tier on /buy5 or /add
     must never silently charge the $8 public price. */
  var tier = commerce.tierFromSearch(window.location.search,
    document.documentElement.getAttribute('data-tier'),
    ['public-8', 'waitlist-5', 'addon-3']) || 'public-8';
  var url = commerce.stripeUrlFor(tier);
  window.location.replace(url);
})();
