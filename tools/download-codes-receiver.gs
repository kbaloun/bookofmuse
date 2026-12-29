/**
 * Book of Muse — one-time download-code receiver (Google Apps Script).
 *
 * Built Dec 4, 2026 (Plan B production pack steps 15 / 15a; Karel's
 * Dec 2, 2026 decision). Modelled on tools/submissions-receiver.gs:
 * same no-new-account pattern — a web app under Karel's Google account,
 * a private Google Sheet as the store, an email notification to Karel.
 *
 * What it does:
 *  - doPost({code, name, email, submitted_from}) validates a one-time
 *    code against the private "Book of Muse — Download Codes"
 *    spreadsheet (tab "Codes"). Codes are single-use.
 *  - On the FIRST valid redemption it marks the code "redeemed",
 *    appends one row to the "Redemptions" tab (timestamp, code,
 *    recipient name/email, edition, result, source) — the redemption
 *    log the pack requires: who picked up a copy, and when — emails
 *    Karel, and returns the direct-edition file itself (base64) so
 *    the private Drive file is never given a public link.
 *  - A code that is unknown, already redeemed, or revoked is refused
 *    and the refusal is also logged in "Redemptions" (result column),
 *    so probing is visible. A revoked code can never redeem.
 *  - A code with status "held" (a paid pre-purchase code issued by
 *    tools/paid-fulfillment-receiver.gs before launch) is refused
 *    gently — the book is not out yet — logged as "held-not-released",
 *    and NOT burned; it redeems normally once released to "unused".
 *    Note: statuses are read from column E only, and the paid
 *    receiver's extra columns I–L are ignored here, so the two
 *    receivers can be deployed and updated independently.
 *  - Codes bound to a recipient email (recipient_email filled in the
 *    Codes tab) only redeem for that email; unbound codes (email
 *    blank) redeem for whoever presents them, and the log records
 *    the name/email they gave.
 *
 * Code generation: run generateCodes() from the script editor (edit
 * the RECIPIENTS list first), or generate codes elsewhere and paste
 * rows into the Codes tab. Format: MUSEIT-XXXXXX-XXXXXX, alphabet
 * without look-alikes (no 0/O/1/I/L).
 *
 * Deploy (Karel, at launch wiring — same as the submissions receiver):
 * script.google.com → new project with this code → Deploy → Web app,
 * execute as Me, access "Anyone". Paste the /exec URL into redeem.js
 * as REDEEM_ENDPOINT. Set DOWNLOAD_FILE_ID below to the locked
 * direct-edition file in Drive (kept private — this script, running
 * as Karel, is the only reader).
 *
 * Dec 29, 2026 QA 16-21: bound-email + prior-redemption entitlement
 * unlocks PDF legs after exhaustion / past the 2h window (no permanent
 * rest-without-redemption), failed links emails resend on return,
 * doGet/doPost serialize on the script lock with a flush before
 * release, failure-alert markers are claimed before sending, codes
 * normalize through dashes/quotes/embedded text, Gmail addresses
 * compare canonically, notify mail masks codes, log/alert fields are
 * sanitized with a source allowlist, manual code generation is
 * CSPRNG-backed with collision checks, PDF/invalid page UI language
 * comes from the code row (stable links carry &lang), and signed PDF
 * URLs request attachment disposition and state their 1h expiry.
 *
 * Known limits: Apps Script payload/response sizes cap the file this
 * can hand back (keep the direct edition modest — EPUB preferred);
 * if the final file is too large, switch the success return to a
 * short-lived Drive sharing link instead and note the change here.
 */

var SPREADSHEET_ID = '1qFMu9sdIB7DYflm7gAnykcKodg6K72a87hlMeZkiqMc';
var CODES_SHEET = 'Codes';
var LOG_SHEET = 'Redemptions';
var NOTIFY_EMAIL = 'kbaloun@gmail.com';
// Locked sale file (optimized derivative), bound Dec 21, 2026 (v4).
var DOWNLOAD_FILE_ID = '1qzbPocEOfA6meArpmTtQGxulBK4pvDmr';
var EDITION = 'en-locked-1.0-2026-12-22';
// Every redemption includes the English edition and the Muse edition
// (Karel, Dec 22, 2026), plus the code's own language edition when it
// is not English. Blank entries fall back to the English file until
// that edition's file is bound.
var EDITION_FILE_IDS = {
  en: '1qzbPocEOfA6meArpmTtQGxulBK4pvDmr',
  ja: '1SH1_uEkBtFu8sW86Dvryc1daFwt173ov', es: '1cwkx6XUeYIdkrA4TDCfEEu_zG4yaGGE-', pt: '1XZtM33yKPtBQ3_OrUYEjJPr45JnPLsOs', cs: '1ssmPgY-p8PbpORF1AhgM9E8pwfay_EfN', fr: '1W8zGw3Ah1Q-o-t3uTlZv6I9LZGgAPlLw', de: '1YscLv7ajlv6rNOqPTVP3lF3w3hvzoRxM', ko: '1cQPdFHnbA24JiDsWi6kzWourx4meJS45', hi: '1FW3vebCmWrjzPhBZqbDZ78U-eIPFmSyw',
  muse: '1-sTzVoIkaEhtpGy_eepMV2B7o_05VDgf' // Muse edition text, Dec 22, 2026
};

