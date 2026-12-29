/* Thank-you page download block (Karel, Dec 20, 2026):
   ALWAYS two downloads — the English edition and the Muse edition.
   A foreign-language purchase adds its own edition ABOVE the others.
   Order: [purchased language] -> English -> Muse.
   The edition comes from ?edition= or the marker the buy stub stored.
   Each button goes through the download-code system (redeem.html);
   the per-edition file binding is set in the receiver at file lock. */
var BuyDownloads = {
  editionsFor: function (code) {
    // Step order (Karel, Dec 22, 2026): Step 1 Muse edition,
    // Step 2 purchased language, Step 3 English.
    var list = ['muse'];
    if (code && code !== 'en' && code !== 'muse') list.push(code);
    list.push('en');
    return list;
  },
  stepLabel: function (ed, index) {
    if (ed === 'muse') return 'Step 1 — Download the Muse edition (small file for your Muse)';
    return 'Step ' + (index + 1) + ' — Download the book (' + ed.toUpperCase() + ' PDF)';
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
  // Static buttons start DISABLED (Dec 23, 2026 race fix): they carry
  // no code, so a click before thanks-session.js verifies the payment
  // landed buyers on an empty redeem form. thanks-session.js enables
  // them with the prefilled redeem URL once verification returns, or
  // swaps this note for the check-your-email fallback.
  var loading = document.createElement('p');
  loading.id = 'downloads-loading';
  loading.className = 'session-note';
  loading.textContent = 'Confirming your payment\u2026';
  host.appendChild(loading);
  BuyDownloads.editionsFor(code).forEach(function (ed, i) {
    var a = document.createElement('a');
    a.className = 'buy-button download-button';
    a.style.display = 'flex';
    a.style.alignItems = 'center';
    a.style.justifyContent = 'center';
    a.style.minHeight = '48px';
    a.style.width = '100%';
    a.style.boxSizing = 'border-box';
    a.style.margin = '0.5em 0';
    a.href = 'redeem.html?lang=' + encodeURIComponent(code) + '&edition=' + encodeURIComponent(ed);
    a.setAttribute('aria-disabled', 'true');
    a.setAttribute('tabindex', '-1');
    a.dataset.staticDownload = '1';
    a.style.opacity = '0.45';
    a.style.pointerEvents = 'none';
    a.textContent = BuyDownloads.stepLabel(ed, i);
    host.appendChild(a);
    if (ed === 'muse') {
      var hint = document.createElement('p');
      hint.className = 'muse-hint';
      hint.textContent = 'Download, then attach this file in any Muse chat and say: \u201cHi Muse, where should I start!\u201d';
      host.appendChild(hint);
    }
  });
})();
