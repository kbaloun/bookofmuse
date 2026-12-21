/* Book of Muse — multilingual site copy.
   Site copy only: user-generated content (showcase entries, post cards,
   reader reviews) is marked/skipped and always stays in its original language.
   English (United States) is the default and the source text. */
(function () {
  var LOCALES = [
    { code: 'en-US', flag: '🇺🇸', label: 'English', file: null, lang: 'en' },
    { code: 'ja-JP', flag: '🇯🇵', label: '日本語', file: 'ja', lang: 'ja' },
    { code: 'ko-KR', flag: '🇰🇷', label: '한국어', file: 'ko', lang: 'ko' },
    { code: 'es-MX', flag: '🇲🇽', label: 'Español', file: 'es', lang: 'es-MX' },
    { code: 'pt-BR', flag: '🇧🇷', label: 'Português', file: 'pt', lang: 'pt-BR' },
    { code: 'cs-CZ', flag: '🇨🇿', label: 'Čeština', file: 'cs', lang: 'cs' },
    { code: 'fr-FR', flag: '🇫🇷', label: 'Français', file: 'fr', lang: 'fr' },
    { code: 'de-DE', flag: '🇩🇪', label: 'Deutsch', file: 'de', lang: 'de' },
    { code: 'hi-IN', flag: '🇮🇳', label: 'हिन्दी', file: 'hi', lang: 'hi' },
    { code: 'en-SG', flag: '🇸🇬', label: 'Singlish lah', file: 'en-SG', lang: 'en-SG' },
    { code: 'en-CA', flag: '🇨🇦', label: 'English, eh', file: 'en-CA', lang: 'en-CA' },
    { code: 'en-AU', flag: '🇦🇺', label: 'English, mate', file: 'en-AU', lang: 'en-AU' },
    { code: 'en-GB', flag: '🇬🇧', label: 'Proper British', file: 'en-GB', lang: 'en-GB' }
  ];
  var KEY = 'bom_locale';
  var script = document.querySelector('script[src$="i18n.js"]');
  var base = script ? script.getAttribute('src').replace(/i18n\.js$/, '') : '';
  /* First visit: default to the visitor's region — browser language first,
     then timezone (a static site has no server to read the IP, and we run no
     trackers). A language the reader picks always wins and is remembered. */
  function detectLocale() {
    var nav = (navigator.language || '').toLowerCase();
    if (nav) {
      var byLang = LOCALES.filter(function (l) { return l.code.toLowerCase() === nav; })[0] ||
        LOCALES.filter(function (l) { return l.lang === nav.split('-')[0]; })[0];
      if (byLang && byLang.code !== 'en-US') return byLang.code;
      if (byLang) return byLang.code;
    }
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    var TZ = {
      'Asia/Tokyo': 'ja-JP', 'Asia/Seoul': 'ko-KR', 'Europe/Berlin': 'de-DE', 'Europe/Vienna': 'de-DE',
      'Europe/Zurich': 'de-DE', 'Europe/Paris': 'fr-FR', 'Europe/Prague': 'cs-CZ',
      'Europe/Madrid': 'es-MX', 'America/Mexico_City': 'es-MX', 'America/Sao_Paulo': 'pt-BR',
      'Asia/Singapore': 'en-SG', 'Asia/Kolkata': 'hi-IN', 'Asia/Calcutta': 'hi-IN',
      'Europe/London': 'en-GB'
    };
    if (TZ[tz]) return TZ[tz];
    if (/^Australia\//.test(tz)) return 'en-AU';
    if (/^America\/(Toronto|Vancouver|Winnipeg|Halifax|St_Johns|Edmonton|Regina|Whitehorse|Yellowknife)$/.test(tz)) return 'en-CA';
    return 'en-US';
  }
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  var locale = LOCALES.filter(function (l) { return l.code === (saved || detectLocale()); })[0] || LOCALES[0];

  function buildPicker() {
    var header = document.querySelector('header.site .wrap');
    if (!header || document.querySelector('.lang-picker')) return;
    var wrap = document.createElement('div');
    wrap.className = 'lang-picker';
    var sel = document.createElement('select');
    sel.id = 'lang-select';
    sel.setAttribute('aria-label', 'Language / Country');
    LOCALES.forEach(function (l) {
      var o = document.createElement('option');
      o.value = l.code;
      o.textContent = l.flag + ' ' + l.label;
      if (l.code === locale.code) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener('change', function () {
      try { localStorage.setItem(KEY, sel.value); } catch (e) {}
      location.reload();
    });
    wrap.appendChild(sel);
    header.appendChild(wrap);
  }

  var SKIP = 'script, style, [data-no-i18n], .post-card, [data-showcase-entry], #reviews-list > *, .lang-picker';
  function skipped(node) {
    var el = node.parentElement;
    return !el || el.closest(SKIP);
  }
  function norm(s) { return s.replace(/\s+/g, ' ').trim(); }

  var applying = false;
  function apply(dict) {
    if (!dict) return;
    applying = true;
    if (dict[norm(document.title)]) document.title = dict[norm(document.title)];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (skipped(n)) return NodeFilter.FILTER_REJECT;
        return norm(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (n) {
      var k = norm(n.nodeValue);
      if (dict[k] && dict[k] !== k) {
        var lead = /^\s/.test(n.nodeValue) ? ' ' : '';
        var trail = /\s$/.test(n.nodeValue) ? ' ' : '';
        n.nodeValue = lead + dict[k] + trail;
      }
    });
    document.querySelectorAll('[placeholder], [aria-label], [title]').forEach(function (el) {
      if (el.closest(SKIP)) return;
      ['placeholder', 'aria-label', 'title'].forEach(function (attr) {
        var v = el.getAttribute(attr);
        if (v && dict[norm(v)] && dict[norm(v)] !== norm(v)) el.setAttribute(attr, dict[norm(v)]);
      });
    });
    document.documentElement.lang = locale.lang;
    applying = false;
  }

  document.addEventListener('DOMContentLoaded', function () {
    buildPicker();
    if (!locale.file) return;
    fetch(base + 'i18n/' + locale.file + '.json')
      .then(function (r) { return r.json(); })
      .then(function (dict) {
        apply(dict);
        var pending = null;
        var obs = new MutationObserver(function () {
          if (applying) return;
          clearTimeout(pending);
          pending = setTimeout(function () { apply(dict); }, 300);
        });
        obs.observe(document.body, { childList: true, subtree: true, characterData: true });
      })
      .catch(function () { /* stay in English */ });
  });
})();
