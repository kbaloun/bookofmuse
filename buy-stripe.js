/* Stripe buy stub: remember the purchased edition, then hand the buyer
   straight to the Stripe checkout. One click from /buy to checkout. */
(function () {
  var cfg = window.BOM_BUY;
  var edition = document.documentElement.getAttribute('data-edition') || 'en';
  try { localStorage.setItem(cfg.EDITION_KEY, edition); } catch (e) {}
  var tier = (new URLSearchParams(window.location.search).get('tier') || document.documentElement.getAttribute('data-tier'));
  var url = tier === 'waitlist-5' ? cfg.STRIPE_WAITLIST_5 : tier === 'addon-3' ? cfg.STRIPE_ADDON_3 : cfg.STRIPE_PUBLIC_8;
  window.location.replace(url);
})();
