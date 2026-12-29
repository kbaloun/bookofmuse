/* Book of Muse — thank-you page add-on offer (Dec 22, 2026).
   Existing customers can add a translated edition for $3, one per
   purchase (multi-item cart is Edition 1.1 topic 26). Each link goes
   to that language's /add door, which remembers the edition and
   routes to the $3 checkout. The language the buyer just bought is
   not offered again. */
(function () {
  var cfg = window.BOM_BUY;
  if (!cfg) return;
  var host = document.getElementById('addon-links');
  if (!host) return;
  var bought = '';
  try { bought = localStorage.getItem(cfg.EDITION_KEY) || ''; } catch (e) {}
  var langs = ['ja', 'es', 'pt', 'cs', 'fr', 'de', 'ko', 'hi'];
  langs.forEach(function (code) {
    if (code === bought) return;
    var a = document.createElement('a');
    a.href = '/' + code + '/add';
    a.className = 'download-btn addon-btn';
    a.textContent = 'Add: ' + (cfg.EDITIONS[code] || code) + ' — $3';
    a.style.display = 'flex';
    a.style.alignItems = 'center';
    a.style.justifyContent = 'center';
    a.style.minHeight = '48px';
    a.style.width = '100%';
    a.style.boxSizing = 'border-box';
    a.style.margin = '0.4em 0';
    host.appendChild(a);
  });
})();
