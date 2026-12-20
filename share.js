/* Thank-you page share buttons (Karel, Dec 20, 2026): a buyer shares
 * their purchase to Facebook, Instagram, Threads, LinkedIn, email, or
 * by copying the link. The shared address is the book's home page —
 * never the thank-you URL, which carries the buyer's checkout proof.
 * Instagram has no web share intent: its button uses the native share
 * sheet where the browser offers one (Instagram appears there), and
 * otherwise copies the link for pasting. */
(function () {
  var host = document.getElementById('share-buttons');
  if (!host) return;

  var SHARE_URL = 'https://bookofmuse.com/';
  var TEXT = 'I just bought Muse It! — 11 Deep Ways Muse Will Change Your Life.';
  var STYLE =
    'display:inline-block;margin:0.25em 0.5em 0.25em 0;' +
    'padding:0.45em 0.9em;border:1px solid currentColor;' +
    'border-radius:999px;text-decoration:none;cursor:pointer;' +
    'background:transparent;font:inherit;color:inherit;';

  function linkButton(label, href) {
    var a = document.createElement('a');
    a.textContent = label;
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.setAttribute('style', STYLE);
    host.appendChild(a);
  }

  function actionButton(label, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('style', STYLE);
    b.addEventListener('click', function () { onClick(b); });
    host.appendChild(b);
  }

  function flash(b, msg) {
    var old = b.textContent;
    b.textContent = msg;
    setTimeout(function () { b.textContent = old; }, 2500);
  }

  function copyLink(done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(SHARE_URL).then(done, done);
    } else { done(); }
  }

  linkButton('Facebook',
    'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(SHARE_URL));
  actionButton('Instagram', function (b) {
    if (navigator.share) {
      navigator.share({ title: 'Muse It!', text: TEXT, url: SHARE_URL })
        .catch(function () {});
    } else {
      copyLink(function () { flash(b, 'Link copied — paste it in Instagram'); });
    }
  });
  linkButton('Threads',
    'https://www.threads.net/intent/post?text=' +
    encodeURIComponent(TEXT + ' ' + SHARE_URL));
  linkButton('LinkedIn',
    'https://www.linkedin.com/sharing/share-offsite/?url=' +
    encodeURIComponent(SHARE_URL));
  linkButton('Email',
    'mailto:?subject=' + encodeURIComponent('Muse It!') +
    '&body=' + encodeURIComponent(TEXT + '\n' + SHARE_URL));
  actionButton('Copy link', function (b) {
    copyLink(function () { flash(b, 'Copied!'); });
  });
})();
