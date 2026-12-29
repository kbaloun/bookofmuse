/* Stripe buy stub: remember the purchased edition, then hand the buyer
   straight to the Stripe checkout. One click from /buy to checkout. */
(function () {
  var cfg = window.BOM_BUY;
  var edition = document.documentElement.getAttribute('data-edition') || 'en';
  try { localStorage.setItem(cfg.EDITION_KEY, edition); } catch (e) {}
  /* Unknown ?tier= fails closed to the stub's own data-tier
     (mirrors buy-smart.js) — a mistyped tier on /buy5 or /add
     must never silently charge the $8 public price. */
  var tier = null;
  try { tier = new URLSearchParams(window.location.search).get('tier'); } catch (e) {}
  if (['public-8', 'waitlist-5', 'addon-3'].indexOf(tier) === -1) {
    tier = document.documentElement.getAttribute('data-tier');
  }
  var url = tier === 'waitlist-5' ? cfg.STRIPE_WAITLIST_5 : tier === 'addon-3' ? cfg.STRIPE_ADDON_3 : cfg.STRIPE_PUBLIC_8;
  window.location.replace(url);
})();
