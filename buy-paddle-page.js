/* Paddle buy stub: remember the purchased edition, then auto-open the
   Paddle checkout overlay — no button press. If Paddle is not switched
   on yet (or fails to load), show the fallback note instead of stranding
   the buyer. Success lands on thanks.html (paddle-config SUCCESS_URL). */
(function () {
  var cfg = window.BOM_BUY;
  var edition = document.documentElement.getAttribute('data-edition') || 'en';
  try { localStorage.setItem(cfg.EDITION_KEY, edition); } catch (e) {}
  function fallback() {
    var el = document.getElementById('paddle-fallback');
    if (el) el.style.display = 'block';
  }
  function go() {
    var tier = (new URLSearchParams(window.location.search).get('tier') || document.documentElement.getAttribute('data-tier')) === 'waitlist-5'
      ? 'waitlist-5' : 'public-8';
    if (!window.BomPaddle) { fallback(); return; }
    window.BomPaddle.openCheckout(tier).then(function (opened) {
      if (!opened) fallback();
    }).catch(fallback);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', go);
  } else { go(); }
})();
