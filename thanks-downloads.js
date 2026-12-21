/* Thank-you page download block (Karel, Dec 20, 2026):
   ALWAYS two downloads — the English edition and the Muse edition.
   A foreign-language purchase adds its own edition ABOVE the others.
   Order: [purchased language] -> English -> Muse.
   The edition comes from ?edition= or the marker the buy stub stored.
   Each button goes through the download-code system (redeem.html);
   the per-edition file binding is set in the receiver at file lock. */
var BuyDownloads = {
  editionsFor: function (code) {
    var list = [];
    if (code && code !== 'en' && code !== 'muse') list.push(code);
    list.push('en');
    list.push('muse');
    return list;
  }
};
(function () {
  var cfg = window.BOM_BUY;
  if (!cfg) return;
  var code = new URLSearchParams(window.location.search).get('edition');
  if (!code) {
    try { code = localStorage.getItem(cfg.EDITION_KEY); } catch (e) {}
  }
  if (code === 'jp') code = 'ja';
  if (!code || !cfg.EDITIONS[code]) code = 'en';
  var host = document.getElementById('downloads');
  if (!host) return;
  BuyDownloads.editionsFor(code).forEach(function (ed) {
    var a = document.createElement('a');
    a.className = 'buy-button download-button';
    a.style.display = 'block';
    a.style.margin = '0.5em 0';
    a.href = 'redeem.html?edition=' + encodeURIComponent(ed);
    a.textContent = 'Download — ' + (cfg.EDITIONS[ed] || ed);
    host.appendChild(a);
    if (ed === 'muse') {
      var hint = document.createElement('p');
      hint.className = 'muse-hint';
      hint.textContent = 'Download, then attach this file in any Muse chat and say: \u201cHand this book to your Muse, and ask it where someone like you should start.\u201d';
      host.appendChild(hint);
    }
  });
})();
