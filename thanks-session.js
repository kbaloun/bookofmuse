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


  /* Same fbclid guard as redeem.js (Dec 23, 2026): route signed
   * PDF URLs through dl.html so Meta tracking params appended by
   * in-app browsers cannot break the GCS signature. */
  function wrapDownloadUrl(url) {
    try {
      var u = new URL(url);
      if (u.protocol !== 'https:') return url;
      var b64 = btoa(unescape(encodeURIComponent(url)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return 'dl.html?t=' + b64;
    } catch (e) { return url; }
  }

  // Download-click beacon (Dec 24, 2026): fire-and-forget tap log
  // to the download receiver; failure never blocks the download.
  function clickBeacon(edition, code, email) {
    try {
      var payload = JSON.stringify({ action: 'download-click', edition: edition,
        path: 'thanks', code: code || '', email: email || '' });
      var url = 'https://script.google.com/macros/s/AKfycbwhM4uR3Sp6j4a6fRQiRCjy2ohl0Q8muXvijaQf_0pT5AGPJKHulb0lMSJSt4JCFMFj/exec';
      if (navigator.sendBeacon) navigator.sendBeacon(url, new Blob([payload], { type: 'text/plain;charset=utf-8' }));
      else fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: payload, keepalive: true }).catch(function () {});
    } catch (e) {}
  }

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

      /* Meta Pixel Purchase (Dec 24, 2026): fires ONLY on a verified
       * receiver response (out.ok), never on a bare thanks visit.
       * Once per payment proof: localStorage guard + eventID=proof
       * for Meta-side dedupe. Value is the actual charged amount +
       * currency from the receiver (Dec 24, 2026); the USD list price
       * is only the fallback when the actual amount is absent:
       * $3 translated-edition add-on, $5 gift / waitlist, else $8.
       * Tier detection (Dec 24, 2026) reads whatever the receiver
       * sends — out.tier / out.addon / out.amountCents, nested
       * metadata — then a ?tier= on this page's URL; an add-on must
       * never fall back to the $8 book price. */
      try {
        var _pk = 'bom-purchase-' + rail + '-' + proof;
        if (window.fbq && !localStorage.getItem(_pk)) {
          var _meta = out.metadata || out.meta || {};
          var _tier = String(out.tier || out.priceTier || _meta.tier ||
            params.get('tier') || '').toLowerCase();
          var _isAddon = out.addon === true || out.isAddon === true ||
            _meta.addon === true || _tier === 'addon-3' ||
            _tier === 'addon' || _tier === 'add-on' ||
            out.amountCents === 300 || _meta.amountCents === 300;
          var _actual = (typeof out.amount === 'number' && out.amount > 0)
            ? out.amount
            : ((typeof out.amountCents === 'number' && out.amountCents > 0)
              ? out.amountCents / 100 : null);
          fbq('track', 'Purchase',
            { content_name: 'Muse It!', content_type: 'product',
              value: _actual !== null ? _actual
                : (_isAddon ? 3
                  : ((out.gift || _tier === 'gift-5' || _tier === 'waitlist-5')
                    ? 5 : 8)),
              currency: _actual !== null ? (out.currency || _meta.currency || 'USD') : 'USD' },
            { eventID: proof });
          localStorage.setItem(_pk, '1');
        }
      } catch (e) {}
      if (out.gift) {
        // Gift confirmation (Karel, Dec 23, 2026): bright banner high
        // on the page, above the steps/code, in the buyer's language.
        var GIFT_STRINGS = {
          en: ['Sent! {email} has Muse It! in their inbox, with your message.', 'Your recipient'],
          ja: ['\u9001\u4fe1\u3057\u307e\u3057\u305f\uff01{email} \u306e\u53d7\u4fe1\u7bb1\u306b\u3001\u3042\u306a\u305f\u306e\u30e1\u30c3\u30bb\u30fc\u30b8\u3068\u4e00\u7dd2\u306b\u300eMuse It!\u300f\u304c\u5c4a\u3044\u3066\u3044\u307e\u3059\u3002', '\u53d7\u53d6\u4eba'],
          ko: ['\ubcf4\ub0c8\uc2b5\ub2c8\ub2e4! {email}\uc758 \ubc1b\uc740\ud3b8\uc9c0\ud568\uc5d0 \ub2f9\uc2e0\uc758 \uba54\uc2dc\uc9c0\uc640 \ud568\uaed8 \u300eMuse It!\u300f\uc774 \ub3c4\ucc29\ud588\uc2b5\ub2c8\ub2e4.', '\ubc1b\ub294 \ubd84'],
          es: ['\u00a1Enviado! {email} tiene Muse It! en su bandeja de entrada, con tu mensaje.', 'Tu destinatario'],
          pt: ['Enviado! {email} tem o Muse It! na caixa de entrada, com a sua mensagem.', 'Seu destinat\u00e1rio'],
          cs: ['Odesl\u00e1no! {email} m\u00e1 Muse It! ve sv\u00e9 schr\u00e1nce i s va\u0161\u00ed zpr\u00e1vou.', 'V\u00e1\u0161 p\u0159\u00edjemce'],
          fr: ['Envoy\u00e9 ! {email} a Muse It! dans sa bo\u00eete de r\u00e9ception, avec votre message.', 'Votre destinataire'],
          de: ['Gesendet! {email} hat Muse It! im Posteingang, zusammen mit deiner Nachricht.', 'Dein Empf\u00e4nger'],
          hi: ['\u092d\u0947\u091c \u0926\u093f\u092f\u093e! {email} \u0915\u0947 \u0907\u0928\u092c\u0949\u0915\u094d\u0938 \u092e\u0947\u0902 \u0906\u092a\u0915\u0947 \u0938\u0902\u0926\u0947\u0936 \u0938\u0939\u093f\u0924 Muse It! \u092a\u0939\u0941\u0901\u091a \u0917\u092f\u093e \u0939\u0948\u0964', '\u0906\u092a\u0915\u0947 \u092a\u094d\u0930\u093e\u092a\u094d\u0924\u0915\u0930\u094d\u0924\u093e']
        };
        var glang = (out.lang || params.get('lang') || params.get('edition') || '').split('-')[0];
        if (!GIFT_STRINGS[glang]) { try { glang = (localStorage.getItem('bom_locale') || '').split('-')[0]; } catch (e) {} }
        if (!GIFT_STRINGS[glang]) glang = (document.documentElement.lang || navigator.language || 'en').split('-')[0];
        var gs = GIFT_STRINGS[glang] || GIFT_STRINGS.en;
        var banner = document.createElement('p');
        banner.id = 'gift-sent-banner';
        banner.setAttribute('role', 'status');
        banner.textContent = gs[0].replace('{email}', out.recipientEmail || gs[1]);
        banner.style.cssText = 'background:#ffcf3f;color:#1a1a1a;font-weight:700;font-size:1.15em;line-height:1.4;padding:0.8em 1em;border-radius:10px;margin:1em 0;';
        var main = document.querySelector('main');
        var h1 = main ? main.querySelector('h1') : null;
        if (h1 && h1.parentNode) h1.parentNode.insertBefore(banner, h1.nextSibling);
        else if (main) main.insertBefore(banner, main.firstChild);
        note.remove();
        var dlSection = document.getElementById('your-downloads');
        if (dlSection) dlSection.style.display = 'none';
        alertWhenReady(true);
        return;
      }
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
        b.addEventListener('click', function () { clickBeacon(ed, out.code, out.email); if (files[ed].driveUrl) { window.open(wrapDownloadUrl(files[ed].driveUrl),'_blank','noopener'); } else { download(files[ed]); } });
        box.appendChild(b);
        if (ed === 'muse') {
          var hint = document.createElement('p');
          hint.className = 'muse-hint';
          hint.textContent = 'Paste your private Muse link from your email into Muse, or download then attach this file in any Muse chat and say: \u201cHi Muse, where should I start!\u201d';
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
