/* Book of Muse — thank-you page session door (Dec 20, 2026).
 *
 * A direct buyer lands here from checkout carrying a proof in the
 * URL: ?cs=<Stripe Checkout Session id> (the payment link's success
 * URL carries {CHECKOUT_SESSION_ID}) or ?txn=<Paddle transaction id>
 * (paddle-checkout.js appends it). This script presents the proof to
 * the paid-fulfillment receiver (BOM_BUY.FULFILLMENT_ENDPOINT), which
 * verifies the payment with the processor server-side — the ID alone
 * proves nothing — and, on a verified answer, returns the buyer's
 * edition files (base64, the same payload shape redeem.js handles).
 * The direct-download buttons render ABOVE the download-code buttons
 * that thanks-downloads.js put in the same block, in the same
 * edition order: purchased language, then English, then Muse.
 *
 * The emailed download code stays the backup path and is never
 * burned by this flow; gifts and KDP claims keep the code path.
 *
 * While FULFILLMENT_ENDPOINT is empty (receiver not deployed yet),
 * or when the page carries no proof, this script does nothing at
 * all. On any failure it leaves the existing buttons in place and
 * shows one gentle line pointing at the emailed code. Direct
 * buttons are rendered ONLY from a verified receiver response.
 */
(function () {
  var cfg = window.BOM_BUY;
  if (!cfg) return;

  var params = new URLSearchParams(window.location.search);
  var cs = params.get('cs');
  var txn = params.get('txn');
  var rail = cs ? 'stripe' : (txn ? 'paddle' : null);
  var proof = cs || txn;

  var host = document.getElementById('downloads');
  if (!host) return;

  // No proof (e.g. Paddle's plain successUrl won the redirect race
  // before Dec 23, 2026): static buttons stay disabled and the
  // buyer is pointed at the emailed prefilled link instead of an
  // empty redeem form.
  var FALLBACK = 'Your download code and prefilled download link are on their way by email — please check your inbox (and spam folder) and use the link there.';
  function fallback() {
    var loading = document.getElementById('downloads-loading');
    if (loading) loading.textContent = FALLBACK;
  }
  if (!rail || !proof) { fallback(); return; }

  var endpoint = cfg.FULFILLMENT_ENDPOINT;
  if (!endpoint) { fallback(); return; }

  var box = document.createElement('div');
  box.id = 'session-downloads';
  host.insertBefore(box, host.firstChild);

  var note = document.createElement('p');
  note.className = 'session-note';
  note.textContent = 'Confirming your payment…';
  box.appendChild(note);


  /* Saurabh's notification idea (Dec 23, 2026), thanks-page half:
   * payment confirmation takes a few seconds; if the buyer tabbed
   * away, flash the tab title and buzz when copies land. No
   * permission prompt here — there was no tap on this page to hang
   * it on, and the wait is short; a notification fires only if
   * permission was already granted elsewhere. Elapsed seconds on
   * the confirming note so the wait never looks stuck. */
  var _origTitle = document.title;
  function alertWhenReady(ok) {
    try { if (navigator.vibrate) navigator.vibrate(200); } catch (e) {}
    if (!document.hidden) return;
    document.title = ok ? '\u2713 Muse It! — ready' : '! Muse It!';
    var restore = function () {
      if (!document.hidden) {
        document.title = _origTitle;
        document.removeEventListener('visibilitychange', restore);
        window.removeEventListener('focus', restore);
      }
    };
    document.addEventListener('visibilitychange', restore);
    window.addEventListener('focus', restore);
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        var n = new Notification('Muse It!', {
          body: ok ? 'Payment confirmed — your copies are ready.' : 'Check your email for your download link.',
          tag: 'muse-it-thanks'
        });
        n.onclick = function () { window.focus(); n.close(); };
      }
    } catch (e) {}
  }
  var _t0 = Date.now();
  var _elapsed = document.createElement('span');
  _elapsed.textContent = ' \u00b7 0s';
  note.appendChild(_elapsed);
  var _tick = setInterval(function () {
    if (!_elapsed.isConnected) {
      clearInterval(_tick); return;
    }
    _elapsed.textContent = ' \u00b7 ' + Math.round((Date.now() - _t0) / 1000) + 's';
  }, 1000);

  function fail() {
    alertWhenReady(false);
    note.textContent = FALLBACK;
    fallback();
  }

  // Same base64 -> Blob -> download hand-off as redeem.js.
  function download(file) {
    var bytes = Uint8Array.from(atob(file.base64), function (c) { return c.charCodeAt(0); });
    var blob = new Blob([bytes], { type: file.mimeType || 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.fileName || 'Muse-It';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Same fetch shape as redeem.js: a simple text/plain POST (no
  // preflight) whose JSON response this page MUST read.
  fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'verifySession', rail: rail, proof: proof , edition: (params.get('edition') || (function () { try { return localStorage.getItem(cfg.EDITION_KEY) || ''; } catch (e) { return ''; } })()) })
  })
    .then(function (res) { return res.json(); })
    .then(function (out) {
      if (!out || !out.ok) { fail(); return; }
      if (out.gift) { note.textContent = 'Sent. ' + (out.recipientEmail || 'Your recipient') + ' has Muse It! in their inbox, with your message.'; var dl=document.getElementById('downloads'); if(dl){var kids=dl.children; for(var i=kids.length-1;i>=0;i--){if(kids[i].id!=='session-downloads')kids[i].style.display='none';}} return; }
      if (out.held) {
        // Legacy branch: codes are no longer held (Karel, Dec 20,
        // 2026 — downloads are available right at purchase). A code
        // created before that ruling can still surface here until
        // releaseHeldCodes() frees it.
        note.textContent =
          'Your purchase is confirmed — thank you. Your download code ' +
          'arrives by email shortly.';
        if (out.email) {
          // The address gets its own element so the sentence around
          // it stays in whole text nodes the dictionary can match —
          // an address interpolated into one string never matches a
          // key (i18n.js translates whole normalized text nodes).
          note.appendChild(document.createTextNode(' It was sent to '));
          var sentTo = document.createElement('span');
          sentTo.textContent = out.email;
          note.appendChild(sentTo);
          note.appendChild(document.createTextNode('.'));
        }
        return;
      }
      var files = out.files || {};
      var present = Object.keys(files);
      if (!present.length) { fail(); return; }
      // Edition order rule: purchased language, English, Muse.
      var lang = null;
      for (var i = 0; i < present.length; i++) {
        if (present[i] !== 'en' && present[i] !== 'muse') { lang = present[i]; break; }
      }
      var ordered = (window.BuyDownloads
        ? BuyDownloads.editionsFor(lang || 'en')
        : present).filter(function (ed) { return files[ed]; });
      alertWhenReady(true);
      note.textContent = 'Payment confirmed — your copies are ready:';
      if (out.code) {
        var codeNote = document.createElement('p');
        codeNote.className = 'session-note';
        codeNote.appendChild(document.createTextNode('Your download code is '));
        var codeEl = document.createElement('strong');
        codeEl.textContent = out.code;
        codeNote.appendChild(codeEl);
        codeNote.appendChild(document.createTextNode(
          ' — it is also in your email, already filled in at the link there.'));
        box.appendChild(codeNote);
      }
      ordered.forEach(function (ed, i) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'buy-button download-button';
        b.style.display = 'block';
        b.style.margin = '0.5em 0';
        b.textContent = (window.BuyDownloads ? BuyDownloads.stepLabel(ed, i) : 'Download — ' + (cfg.EDITIONS[ed] || ed));
        b.addEventListener('click', function () { if (files[ed].driveUrl) { window.location.href = files[ed].driveUrl; } else { download(files[ed]); } });
        box.appendChild(b);
        if (ed === 'muse') {
          var hint = document.createElement('p');
          hint.className = 'muse-hint';
          hint.textContent = 'Download, then attach this file in any Muse chat and say: \u201cHi Muse, where should I start!\u201d';
          box.appendChild(hint);
        }
      });
      // Show the buyer the address their backup code went to, while
      // they are still standing here to spot a typo (Karel, Dec 20,
      // 2026). The address comes from the verified receiver
      // response, never from the page URL.
      var loading = document.getElementById('downloads-loading');
      if (loading) loading.remove();
      // Verified direct buttons are rendered above; remove the
      // static placeholder buttons + their hint so buyers never see
      // duplicate Step buttons (Karel, Dec 23, 2026).
      var statics = host.querySelectorAll('a[data-static-download], :scope > .muse-hint');
      for (var li = 0; li < statics.length; li++) statics[li].remove();
      if (out.email) {
        var mailNote = document.createElement('p');
        mailNote.className = 'session-note';
        // Same node split as the held note above: sentence fragment,
        // the address in its own element, then the rest — each part
        // a whole text node the dictionary can translate.
        mailNote.appendChild(document.createTextNode(
          'Your backup download code was sent to '));
        var addr = document.createElement('span');
        addr.textContent = out.email;
        mailNote.appendChild(addr);
        mailNote.appendChild(document.createTextNode(
          '. If that address looks wrong, email ' +
          'karel@safertogether.us and we will reissue your code.'));
        box.appendChild(mailNote);
      }
    })
    .catch(fail);
})();
