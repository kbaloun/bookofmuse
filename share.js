/* Thank-you page share strip (Karel, Dec 20, 2026): a standard row of
 * colored brand icons — Facebook, Instagram, Threads, LinkedIn,
 * email, copy link. The shared address is the buyer's friends-price
 * door, /buy5 ($5 instead of $8, both rails, region-routed) — never
 * the thank-you URL, which carries the buyer's checkout proof.
 * Instagram has no web share intent: its button uses the native
 * share sheet where the browser offers one (Instagram appears
 * there), and otherwise copies the link for pasting. */
(function () {
  var host = document.getElementById('share-buttons');
  if (!host) return;
  host.setAttribute('style', 'display:flex;flex-wrap:wrap;gap:10px;align-items:center;');

  var SHARE_URL = 'https://bookofmuse.com/buy5';
  /* The shared address is locale-aware (Dec 21, 2026): each language's
   * buy5 stub carries that language's cover and strings in its og:
   * tags, so a buyer who shares in Japanese sends friends to /ja/buy5
   * and the preview renders the Japanese cover. English (and any
   * locale without an edition) keeps the canonical /buy5 above. The
   * locale is picked in the TEXTS pass below, from the same sources. */
  /* The share sentence never enters the DOM — it goes into share
   * URLs, the native share payload, and the mailto body — so the
   * dictionary translator cannot reach it. It carries its own small
   * locale table instead, picked the way i18n.js picks: the saved
   * bom_locale first, then the browser language, then English. */
  var TEXTS = {
    en: "I just bought Muse It! — here's my friends price: $5 instead of $8.",
    ja: 'Muse It! を買ったよ。友だち価格だと $8 じゃなくて $5 だよ。',
    es: '¡Acabo de comprar Muse It! — aquí tienes mi precio para amigos: $5 en lugar de $8.',
    pt: 'Acabei de comprar o Muse It! — aqui vai meu preço de amigo: $5 em vez de $8.',
    cs: 'Právě jsem si koupil Muse It! — tady máš moji přátelskou cenu: $5 místo $8.',
    fr: "Je viens d'acheter Muse It! — voici mon prix d'ami : $5 au lieu de $8.",
    de: 'Ich habe mir gerade Muse It! gekauft — hier ist mein Freundschaftspreis: $5 statt $8.',
    ko: '방금 Muse It!을 샀어요 — 제 친구 할인가예요: $8 대신 $5예요.',
    hi: 'मैंने अभी-अभी Muse It! खरीदा है — तुम्हारे लिए दोस्तों वाली कीमत है: $8 की जगह $5।'
  };
  var TEXT = TEXTS.en;
  (function () {
    var saved = null;
    try { saved = localStorage.getItem('bom_locale'); } catch (e) {}
    var short = String(saved || navigator.language || '').split('-')[0].toLowerCase();
    if (TEXTS[short]) TEXT = TEXTS[short];
    if (short && short !== 'en' && TEXTS[short]) {
      SHARE_URL = 'https://bookofmuse.com/' + short + '/buy5';
    }
  })();

  var BASE =
    'display:inline-flex;align-items:center;justify-content:center;' +
    'width:44px;height:44px;border-radius:50%;border:none;' +
    'cursor:pointer;text-decoration:none;padding:0;';
  var SVG_OPEN = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">';

  var GLYPHS = {
    facebook: SVG_OPEN +
      '<path fill="#fff" d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>',
    instagram: SVG_OPEN +
      '<g fill="none" stroke="#fff" stroke-width="2">' +
      '<rect x="2.5" y="2.5" width="19" height="19" rx="5.5"/>' +
      '<circle cx="12" cy="12" r="4.25"/></g>' +
      '<circle cx="17.4" cy="6.6" r="1.5" fill="#fff"/></svg>',
    threads: SVG_OPEN +
      '<text x="12" y="17.5" text-anchor="middle" font-size="15" ' +
      'font-weight="700" fill="#fff" font-family="Arial, sans-serif">@</text></svg>',
    linkedin: SVG_OPEN +
      '<path fill="#fff" d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>',
    email: SVG_OPEN +
      '<g fill="none" stroke="#fff" stroke-width="2">' +
      '<rect x="2.5" y="5" width="19" height="14" rx="2"/>' +
      '<path d="M3 7l9 6 9-6"/></g></svg>',
    link: SVG_OPEN +
      '<g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>' +
      '<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></g></svg>',
    check: SVG_OPEN +
      '<path d="M4 12.5l5 5L20 6.5" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  var COLORS = {
    facebook: '#1877F2',
    instagram: 'linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5)',
    threads: '#000000',
    linkedin: '#0A66C2',
    email: '#6b7280',
    link: '#6b7280'
  };

  function linkButton(key, label, href) {
    var a = document.createElement('a');
    a.innerHTML = GLYPHS[key];
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.title = label;
    a.setAttribute('aria-label', label);
    a.setAttribute('style', BASE + 'background:' + COLORS[key] + ';');
    host.appendChild(a);
  }

  function actionButton(key, label, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = GLYPHS[key];
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('style', BASE + 'background:' + COLORS[key] + ';');
    b.addEventListener('click', function () { onClick(b); });
    host.appendChild(b);
  }

  function flash(b) {
    var old = b.innerHTML;
    b.innerHTML = GLYPHS.check;
    setTimeout(function () { b.innerHTML = old; }, 2500);
  }

  /* Copy status: failure must be visible and recoverable, never a
     checkmark for a copy that did not happen. The URL itself is
     shown selectable so long-press / Ctrl+C can finish the job. */
  var copyStatus = document.createElement('p');
  copyStatus.setAttribute('role', 'status');
  copyStatus.setAttribute('aria-live', 'polite');
  copyStatus.style.cssText = 'flex:1 1 100%;margin:0;overflow-wrap:anywhere;';
  function showCopyFailure() {
    copyStatus.textContent = '';
    copyStatus.appendChild(document.createTextNode(
      "Copy didn't work here — select and copy this link: "));
    var urlSpan = document.createElement('span');
    urlSpan.textContent = SHARE_URL;
    urlSpan.style.userSelect = 'all';
    copyStatus.appendChild(urlSpan);
    try {
      var range = document.createRange();
      range.selectNodeContents(urlSpan);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {}
  }
  function copyLink(onOk) {
    function fallbackCopy() {
      var ta = document.createElement('textarea');
      ta.value = SHARE_URL;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      ta.remove();
      if (ok) { copyStatus.textContent = ''; onOk(); }
      else showCopyFailure();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(SHARE_URL).then(
        function () { copyStatus.textContent = ''; onOk(); },
        fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  linkButton('facebook', 'Share on Facebook',
    'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(SHARE_URL));
  actionButton('instagram', 'Share on Instagram', function (b) {
    if (navigator.share) {
      navigator.share({ title: 'Muse It!', text: TEXT, url: SHARE_URL })
        .catch(function () {});
    } else {
      copyLink(function () { flash(b); });
    }
  });
  linkButton('threads', 'Share on Threads',
    'https://www.threads.net/intent/post?text=' +
    encodeURIComponent(TEXT + ' ' + SHARE_URL));
  linkButton('linkedin', 'Share on LinkedIn',
    'https://www.linkedin.com/sharing/share-offsite/?url=' +
    encodeURIComponent(SHARE_URL));
  linkButton('email', 'Share by email',
    'mailto:?subject=' + encodeURIComponent('Muse It!') +
    '&body=' + encodeURIComponent(TEXT + '\n' + SHARE_URL));
  actionButton('link', 'Copy link', function (b) {
    copyLink(function () { flash(b); });
  });
  host.appendChild(copyStatus);
})();