// Karel, Dec 22, 2026: a code works up to three times, so a buyer
// can download on multiple devices. Every redemption is logged.
var MAX_REDEMPTIONS = 3;
var DOWNLOAD_EXEC = 'https://script.google.com/macros/s/AKfycbwhM4uR3Sp6j4a6fRQiRCjy2ohl0Q8muXvijaQf_0pT5AGPJKHulb0lMSJSt4JCFMFj/exec';
var DOWNLOAD_PAGE = 'https://bookofmuse.com/download/';
function escHtml_(x){return String(x||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
// Strip CR/LF, C0/C1 controls and bidi/format controls from anything
// that lands in the log sheet or an alert/notify email (QA 16-21):
// a crafted name/source must not forge log lines or spoof alert text.
function sanitizeField_(x,max){var v=String(x==null?'':x).replace(/[\u0000-\u001F\u007F-\u009F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g,' ').replace(/\s+/g,' ').trim();return max?v.slice(0,max):v;}
// Formula-injection guard for every string written to a sheet
// (appendRow/setValue): Sheets/Excel (and CSV exports opened in
// them) parse a cell starting with =, +, - or @ as a formula, and
// a leading tab/CR can smuggle one past naive checks, so prefix
// such values with an apostrophe. Sheets treats that apostrophe
// as a text marker: it is not displayed and getValues() returns
// the original text, so code/email lookups are unaffected.
// Leading whitespace before a trigger is guarded too. Non-strings
// (dates, numbers) pass through unchanged.
function sheetCell_(v){return (typeof v==='string'&&(/^[=+\-@\t\r]/.test(v)||/^\s+[=+\-@]/.test(v)))?"'"+v:v;}
// Gmail canonical form: dots and +tags in the local part and the
// googlemail.com domain all deliver to the same mailbox, so bound-
// email checks compare canonically. Other domains compare exactly
// (lowercased) — dots/+tags are significant there.
function canonicalEmail_(e){var v=sanitizeField_(e,200).replace(/\s+/g,'').toLowerCase();var at=v.lastIndexOf('@');if(at<1)return v;var local=v.slice(0,at),domain=v.slice(at+1).replace(/\.+$/,'');if(domain==='gmail.com'||domain==='googlemail.com'){local=local.split('+')[0].replace(/\./g,'');domain='gmail.com';}return local+'@'+domain;}
function emailsMatch_(a,b){return !!a&&!!b&&canonicalEmail_(a)===canonicalEmail_(b);}
// Log source allowlist: anything unrecognized is recorded as 'other'
// so a crafted submitted_from cannot inject text into the log/alerts.
var ALLOWED_SOURCES_={'direct':1,'bookofmuse.com':1,'justmuse.it':1,'bookofmuse.com/redeem':1,'justmuse.it/redeem':1,'bookofmuse.com/thanks':1,'justmuse.it/thanks':1,'bookofmuse.com/download':1,'justmuse.it/download':1,'email-download-page':1,'private-link':1};
function allowedSource_(src){var v=sanitizeField_(src,100).toLowerCase().replace(/\/+$/,'');return ALLOWED_SOURCES_[v]?v:'other';}
// Stable link carries the UI language separately from the PDF edition
// (a Japanese buyer downloading the English PDF keeps Japanese UI).
function stablePdfUrl_(code,email,edition,lang){return DOWNLOAD_PAGE+'?code='+encodeURIComponent(code)+'&email='+encodeURIComponent(email)+'&edition='+encodeURIComponent(edition)+'&lang='+encodeURIComponent(lang||edition);}
function museLink_(code){return DOWNLOAD_EXEC+'?code='+encodeURIComponent(code);}

// GCS fast host (Dec 23, 2026): signed V4 URLs primary, Drive fallback.
// Script Properties: GCS_SA_EMAIL, GCS_SA_PRIVATE_KEY (PEM, \n-escaped ok).
var GCS_BUCKET = 'muse-it-downloads';
var GCS_OBJECTS = {"en": "en/a4debb8891e5c781e0c9375817734d09/muse-it-en.pdf", "ja": "ja/6f76808dcd20e4a11f418189d2f46d3e/muse-it-ja.pdf", "ko": "ko/d3e23f020ed0322424e5ad62dc47f755/muse-it-ko.pdf", "es": "es/2ff89c84612a30a5579b09178de87fd7/muse-it-es.pdf", "pt": "pt/e662be06a19d81b25244708df4e91846/muse-it-pt.pdf", "cs": "cs/a4bac00b3fcb57f57ae4a17535114ac0/muse-it-cs.pdf", "de": "de/4cdab3bc0e188f9f9205ee221bfdf9d6/muse-it-de.pdf", "fr": "fr/b579f060d8d470461456659b863f3e43/muse-it-fr.pdf", "hi": "hi/a7cfa3db592b78a1c2e281157244b5cb/muse-it-hi.pdf", "muse": "muse/ebb9547896adba65952158a1ccf2ad7b/muse-it-muse-edition.md"};
function gcsSignedUrl_(edition) {
  try {
    var obj = GCS_OBJECTS[edition]; if (!obj) return '';
    var props = PropertiesService.getScriptProperties();
    var email = props.getProperty('GCS_SA_EMAIL');
    var key = props.getProperty('GCS_SA_PRIVATE_KEY');
    if (!email || !key) return '';
    key = key.replace(/\\n/g, '\n');
    var now = new Date();
    var pad = function(n){return (n<10?'0':'')+n;};
    var stamp = now.getUTCFullYear()+pad(now.getUTCMonth()+1)+pad(now.getUTCDate())+'T'+pad(now.getUTCHours())+pad(now.getUTCMinutes())+pad(now.getUTCSeconds())+'Z';
    var scope = stamp.slice(0,8)+'/auto/storage/goog4_request';
    var cred = email+'/'+scope;
    var path = '/'+GCS_BUCKET+'/'+obj.split('/').map(encodeURIComponent).join('/');
    var qs = 'X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Credential='+encodeURIComponent(cred)
      +'&X-Goog-Date='+stamp+'&X-Goog-Expires=3600&X-Goog-SignedHeaders=host';
    // Signed response-content-disposition (supported by GCS V4
    // signing as a canonical query parameter; sorts after X-Goog-*
    // byte-wise): PDFs save to Downloads instead of opening inline.
    var fileName = obj.split('/').pop();
    if (/\.pdf$/i.test(fileName)) {
      qs += '&response-content-disposition=' +
        encodeURIComponent('attachment; filename="' + fileName + '"');
    }
    var canonical = 'GET\n'+path+'\n'+qs+'\nhost:storage.googleapis.com\n\nhost\nUNSIGNED-PAYLOAD';
    var hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, canonical)
      .map(function(b){return ('0'+(b&0xff).toString(16)).slice(-2);}).join('');
    var toSign = 'GOOG4-RSA-SHA256\n'+stamp+'\n'+scope+'\n'+hash;
    var sig = Utilities.computeRsaSha256Signature(toSign, key)
      .map(function(b){return ('0'+(b&0xff).toString(16)).slice(-2);}).join('');
    return 'https://storage.googleapis.com'+path+'?'+qs+'&X-Goog-Signature='+sig;
  } catch (err) { return ''; }
}


// Top block localized all 9 languages (Dec 29, 2026): buyer/gift/
// redemption email + download page. Lang = edition/lang param.
var TOP_I18N_={"en": {"title": "Your download — Muse It!", "h1": "Your Muse It! download", "startStrong": "Start with Muse (easiest).", "startRest": "Copy your private link, paste it into Muse, and say: “Hi Muse, where should I start!”", "privateLink": "Your private Muse link", "orPdf": "Or download the PDF", "pdfNote": "saves to your Downloads folder; the link stays good and makes a fresh download each tap", "pageNote": "saves to your Downloads folder. This page link stays good; each tap makes a fresh download. Viewing this page uses nothing.", "downloadBook": "Download the book ({ed} PDF)", "englishToo": "Download the English PDF too", "trouble": "Trouble?", "openWithCode": "Open the download page with your code", "replySort": "or reply to your email and we will sort it out.", "yourCode": "Your code:", "openDownload": "Open the download page", "codeFilled": "code already filled in", "linksSubject": "Your Muse It! download links", "sign": "Happy reading,\nKarel", "pdfH1": "Your Muse It! PDF", "tapFresh": "Tap below — this link was made fresh just now. It saves to your Downloads folder.", "instead": "Starting with Muse instead? Paste your private Muse link from your email into Muse and say: “Hi Muse, where should I start!”", "invalid": "That download link is not valid for this code. Please use the link in your email, or reply to it and we will sort it out.", "staysGood": "this link stays good; it makes a fresh download each time you tap it.", "edNames": {"en": "English", "ja": "Japanese", "ko": "Korean", "es": "Spanish", "pt": "Portuguese", "cs": "Czech", "de": "German", "fr": "French", "hi": "Hindi"}}, "ja": {"title": "ダウンロード — Muse It!", "h1": "Muse It! のダウンロード", "startStrong": "まずはMuseから始めるのが一番簡単です。", "startRest": "下の専用リンクをコピーして、Museに貼り付けて、こう言ってください。「やあMuse、どこから始めればいい？」", "privateLink": "あなたの専用Museリンク", "orPdf": "またはPDFをダウンロード", "pdfNote": "ダウンロードフォルダに保存されます。このリンクはずっと使えて、タップするたびに新しいダウンロードが作られます", "pageNote": "ダウンロードフォルダに保存されます。このページのリンクはずっと使えます。タップするたびに新しいダウンロードが作られます。このページを見るだけでは何も消費されません。", "downloadBook": "本をダウンロード（{ed}版PDF）", "englishToo": "英語版PDFもダウンロード", "trouble": "うまくいかないときは、", "openWithCode": "コード入りのダウンロードページを開く", "replySort": "か、メールに返信してください。こちらで対応します。", "yourCode": "あなたのコード：", "openDownload": "ダウンロードページを開く", "codeFilled": "コードは入力済みです", "linksSubject": "Muse It! ダウンロードリンクはこちら", "sign": "楽しい読書を。\nKarel", "pdfH1": "Muse It! のPDF", "tapFresh": "下をタップしてください。このリンクは今作られたばかりです。ダウンロードフォルダに保存されます。", "instead": "Museから始めますか？メールにある専用MuseリンクをMuseに貼り付けて、こう言ってください。「やあMuse、どこから始めればいい？」", "invalid": "このダウンロードリンクは、このコードには使えません。メールにあるリンクを使うか、メールに返信してください。こちらで対応します。", "staysGood": "このリンクはずっと使えます。タップするたびに新しいダウンロードが作られます。", "edNames": {"en": "英語", "ja": "日本語", "ko": "韓国語", "es": "スペイン語", "pt": "ポルトガル語", "cs": "チェコ語", "de": "ドイツ語", "fr": "フランス語", "hi": "ヒンディー語"}}, "ko": {"title": "다운로드 — Muse It!", "h1": "Muse It! 다운로드", "startStrong": "Muse로 시작하는 게 가장 쉬워요.", "startRest": "아래 전용 링크를 복사해 Muse에 붙여넣고 이렇게 말하세요. \"안녕 Muse, 어디서부터 시작하면 좋을까?\"", "privateLink": "여러분의 전용 Muse 링크", "orPdf": "또는 PDF 다운로드", "pdfNote": "다운로드 폴더에 저장돼요. 링크는 계속 유효하고, 누를 때마다 새 다운로드가 만들어져요", "pageNote": "다운로드 폴더에 저장돼요. 이 페이지 링크는 계속 유효하고, 누를 때마다 새 다운로드가 만들어져요. 이 페이지를 보는 것만으로는 아무것도 소모되지 않아요.", "downloadBook": "책 다운로드({ed} PDF)", "englishToo": "영어 PDF도 다운로드", "trouble": "문제가 있나요?", "openWithCode": "코드가 입력된 다운로드 페이지 열기", "replySort": "또는 이메일에 답장해 주세요. 해결해 드릴게요.", "yourCode": "여러분의 코드:", "openDownload": "다운로드 페이지 열기", "codeFilled": "코드는 이미 입력되어 있어요", "linksSubject": "Muse It! 다운로드 링크예요", "sign": "즐거운 독서 되세요.\nKarel", "pdfH1": "Muse It! PDF", "tapFresh": "아래를 누르세요. 이 링크는 방금 새로 만들어졌어요. 다운로드 폴더에 저장돼요.", "instead": "Muse로 시작하시겠어요? 이메일에 있는 전용 Muse 링크를 Muse에 붙여넣고 이렇게 말하세요. \"안녕 Muse, 어디서부터 시작하면 좋을까?\"", "invalid": "이 다운로드 링크는 이 코드에 유효하지 않아요. 이메일에 있는 링크를 사용하거나, 이메일에 답장해 주세요. 해결해 드릴게요.", "staysGood": "이 링크는 계속 유효해요. 누를 때마다 새 다운로드가 만들어져요.", "edNames": {"en": "영어", "ja": "일본어", "ko": "한국어", "es": "스페인어", "pt": "포르투갈어", "cs": "체코어", "de": "독일어", "fr": "프랑스어", "hi": "힌디어"}}, "es": {"title": "Tu descarga — Muse It!", "h1": "Tu descarga de Muse It!", "startStrong": "Empieza con Muse (lo más fácil).", "startRest": "Copia tu enlace privado, pégalo en Muse y di: «Hola Muse, ¿por dónde empiezo?»", "privateLink": "Tu enlace privado de Muse", "orPdf": "O descarga el PDF", "pdfNote": "se guarda en tu carpeta de Descargas; el enlace sigue válido y crea una descarga nueva con cada toque", "pageNote": "se guarda en tu carpeta de Descargas. El enlace de esta página sigue válido; cada toque crea una descarga nueva. Ver esta página no consume nada.", "downloadBook": "Descargar el libro (PDF en {ed})", "englishToo": "Descargar también el PDF en inglés", "trouble": "¿Problemas?", "openWithCode": "Abre la página de descarga con tu código", "replySort": "o responde a tu correo y lo resolvemos.", "yourCode": "Tu código:", "openDownload": "Abrir la página de descarga", "codeFilled": "el código ya está completado", "linksSubject": "Tus enlaces de descarga de Muse It!", "sign": "Feliz lectura,\nKarel", "pdfH1": "Tu PDF de Muse It!", "tapFresh": "Toca abajo: este enlace se acaba de crear. Se guarda en tu carpeta de Descargas.", "instead": "¿Empiezas con Muse? Pega tu enlace privado de Muse, el de tu correo, en Muse y di: «Hola Muse, ¿por dónde empiezo?»", "invalid": "Ese enlace de descarga no es válido para este código. Usa el enlace de tu correo o responde a ese correo y lo resolvemos.", "staysGood": "este enlace sigue válido; crea una descarga nueva cada vez que lo tocas.", "edNames": {"en": "inglés", "ja": "japonés", "ko": "coreano", "es": "español", "pt": "portugués", "cs": "checo", "de": "alemán", "fr": "francés", "hi": "hindi"}}, "pt": {"title": "Seu download — Muse It!", "h1": "Seu download do Muse It!", "startStrong": "Comece com o Muse (o mais fácil).", "startRest": "Copie seu link privado, cole no Muse e diga: \"Oi Muse, por onde eu começo?\"", "privateLink": "Seu link privado do Muse", "orPdf": "Ou baixe o PDF", "pdfNote": "salva na sua pasta de Downloads; o link continua válido e cria um download novo a cada toque", "pageNote": "salva na sua pasta de Downloads. O link desta página continua válido; cada toque cria um download novo. Ver esta página não consome nada.", "downloadBook": "Baixar o livro (PDF em {ed})", "englishToo": "Baixar também o PDF em inglês", "trouble": "Problemas?", "openWithCode": "Abra a página de download com seu código", "replySort": "ou responda ao seu e-mail e resolvemos.", "yourCode": "Seu código:", "openDownload": "Abrir a página de download", "codeFilled": "o código já está preenchido", "linksSubject": "Seus links de download do Muse It!", "sign": "Boa leitura,\nKarel", "pdfH1": "Seu PDF do Muse It!", "tapFresh": "Toque abaixo — este link acabou de ser criado. Ele salva na sua pasta de Downloads.", "instead": "Vai começar com o Muse? Cole seu link privado do Muse, o do seu e-mail, no Muse e diga: \"Oi Muse, por onde eu começo?\"", "invalid": "Esse link de download não é válido para este código. Use o link do seu e-mail ou responda a ele e resolvemos.", "staysGood": "este link continua válido; ele cria um download novo cada vez que você toca.", "edNames": {"en": "inglês", "ja": "japonês", "ko": "coreano", "es": "espanhol", "pt": "português", "cs": "tcheco", "de": "alemão", "fr": "francês", "hi": "hindi"}}, "cs": {"title": "Tvé stažení — Muse It!", "h1": "Tvé stažení Muse It!", "startStrong": "Začni s Muse (nejjednodušší).", "startRest": "Zkopíruj svůj soukromý odkaz, vlož ho do Muse a řekni: „Ahoj Muse, kde mám začít?“", "privateLink": "Tvůj soukromý odkaz pro Muse", "orPdf": "Nebo si stáhni PDF", "pdfNote": "uloží se do složky Stažené soubory; odkaz zůstává platný a každé klepnutí vytvoří nové stažení", "pageNote": "uloží se do složky Stažené soubory. Odkaz na tuto stránku zůstává platný; každé klepnutí vytvoří nové stažení. Pouhé zobrazení této stránky nic nespotřebuje.", "downloadBook": "Stáhnout knihu (PDF {ed})", "englishToo": "Stáhnout i anglické PDF", "trouble": "Potíže?", "openWithCode": "Otevři stahovací stránku se svým kódem", "replySort": "nebo odpověz na svůj e-mail a vyřešíme to.", "yourCode": "Tvůj kód:", "openDownload": "Otevřít stahovací stránku", "codeFilled": "kód je už vyplněný", "linksSubject": "Tvé odkazy ke stažení Muse It!", "sign": "Příjemné čtení,\nKarel", "pdfH1": "Tvé PDF Muse It!", "tapFresh": "Klepni níže — tento odkaz byl právě vytvořen. Uloží se do složky Stažené soubory.", "instead": "Začínáš raději s Muse? Vlož svůj soukromý odkaz pro Muse ze svého e-mailu do Muse a řekni: „Ahoj Muse, kde mám začít?“", "invalid": "Tento odkaz ke stažení pro tento kód neplatí. Použij odkaz ze svého e-mailu, nebo na něj odpověz a vyřešíme to.", "staysGood": "tento odkaz zůstává platný; každé klepnutí vytvoří nové stažení.", "edNames": {"en": "angličtina", "ja": "japonština", "ko": "korejština", "es": "španělština", "pt": "portugalština", "cs": "čeština", "de": "němčina", "fr": "francouzština", "hi": "hindština"}}, "de": {"title": "Dein Download — Muse It!", "h1": "Dein Muse It! Download", "startStrong": "Starte mit Muse (am einfachsten).", "startRest": "Kopiere deinen privaten Link, füge ihn in Muse ein und sag: „Hi Muse, wo soll ich anfangen?“", "privateLink": "Dein privater Muse-Link", "orPdf": "Oder lade das PDF herunter", "pdfNote": "wird in deinem Downloads-Ordner gespeichert; der Link bleibt gültig und erstellt bei jedem Tippen einen frischen Download", "pageNote": "wird in deinem Downloads-Ordner gespeichert. Der Link zu dieser Seite bleibt gültig; jedes Tippen erstellt einen frischen Download. Das Ansehen dieser Seite verbraucht nichts.", "downloadBook": "Buch herunterladen ({ed} PDF)", "englishToo": "Auch das englische PDF herunterladen", "trouble": "Probleme?", "openWithCode": "Öffne die Download-Seite mit deinem Code", "replySort": "oder antworte auf deine E-Mail, und wir klären es.", "yourCode": "Dein Code:", "openDownload": "Download-Seite öffnen", "codeFilled": "Code ist schon eingetragen", "linksSubject": "Deine Muse It! Download-Links", "sign": "Viel Freude beim Lesen,\nKarel", "pdfH1": "Dein Muse It! PDF", "tapFresh": "Tippe unten — dieser Link wurde gerade frisch erstellt. Er wird in deinem Downloads-Ordner gespeichert.", "instead": "Startest du lieber mit Muse? Füge deinen privaten Muse-Link aus deiner E-Mail in Muse ein und sag: „Hi Muse, wo soll ich anfangen?“", "invalid": "Dieser Download-Link ist für diesen Code nicht gültig. Bitte nutze den Link in deiner E-Mail oder antworte darauf, und wir klären es.", "staysGood": "dieser Link bleibt gültig; er erstellt bei jedem Tippen einen frischen Download.", "edNames": {"en": "Englisch", "ja": "Japanisch", "ko": "Koreanisch", "es": "Spanisch", "pt": "Portugiesisch", "cs": "Tschechisch", "de": "Deutsch", "fr": "Französisch", "hi": "Hindi"}}, "fr": {"title": "Votre téléchargement — Muse It!", "h1": "Votre téléchargement Muse It!", "startStrong": "Commencez avec Muse (le plus simple).", "startRest": "Copiez votre lien privé, collez-le dans Muse et dites : « Salut Muse, par où je commence ? »", "privateLink": "Votre lien Muse privé", "orPdf": "Ou téléchargez le PDF", "pdfNote": "enregistré dans votre dossier Téléchargements ; le lien reste valable et crée un nouveau téléchargement à chaque toucher", "pageNote": "enregistré dans votre dossier Téléchargements. Le lien de cette page reste valable ; chaque toucher crée un nouveau téléchargement. Voir cette page ne consomme rien.", "downloadBook": "Télécharger le livre (PDF en {ed})", "englishToo": "Télécharger aussi le PDF en anglais", "trouble": "Un souci ?", "openWithCode": "Ouvrez la page de téléchargement avec votre code", "replySort": "ou répondez à votre e-mail et nous réglerons cela.", "yourCode": "Votre code :", "openDownload": "Ouvrir la page de téléchargement", "codeFilled": "le code est déjà rempli", "linksSubject": "Vos liens de téléchargement Muse It!", "sign": "Bonne lecture,\nKarel", "pdfH1": "Votre PDF Muse It!", "tapFresh": "Touchez ci-dessous — ce lien vient d’être créé. Il s’enregistre dans votre dossier Téléchargements.", "instead": "Vous commencez avec Muse ? Collez votre lien Muse privé, celui de votre e-mail, dans Muse et dites : « Salut Muse, par où je commence ? »", "invalid": "Ce lien de téléchargement n’est pas valable pour ce code. Utilisez le lien de votre e-mail, ou répondez-y et nous réglerons cela.", "staysGood": "ce lien reste valable ; il crée un nouveau téléchargement à chaque toucher.", "edNames": {"en": "anglais", "ja": "japonais", "ko": "coréen", "es": "espagnol", "pt": "portugais", "cs": "tchèque", "de": "allemand", "fr": "français", "hi": "hindi"}}, "hi": {"title": "आपका डाउनलोड — Muse It!", "h1": "आपका Muse It! डाउनलोड", "startStrong": "Muse से शुरू करें (सबसे आसान)।", "startRest": "अपना निजी लिंक कॉपी करें, Muse में लगाएँ, और कहिए: \"हाय Muse, मैं कहाँ से शुरू करूँ?\"", "privateLink": "आपका निजी Muse लिंक", "orPdf": "या PDF डाउनलोड करें", "pdfNote": "आपके Downloads फ़ोल्डर में सहेजा जाता है; लिंक बना रहता है और हर टैप पर नया डाउनलोड बनाता है", "pageNote": "आपके Downloads फ़ोल्डर में सहेजा जाता है। इस पेज का लिंक बना रहता है; हर टैप नया डाउनलोड बनाता है। इस पेज को देखने से कुछ खर्च नहीं होता।", "downloadBook": "किताब डाउनलोड करें ({ed} PDF)", "englishToo": "अंग्रेज़ी PDF भी डाउनलोड करें", "trouble": "परेशानी?", "openWithCode": "अपने कोड के साथ डाउनलोड पेज खोलें", "replySort": "या अपने ईमेल का जवाब दें, हम ठीक कर देंगे।", "yourCode": "आपका कोड:", "openDownload": "डाउनलोड पेज खोलें", "codeFilled": "कोड पहले से भरा हुआ है", "linksSubject": "आपके Muse It! डाउनलोड लिंक", "sign": "अच्छा पढ़िए,\nKarel", "pdfH1": "आपका Muse It! PDF", "tapFresh": "नीचे टैप करें — यह लिंक अभी-अभी बनाया गया है। यह आपके Downloads फ़ोल्डर में सहेजा जाता है।", "instead": "Muse से शुरू कर रहे हैं? अपने ईमेल का निजी Muse लिंक Muse में लगाएँ और कहिए: \"हाय Muse, मैं कहाँ से शुरू करूँ?\"", "invalid": "यह डाउनलोड लिंक इस कोड के लिए मान्य नहीं है। कृपया अपने ईमेल का लिंक इस्तेमाल करें, या उसका जवाब दें, हम ठीक कर देंगे।", "staysGood": "यह लिंक बना रहता है; हर टैप पर नया डाउनलोड बनाता है।", "edNames": {"en": "अंग्रेज़ी", "ja": "जापानी", "ko": "कोरियाई", "es": "स्पेनिश", "pt": "पुर्तगाली", "cs": "चेक", "de": "जर्मन", "fr": "फ़्रेंच", "hi": "हिंदी"}}};
function topText_(lang){var l=String(lang||'en').split('-')[0].toLowerCase();return TOP_I18N_[l]||TOP_I18N_.en;}
function topPdfLabel_(lang,ed){var t=topText_(lang);return t.downloadBook.replace('{ed}',(t.edNames&&t.edNames[ed])||String(ed).toUpperCase());}
// Signed download buttons expire in 1 hour; say so, and say the cure
// (tap the email link again for a fresh one). Shown only when the
// button really is a signed URL, not the Drive fallback.
var EXPIRY_I18N_={"en":"This download button expires in 1 hour. If it stops working, tap the link in your email again to make a fresh one.","ja":"このダウンロードボタンは1時間で期限切れになります。使えなくなったら、メールにあるリンクをもう一度タップして新しいものを作ってください。","ko":"이 다운로드 버튼은 1시간 뒤 만료돼요. 작동하지 않으면 이메일의 링크를 다시 눌러 새로 만드세요.","es":"Este botón de descarga caduca en 1 hora. Si deja de funcionar, toca de nuevo el enlace de tu correo para crear uno nuevo.","pt":"Este botão de download expira em 1 hora. Se parar de funcionar, toque de novo no link do seu e-mail para criar um novo.","cs":"Toto stahovací tlačítko vyprší za 1 hodinu. Když přestane fungovat, klepni znovu na odkaz ve svém e-mailu a vytvoří se nové.","de":"Dieser Download-Button läuft in 1 Stunde ab. Wenn er nicht mehr funktioniert, tippe den Link in deiner E-Mail erneut an, um einen frischen zu erstellen.","fr":"Ce bouton de téléchargement expire dans 1 heure. S’il ne fonctionne plus, touchez de nouveau le lien de votre e-mail pour en créer un nouveau.","hi":"यह डाउनलोड बटन 1 घंटे में समाप्त हो जाता है। अगर यह काम करना बंद कर दे, तो अपने ईमेल के लिंक को फिर से टैप करके नया बनाएँ।"};
function expiryText_(lang){var l=String(lang||'en').split('-')[0].toLowerCase();return EXPIRY_I18N_[l]||EXPIRY_I18N_.en;}
var BUSY_I18N_={"en":"Busy — please tap again in a moment. Nothing has been used.","ja":"混み合っています。少し待ってからもう一度タップしてください。何も消費されていません。","ko":"지금은 바빠요. 잠시 뒤 다시 눌러 주세요. 아무것도 소모되지 않았어요.","es":"Ocupado: toca de nuevo en un momento. No se ha usado nada.","pt":"Ocupado — toque de novo daqui a pouco. Nada foi usado.","cs":"Obsazeno — klepni prosím za chvíli znovu. Nic se nespotřebovalo.","de":"Gerade belegt — tippe bitte gleich noch einmal. Es wurde nichts verbraucht.","fr":"Occupé — touchez de nouveau dans un instant. Rien n’a été utilisé.","hi":"व्यस्त है — कृपया थोड़ी देर में फिर टैप करें। कुछ भी खर्च नहीं हुआ है।"};
function busyText_(lang){var l=String(lang||'en').split('-')[0].toLowerCase();return BUSY_I18N_[l]||BUSY_I18N_.en;}

function doGet(e){
 // Serialize with doPost on the script lock (QA 16-21): doGet writes
 // log rows and can fire failure alerts, so its dedupe check + marker
 // claim must not race a redemption. Flush before releasing so the
 // next holder reads committed rows.
 var lock=LockService.getScriptLock();
 if(!lock.tryLock(30000)){
   var lp=(e&&e.parameter)||{};
   return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><p>'+escHtml_(busyText_(lp.lang||lp.pdf||'en'))+'</p>');
 }
 try { return doGetInner_(e); }
 finally { try { SpreadsheetApp.flush(); } catch (flushErr) {} lock.releaseLock(); }
}
function doGetInner_(e){
 var p=(e&&e.parameter)||{}; var code=normalizeCode_(p.code||'');
 if(!code) return ContentService.createTextOutput('Muse It! private Muse link: add ?code=YOUR-CODE').setMimeType(ContentService.MimeType.TEXT);
 var ss=SpreadsheetApp.openById(SPREADSHEET_ID); var rows=ss.getSheetByName(CODES_SHEET).getDataRange().getValues();
 for(var i=1;i<rows.length;i++){ if(normalizeCode_(rows[i][0])!==code) continue;
  var status=sanitizeField_(rows[i][4],50).toLowerCase();
  if(status!=='unused'&&status!=='redeemed'){
    var badResult=status==='revoked'?'revoked':(status==='held'?'held-not-released':'bad-status:'+status);
    log_(ss.getSheetByName(LOG_SHEET),code,'',String(p.email||''),badResult,p.pdf?'email-download-page':'private-link');
    var badLang=String(rows[i][6]||EDITION).split('-')[0].toLowerCase();
    return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><p>'+escHtml_(topText_(badLang).invalid)+'</p>');
  }
  // Stable PDF link (Dec 28, 2026): email links to /download/ forever;
  // this mints a FRESH signed URL on tap. No code burn, no count,
  // status/redeemed_at untouched. Bound email must match.
  if(p.pdf){
   var want=sanitizeField_(p.pdf,20).toLowerCase(); var email=sanitizeField_(p.email,200).replace(/\s+/g,'');
   var bound=String(rows[i][2]||'').trim();
   var rowLang=String(rows[i][6]||EDITION).split('-')[0].toLowerCase();
   var entitled=(want==='en'||want===rowLang)&&EDITION_FILE_IDS.hasOwnProperty(want);
   if(!entitled||(bound&&!emailsMatch_(bound,email))){
     log_(ss.getSheetByName(LOG_SHEET),code,'',email,'pdf-link-invalid','email-download-page');
     // UI language from the code row, never the requested edition:
     // an English-PDF tap by a Japanese buyer stays Japanese.
     return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><p>'+escHtml_(topText_(rowLang).invalid)+'</p>'); }
   var signedFresh=gcsSignedUrl_(want);
   var fresh=signedFresh||('https://drive.google.com/uc?export=download&id='+EDITION_FILE_IDS[want]);
   log_(ss.getSheetByName(LOG_SHEET),code,'',email,'pdf-link-served:'+want,'email-download-page',want);
     var tp=topText_(rowLang);return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><main style="font-family:Georgia,serif;max-width:34rem;margin:3rem auto;padding:0 1rem;line-height:1.5"><h1>'+escHtml_(tp.pdfH1)+'</h1><p>'+escHtml_(tp.tapFresh)+'</p><p><a style="display:block;text-align:center;font-weight:700;font-size:1.15rem;padding:1rem;border:2px solid #333;border-radius:12px;color:#111;text-decoration:none" href="'+escHtml_(fresh)+'">'+escHtml_(topPdfLabel_(rowLang,want))+'</a></p>'+(signedFresh?'<p>'+escHtml_(expiryText_(rowLang))+'</p>':'')+'<p>'+escHtml_(tp.instead)+'</p></main>');
  }
  var txt=DriveApp.getFileById(EDITION_FILE_IDS.muse).getBlob().getDataAsString();
  log_(ss.getSheetByName(LOG_SHEET),code,'','','muse-link-served','private-link','muse');
  return ContentService.createTextOutput(txt).setMimeType(ContentService.MimeType.TEXT);
 }
 if(p.pdf) return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><p>'+escHtml_(topText_(p.lang||'en').invalid)+'</p>');
 return ContentService.createTextOutput('Code not recognized.').setMimeType(ContentService.MimeType.TEXT);
}
function doPost(e) {
  // Idempotent redemption (Dec 28, 2026): serialize redemption legs so
  // double-click / refresh / return cannot race-count a code.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return json_({ ok: false, error: 'busy — please try again in a moment, your code has not been used' });
  try { return doPostInner_(e); }
  finally { try { SpreadsheetApp.flush(); } catch (flushErr) {} lock.releaseLock(); }
}
function doPostInner_(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    if (data.website) return json_({ ok: true }); // honeypot: accept-and-drop

    // Download-click beacon (Karel approved Dec 24, 2026): thanks/
    // redeem buttons sendBeacon fire-and-forget before navigating.
    // Logs tap/intent only, never gates or counts a redemption.
    if (data.action === 'download-click') {
      var clickEdition = String(data.edition || '').trim().toLowerCase();
      var clickPath = String(data.path || '').trim().toLowerCase();
      if (['muse','en','ja','es','pt','cs','fr','de','ko','hi'].indexOf(clickEdition) === -1 ||
          ['thanks','redeem'].indexOf(clickPath) === -1) {
        return json_({ ok: false, error: 'bad click beacon' });
      }
      var clickLog = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(LOG_SHEET);
      if (clickLog) clickLog.appendRow([new Date(),
        sheetCell_(normalizeCode_(data.code)),
        sheetCell_(sanitizeField_(data.name, 200)),
        sheetCell_(sanitizeField_(data.email, 200).replace(/\s+/g, '')),
        sheetCell_(clickEdition),
        sheetCell_('download-click:' + clickEdition + ':' + clickPath),
        sheetCell_(allowedSource_('bookofmuse.com/' + clickPath))]);
      return json_({ ok: true, logged: 'download-click' });
    }


    var code = normalizeCode_(data.code);
    var name = sanitizeField_(data.name, 200);
    var email = sanitizeField_(data.email, 200).replace(/\s+/g, '');
    var source = allowedSource_(data.submitted_from || 'direct');
    // Split payload (Karel, Dec 22, 2026): part 'first' returns only
    // the small Muse edition (counts one redemption); part 'edition'
    // with an edition code returns ONE PDF after a recent redemption,
    // counting nothing — ja+en together were ~65 MB of base64 JSON,
    // which iOS killed; even one PDF truncated in ContentService, so
    // part 'edition' now returns a direct Drive download URL. Part
    // 'rest' (all PDFs together) stays for compatibility. No part =
    // legacy full bundle.
    var part = sanitizeField_(data.part, 20).toLowerCase();
    if (!code || !name || !email || email.indexOf('@') === -1) {
      return json_({ ok: false, error: 'code, name and a valid email are required' });
    }

    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var codes = ss.getSheetByName(CODES_SHEET);
    var log = ss.getSheetByName(LOG_SHEET);
    var rows = codes.getDataRange().getValues();

    for (var i = 1; i < rows.length; i++) {
      if (normalizeCode_(rows[i][0]) !== code) continue;
      var boundEmail = String(rows[i][2] || '').trim();
      var status = sanitizeField_(rows[i][4], 50).toLowerCase();

      if (part === 'rest' || part === 'edition') {
        if (status === 'revoked') {
          log_(log, code, name, email, 'revoked', source);
          return json_({ ok: false, error: 'this code is no longer valid' });
        }
        if (status === 'held') {
          log_(log, code, name, email, 'held-not-released', source);
          return json_({ ok: false, error: 'the book has not launched yet — this code will work here on launch day' });
        }
        if (status !== 'unused' && status !== 'redeemed') {
          log_(log, code, name, email, 'bad-status:' + status, source);
          return json_({ ok: false, error: 'this code is not active' });
        }
        if (boundEmail && !emailsMatch_(boundEmail, email)) {
          log_(log, code, name, email, 'email-mismatch', source);
          return json_({ ok: false, error: 'this code was issued to a different email address' });
        }
        // Entitlement (QA 16-21): a bound-email match (canonical
        // Gmail compare above) plus a prior redemption unlocks the
        // PDF legs forever — after the 2h window and after the code
        // is exhausted. Without this, a buyer returning later hit
        // rest-without-redemption permanently, because the reissue
        // leg logs no fresh 'redeemed' row. A never-redeemed code
        // still redeems first (that leg counts, as designed).
        var boundMatched = !!(boundEmail && emailsMatch_(boundEmail, email));
        var redeemedEntitled = hasEverRedeemed_(log, code, email, boundMatched) ||
          (boundMatched && status === 'redeemed');
        if (!redeemedEntitled && !hasRecentRedemption_(log, code, email)) {
          log_(log, code, name, email, 'rest-without-redemption', source);
          return json_({ ok: false, error: 'please redeem your code first' });
        }
        var restEdition = String(rows[i][6] || EDITION);
        var restLang = restEdition.split('-')[0].toLowerCase();
        var entitled = [];
        if (EDITION_FILE_IDS.hasOwnProperty(restLang) && restLang !== 'muse') entitled.push(restLang);
        if (entitled.indexOf('en') === -1) entitled.push('en');
        var restWanted = entitled;
        // A return on a PDF leg also resends a failed links email
        // (recorded success suppresses duplicates; failure is logged
        // and never blocks serving the PDF).
        if (linksEmailNeedsResend_(log, code)) {
          sendLinksEmail_(log, code, name, email, restLang, entitled, source);
        }
        if (part === 'edition') {
          var wantEdition = sanitizeField_(data.edition, 20).toLowerCase();
          if (entitled.indexOf(wantEdition) === -1) {
            log_(log, code, name, email, 'edition-not-entitled:' + wantEdition, source);
            return json_({ ok: false, error: 'that edition is not included with this code' });
          }
          restWanted = [wantEdition];
          // Direct Drive download URL, no base64 (Dec 22, 2026):
          // ContentService truncates large JSON — even one ja PDF
          // (17.9 MB, ~24 MB base64) read incomplete, en worse.
          // Entitlement + recent-redemption checks above gate the
          // URL; the file itself is anyone-with-link.
          var editionFileId = EDITION_FILE_IDS[wantEdition] || DOWNLOAD_FILE_ID;
          var editionFile;
          try {
            editionFile = DriveApp.getFileById(editionFileId);
          } catch (editionErr) {
            log_(log, code, name, email, 'file-fetch-failed', source);
            return json_({ ok: false, error: 'the book file could not be prepared — please try again in a moment' });
          }
          log_(log, code, name, email, 'edition-served:' + wantEdition, source);
          var signedEditionUrl = gcsSignedUrl_(wantEdition);
          var editionResp = {
            ok: true,
            part: 'edition',
            edition: wantEdition,
            pdfEditions: entitled,
            fileName: editionFile.getName(),
            downloadUrl: signedEditionUrl || ('https://drive.google.com/uc?export=download&id=' + editionFileId),
            fallbackUrl: 'https://drive.google.com/uc?export=download&id=' + editionFileId
          };
          // Signed buttons expire in 1 hour; tell the page so its
          // copy can say so (Drive fallback has no expiry).
          if (signedEditionUrl) editionResp.downloadUrlExpiresInSeconds = 3600;
          return json_(editionResp);
        }
        var restFiles = [];
        try {
          restWanted.forEach(function (ed) {
            var f = DriveApp.getFileById(EDITION_FILE_IDS[ed] || DOWNLOAD_FILE_ID);
            restFiles.push({
              edition: ed,
              fileName: f.getName(),
              mimeType: f.getMimeType(),
              base64: Utilities.base64Encode(f.getBlob().getBytes())
            });
          });
        } catch (restErr) {
          log_(log, code, name, email, 'file-fetch-failed', source);
          return json_({ ok: false, error: 'the book file could not be prepared — please try again in a moment' });
        }
        log_(log, code, name, email, part === 'edition' ? 'edition-served:' + restWanted[0] : 'rest-served', source);
        return json_({ ok: true, edition: restEdition, part: part, pdfEditions: entitled, files: restFiles });
      }

      var priorRedemptions = countRedemptions_(log, code);
      // Same code+email redeemed within 2h = refresh/return/double-click:
      // re-serve everything, count nothing, send no duplicate emails.
      var idempotentReissue = hasRecentRedemption_(log, code, email);
      var note=String(rows[i][7]||'').toLowerCase();
      var unlimited=/preview|review|press|influencer|creator/.test(note);
      if (status === 'redeemed' && priorRedemptions >= MAX_REDEMPTIONS && !unlimited) {
        if (boundEmail && emailsMatch_(boundEmail, email)) {
          log_(log, code, name, email, 'reissued-after-exhaustion', source);
          idempotentReissue = true; // bound entitlement: serve, count/email nothing again
          // fall through: bound email = entitlement, reissue links
        } else {
          log_(log, code, name, email, 'already-redeemed', source);
          return json_({ ok: false, error: 'this code has already been used three times — use the email it was issued to, or contact us' });
        }
      }
      if (status === 'revoked') {
        log_(log, code, name, email, 'revoked', source);
        return json_({ ok: false, error: 'this code is no longer valid' });
      }
      if (status === 'held') {
        // Paid pre-purchase code issued before launch (see
        // tools/paid-fulfillment-receiver.gs). Held codes are real
        // codes, but the book is not out yet: refuse gently, do NOT
        // burn the code, and log the attempt so it is visible.
        // releaseHeldCodes() in the paid-fulfillment receiver flips
        // held codes to "unused" on launch morning.
        log_(log, code, name, email, 'held-not-released', source);
        return json_({ ok: false, error: 'the book has not launched yet — this code will work here on launch day' });
      }
      if (status !== 'unused' && status !== 'redeemed') {
        log_(log, code, name, email, 'bad-status:' + status, source);
        return json_({ ok: false, error: 'this code is not active' });
      }
      if (boundEmail && !emailsMatch_(boundEmail, email)) {
        log_(log, code, name, email, 'email-mismatch', source);
        return json_({ ok: false, error: 'this code was issued to a different email address' });
      }

      // First valid redemption. Fetch every file BEFORE burning the
      // code (v3 fetch-before-burn): a failed fetch must not spend a
      // one-time code. Bundle: the code's language edition (English
      // fallback), English if different, and always the Muse edition.
      var rowEdition = String(rows[i][6] || EDITION);
      var lang = rowEdition.split('-')[0].toLowerCase();
      // Muse edition first (Karel, Dec 22, 2026): smallest file,
      // and readers figure out the handoff step before reading.
      var wanted = ['muse'];
      if (part !== 'first') {
        if (EDITION_FILE_IDS.hasOwnProperty(lang) && lang !== 'muse') wanted.push(lang);
        if (wanted.indexOf('en') === -1) wanted.push('en');
      }
      var files = [];
      try {
        wanted.forEach(function (ed) {
          var f = DriveApp.getFileById(EDITION_FILE_IDS[ed] || DOWNLOAD_FILE_ID);
          files.push({
            edition: ed,
            fileName: f.getName(),
            mimeType: f.getMimeType(),
            base64: Utilities.base64Encode(f.getBlob().getBytes())
          });
        });
      } catch (fetchErr) {
        log_(log, code, name, email, 'file-fetch-failed', source);
        return json_({ ok: false, error: 'the book file could not be prepared — your code has not been used, please try again in a moment' });
      }

      var pdfEditions = [];
      if (EDITION_FILE_IDS.hasOwnProperty(lang) && lang !== 'muse') pdfEditions.push(lang);
      if (pdfEditions.indexOf('en') === -1) pdfEditions.push('en');
      var now = new Date();
      if (!idempotentReissue) codes.getRange(i + 1, 6).setValue(now); // redeemed_at (col F)
      if (!idempotentReissue && priorRedemptions + 1 >= MAX_REDEMPTIONS) {
        codes.getRange(i + 1, 5).setValue(sheetCell_('redeemed')); // status (col E)
      }
      if (!boundEmail) {
        codes.getRange(i + 1, 2).setValue(sheetCell_(name)); // record who picked it up
        codes.getRange(i + 1, 3).setValue(sheetCell_(email));
      }
      log_(log, code, name, email, idempotentReissue ? 'reissued-idempotent' : 'redeemed', source);

      if (!idempotentReissue) try { MailApp.sendEmail(
        NOTIFY_EMAIL,
        '[Book of Muse] Download code redeemed: ' + maskCode_(code),
        'A Muse It! download code was redeemed.\n\nCode: ' + maskCode_(code) +
        ' (masked; full code in the log)' +
        '\nBy: ' + name + ' <' + email + '>\nWhen: ' + now.toISOString() +
        '\nEdition: ' + sanitizeField_(rowEdition, 50) +
        '\nFiles served now: ' + wanted.join(', ') +
        (part === 'first' ? '\nPDF link(s) follow on the same page: ' + pdfEditions.join(', ') + ' (issued as separate edition-served rows; this email fires on the first leg only)' : '') +
        '\nLog: https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit'
      ); } catch (notifyErr) { /* redemption already logged; notify must not fail delivery */ }

      // Links email: send on a fresh redemption, and RESEND on an
      // idempotent/exhausted return if the last attempt failed
      // (QA 16-21) — otherwise a buyer whose first email died could
      // never get the stable links. A recorded success suppresses
      // duplicates.
      var linksResend = idempotentReissue && linksEmailNeedsResend_(log, code);
      if (!idempotentReissue || linksResend) {
        sendLinksEmail_(log, code, name, email, lang, pdfEditions, source);
      }
      // No top-level duplicate of files[0].base64: it doubled an
      // already-large payload and truncated in transfer (smoke test
      // Dec 22, 2026). redeem.js reads the files array.
      return json_({
        ok: true,
        edition: rowEdition,
        part: part === 'first' ? 'first' : 'full',
        pdfEditions: pdfEditions, museLink:'https://script.google.com/macros/s/AKfycbwhM4uR3Sp6j4a6fRQiRCjy2ohl0Q8muXvijaQf_0pT5AGPJKHulb0lMSJSt4JCFMFj/exec?code='+encodeURIComponent(code),
        files: files
      });
    }

    log_(log, code, name, email, 'unknown-code', source);
    return json_({ ok: false, error: 'this code was not recognized' });
  } catch (err) {
    return json_({ ok: false, error: 'receiver error' });
  }
}

// Buyer links email (private Muse link + stable PDF links carrying
// &lang for UI language). Success/failure are logged so a later
// return can resend only when the last attempt failed.
function sendLinksEmail_(log, code, name, email, lang, pdfEditions, source) {
  try {
    var ml = museLink_(code);
    var tp = topText_(lang);
    var pdfLines = pdfEditions.map(function (ed) { return topPdfLabel_(lang, ed) + ': ' + stablePdfUrl_(code, email, ed, lang); }).join('\n');
    var pdfHtml = pdfEditions.map(function (ed) { return '<p><a href="' + escHtml_(stablePdfUrl_(code, email, ed, lang)) + '">' + escHtml_(topPdfLabel_(lang, ed)) + '</a> — ' + escHtml_(tp.staysGood) + '</p>'; }).join('');
    MailApp.sendEmail({to: email, subject: tp.linksSubject,
      body: tp.startStrong + ' ' + tp.startRest + '\n' + ml + '\n\n' + tp.orPdf + ' (' + tp.pdfNote + '):\n' + pdfLines + '\n\n' + tp.sign,
      htmlBody: '<div style="font-family:Georgia,serif;font-size:17px;line-height:1.55;color:#222;max-width:36rem"><p><strong>' + escHtml_(tp.startStrong) + '</strong> ' + escHtml_(tp.startRest) + '</p><p><a href="' + escHtml_(ml) + '">' + escHtml_(tp.privateLink) + '</a></p><p style="font-family:monospace;font-size:13px;word-break:break-all;background:#f6f1e7;padding:10px;border-radius:8px">' + escHtml_(ml) + '</p><p><strong>' + escHtml_(tp.orPdf) + '</strong> (' + escHtml_(tp.pdfNote) + '):</p>' + pdfHtml + '<p>' + escHtml_(tp.sign).replace(/\n/g, '<br>') + '</p></div>'});
    try { log_(log, code, name, email, 'links-email-sent', source); } catch (sentLogErr) {}
    return true;
  } catch (e) {
    try { log_(log, code, name, email, 'links-email-failed', source); } catch (e2) {}
    return false;
  }
}

function log_(logSheet, code, name, email, result, source, edition) {
  // Every field is sanitized (CR/LF + bidi/format controls stripped)
  // and the source is allowlisted before anything is written or
  // emailed, so crafted input cannot forge log lines or alert text.
  code = sanitizeField_(code, 100);
  name = sanitizeField_(name, 200);
  email = sanitizeField_(email, 200).replace(/\s+/g, '');
  result = sanitizeField_(result, 100);
  source = allowedSource_(source);
  edition = sanitizeField_(edition || EDITION, 50);
  // First-failure alert (Dec 29, 2026, Karel): a REAL code failing
  // (revoked / email-mismatch / already-redeemed / held / bad-status /
  // rest-without-redemption / edition-not-entitled / file-fetch-failed)
  // emails Karel once per code, code masked, reason + time included,
  // so a stuck buyer is rescued instead of silently lost. Unknown /
  // bogus codes never alert (probing would spam him). Dedupe marker is
  // a 'failure-alert-sent' log row for the code, CLAIMED (written and
  // flushed) BEFORE the email is sent, under the script lock — so two
  // racing failures cannot both alert. Tradeoff: if the send then
  // throws, that alert is lost (a 'failure-alert-failed' row records
  // it; the failure row itself is in the log) rather than duplicated.
  var failure = /^(revoked|email-mismatch|already-redeemed|held-not-released|bad-status:|rest-without-redemption|edition-not-entitled:|file-fetch-failed|pdf-link-invalid|links-email-failed)/.test(String(result));
  var alreadyAlerted = false;
  if (failure) {
    // Dedupe per code+reason for 7 days (Dec 29 QA): forever-dedupe
    // hid a second, different failure months later. Marker source
    // column stores the reason; pre-Dec29 markers (source=path)
    // suppress any reason while fresh, for migration safety.
    var cutoff = new Date().getTime() - 7 * 24 * 60 * 60 * 1000;
    var prior = logSheet.getDataRange().getValues();
    for (var i = 1; i < prior.length; i++) {
      if (normalizeCode_(prior[i][1]) !== code) continue;
      if (String(prior[i][5]) !== 'failure-alert-sent') continue;
      if (new Date(prior[i][0]).getTime() < cutoff) continue;
      var markerReason = String(prior[i][6] || '');
      if (markerReason === String(result) ||
          !/^(revoked|email-mismatch|already-redeemed|held-not-released|bad-status:|rest-without-redemption|edition-not-entitled:|file-fetch-failed|pdf-link-invalid|links-email-failed)/.test(markerReason)) {
        alreadyAlerted = true; break;
      }
    }
  }
  logSheet.appendRow([new Date(), sheetCell_(code), sheetCell_(name), sheetCell_(email), sheetCell_(edition), sheetCell_(result), sheetCell_(source)]);
  if (!failure || alreadyAlerted) return;
  var now = new Date();
  // Claim the marker before sending (see header comment). The marker
  // row's source column stores the reason, bypassing the source
  // allowlist on purpose; result is already sanitized above.
  logSheet.appendRow([now, sheetCell_(code), sheetCell_(name), sheetCell_(email), sheetCell_(edition), sheetCell_('failure-alert-sent'), sheetCell_(result)]);
  try { SpreadsheetApp.flush(); } catch (flushErr) {}
  try {
    MailApp.sendEmail(NOTIFY_EMAIL,
      '[Book of Muse] Download failed: ' + result + ' (' + maskCode_(code) + ')',
      'A real Muse It! download code just failed. The same failure ' +
      'for this code will not alert again for 7 days (check the log).\n\n' +
      'Reason: ' + result + '\n' +
      'When: ' + now.toISOString() + ' (UTC)\n' +
      'Code: ' + maskCode_(code) + ' (masked; full code in the log)\n' +
      'Name: ' + name + '\n' +
      'Email used: ' + email + '\n' +
      'Source: ' + source + '\n' +
      'Log: https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit');
  } catch (e) {
    try { logSheet.appendRow([new Date(), sheetCell_(code), sheetCell_(name), sheetCell_(email), sheetCell_(edition), sheetCell_('failure-alert-failed'), sheetCell_(result)]); } catch (e2) {}
  }
}

function maskCode_(code) {
  var c = normalizeCode_(code);
  return c.length > 4 ? 'MUSEIT-\u2026' + c.slice(-4) : 'MUSEIT-\u2026';
}

function normalizeCode_(c) {
  // Forgiving intake (QA 16-21): en/em dashes and other hyphen
  // look-alikes become '-', smart quotes are dropped, bidi/format
  // controls are dropped, and a MUSEIT pattern is extracted from
  // surrounding text ("my code is MUSEIT-XXXXXX-XXXXXX." / a pasted
  // link), so trailing punctuation and prose do not break a real
  // code. Phone typing often drops hyphens: MUSEIT + 12 alphabet
  // chars (separators optional) is unambiguous. A 13th alphabet
  // char right after the pattern means it is NOT extracted — that
  // is a different (invalid) code, not a truncated real one.
  var v = String(c == null ? '' : c).toUpperCase()
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
    .replace(/[\u2018\u2019\u201C\u201D\u00AB\u00BB\u2039\u203A"'`]/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
  var m = v.match(/(?:^|[^A-Z0-9])MUSEIT[\s\-_.]*([ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6})[\s\-_.]*([ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6})(?![A-Z0-9])/);
  if (m) return 'MUSEIT-' + m[1] + '-' + m[2];
  return v.trim().replace(/\s+/g, '')
    .replace(/^[([{<]+/, '').replace(/[.,;:!?)\]}>]+$/, '');
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Generate one-time codes. Edit RECIPIENTS, then run from the editor.
 * Each entry: [name, email, note]. Codes are appended as "unused".
 */
function generateCodes() {
  var RECIPIENTS = [
    // ['Eleanor Wynn', '', 'review copy — Oct 16, 2026 title post'],
    // ['Norbert Leinfellner', '', 'review copy — Oct 16, 2026 title post'],
    // ['Paul C. Jeffries', '', 'free copy — Dec 3, 2026 addition (step 15a)']
  ];
  generateCodesFor_(RECIPIENTS);
}

// CSPRNG code (QA 16-21): Apps Script has no crypto.getRandomValues;
// Utilities.getUuid() is the platform's secure-random source. Bytes
// 6 and 8 of a v4 UUID carry fixed version/variant bits, so they are
// skipped; the other 14 bytes (112 bits) feed rejection sampling
// (byte < 248 = 31*8) for an unbiased pick from the 31-char alphabet.
function randomCode_() {
  var ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var out = '';
  while (out.length < 12) {
    var hex = Utilities.getUuid().replace(/-/g, '');
    for (var i = 0; i < 16 && out.length < 12; i++) {
      if (i === 6 || i === 8) continue;
      var b = parseInt(hex.substr(i * 2, 2), 16);
      if (b < 248) out += ALPHABET.charAt(b % ALPHABET.length);
    }
  }
  return 'MUSEIT-' + out.slice(0, 6) + '-' + out.slice(6, 12);
}

function generateCodesFor_(recipients) {
  // Manual editor run; still serialized + flushed like the web legs,
  // and every candidate is collision-checked against the Codes tab
  // and against this batch before it is appended.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('busy — try generateCodes again in a moment');
  try {
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var codes = ss.getSheetByName(CODES_SHEET);
    var existing = {};
    codes.getDataRange().getValues().forEach(function (row) {
      var c = normalizeCode_(row[0]);
      if (c) existing[c] = true;
    });
    var made = 0;
    recipients.forEach(function (r) {
      var code = '';
      for (var attempt = 0; attempt < 100 && !code; attempt++) {
        var candidate = randomCode_();
        if (!existing[candidate]) code = candidate;
      }
      if (!code) throw new Error('could not generate a non-colliding code after 100 attempts');
      existing[code] = true;
      codes.appendRow([sheetCell_(code), sheetCell_(sanitizeField_(r[0], 200)),
        sheetCell_(sanitizeField_(r[1], 200).replace(/\s+/g, '')), new Date(),
        sheetCell_('unused'), sheetCell_(''), sheetCell_(EDITION),
        sheetCell_(sanitizeField_(r[2] || '', 200))]);
      made++;
    });
    Logger.log('Generated ' + made + ' code(s); see the Codes tab.');
  } finally {
    try { SpreadsheetApp.flush(); } catch (flushErr) {}
    lock.releaseLock();
  }
}


function countRedemptions_(log, code) {
  var rows = log.getDataRange().getValues();
  var n = 0;
  for (var i = 1; i < rows.length; i++) {
    if (normalizeCode_(rows[i][1]) === code && String(rows[i][5]) === 'redeemed') n++;
  }
  return n;
}


function hasRecentRedemption_(log, code, email) {
  var rows = log.getDataRange().getValues();
  var cutoff = new Date().getTime() - 2 * 60 * 60 * 1000;
  for (var i = rows.length - 1; i >= 1; i--) {
    if (normalizeCode_(rows[i][1]) !== code) continue;
    if (String(rows[i][5]) !== 'redeemed') continue;
    if (!emailsMatch_(rows[i][3], email)) continue;
    var t = new Date(rows[i][0]).getTime();
    if (t >= cutoff) return true;
  }
  return false;
}

// Ever redeemed by this email (canonical compare), at any time.
// Reissue rows count too: they are only written for a bound-email
// return after a real redemption. A blank logged email counts only
// when the bound-email check on the Codes tab already matched
// (allowBlankEmail) — that check is the identity gate then.
function hasEverRedeemed_(log, code, email, allowBlankEmail) {
  var rows = log.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (normalizeCode_(rows[i][1]) !== code) continue;
    var result = String(rows[i][5]);
    if (result !== 'redeemed' && result !== 'reissued-idempotent' &&
        result !== 'reissued-after-exhaustion') continue;
    var loggedEmail = String(rows[i][3] || '').trim();
    if ((!loggedEmail && allowBlankEmail) || emailsMatch_(loggedEmail, email)) return true;
  }
  return false;
}

// True when the most recent links-email attempt for this code failed
// (and no success has been recorded since), so a return visit should
// resend instead of assuming the buyer has the stable links.
function linksEmailNeedsResend_(log, code) {
  var rows = log.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (normalizeCode_(rows[i][1]) !== code) continue;
    var result = String(rows[i][5]);
    if (result === 'links-email-failed') return true;
    if (result === 'links-email-sent') return false;
  }
  return false;
}
