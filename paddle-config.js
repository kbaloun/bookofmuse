/* Shim (Phase 1, Dec 30, 2026): commerce config lives in
   buy-config.js (window.BOM_COMMERCE, single source for editions/
   prices/rails). Pages that reference only paddle-config.js
   (homepages, Christmas landings) load it synchronously here;
   pages that already loaded buy-config.js no-op. If the sync
   load is ever blocked, BOM_PADDLE_CONFIG stays undefined and
   paddle-checkout.js is inert — Stripe links still work. */
(function () {
  if (window.BOM_PADDLE_CONFIG) return;
  var src = (document.currentScript && document.currentScript.src) || '';
  var url = src.replace(/paddle-config\.js(\?.*)?$/, 'buy-config.js?v=20261230phase1');
  if (url && url !== src) {
    document.write('<script src="' + url + '"><\/script>');
  }
})();
