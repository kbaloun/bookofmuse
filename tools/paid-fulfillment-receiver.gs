/**
 * Book of Muse — paid fulfillment receiver (Google Apps Script).
 *
 * Built Dec 16, 2026. Companion to tools/download-codes-receiver.gs:
 * that receiver REDEEMS download codes; this one ISSUES them when a
 * Stripe payment for the book completes. Same no-new-account pattern
 * as the other receivers — a web app under Karel's Google account,
 * the private "Book of Muse — Download Codes" spreadsheet as the
 * store, MailApp for buyer email. Design note:
 * files/paid-fulfillment-design-2026-12-16.md in the goal workspace.
 *
 * How a payment becomes a code (two entry points, one core):
 *
 *  1. Muse-driven issuance (primary at launch). Muse reads the
 *     payments list from the connected Stripe account (an
 *     authenticated read — the payment is verified there), then
 *     POSTs one JSON object per paid checkout to this web app:
 *       { action: "issue", token: ISSUE_TOKEN,
 *         payment_ref: "cs_...", buyer_name: "...",
 *         buyer_email: "...", amount_cents: 800 }
 *     payment_ref is the Stripe Checkout Session id (preferred) or
 *     Payment Intent id. It is the idempotency key: one payment_ref
 *     can only ever produce one code, so the webhook/poll/manual
 *     paths can all run without double-issuing.
 *
 *  2. Self-polling (optional, needs a restricted Stripe key).
 *     pollStripeAndIssue() lists recent Checkout Sessions for the
 *     configured payment links straight from Stripe's API and issues
 *     for every paid, complete session it has not seen. Run it from
 *     the script editor, or attach a time-driven trigger (every
 *     15 minutes) for near-immediate delivery after launch. It only
 *     runs when STRIPE_SECRET_KEY is set in Script Properties; the
 *     key should be a restricted, read-only key. The payment data
 *     comes from Stripe itself, so nothing here trusts a caller.
 *
 * Why no Stripe webhook in v1: Apps Script web apps cannot read the
 * Stripe-Signature header (doPost does not expose request headers),
 * so a webhook body arriving here could not be signature-verified,
 * and Stripe does not reliably follow the Apps Script redirect.
 * Both entry points above verify the payment through an
 * authenticated Stripe read instead. A webhook can be added later
 * behind a small proxy that verifies the signature and then calls
 * the same issue action — the core below does not change.
 *
 * The session door (third entry point, added Dec 20, 2026). A direct
 * buyer lands on thanks.html carrying a checkout proof — a Stripe
 * Checkout Session id (?cs=, from the payment link's success URL,
 * which carries {CHECKOUT_SESSION_ID}) or a Paddle transaction id
 * (?txn=, appended by paddle-checkout.js). thanks-session.js POSTs
 * { action: "verifySession", rail: "stripe"|"paddle", proof: id }
 * to this web app. The id alone authorizes nothing: this script
 * re-reads the payment from the processor's own API (Stripe with
 * the STRIPE_READ_KEY Script Property — a restricted read-only key;
 * Paddle with PADDLE_API_KEY) and only then issues through the same
 * core, returning the buyer's edition files in the response so the
 * thank-you page can hand over the downloads on the spot. The
 * issued code is NOT burned by this path and is still emailed as
 * usual — it stays the backup, and gifts / KDP claims keep using
 * the code flow. Hold-until-launch still applies: a held purchase
 * returns { ok: true, held: true } with NO file payloads. Every
 * verifySession outcome is logged to the Redemptions tab, the same
 * log the redemption receiver writes. No shared secret guards this
 * action — the processor's server-side answer is the authorization.
 *
 * The $5 gift (added Dec 23, 2026). A gift purchase is its own
 * $5 tier — distinct from the $5 waitlist tier, which is why it
 * needs its own Stripe payment link and its own Paddle price
 * (placeholders STRIPE_GIFT_PAYMENT_LINK_ID / PADDLE_GIFT_PRICE_ID
 * below; fill them in when those exist). The buyer names the
 * recipient at checkout:
 *   Stripe payment link custom_fields, keys:
 *     recipient_email    (text, required)
 *     recipient_language (dropdown, values en/ja/es/pt/cs/fr/de/ko/hi)
 *     gift_message       (text, optional)
 *   Paddle checkout custom_data:
 *     { gift: true, gift_recipient_email: "...",
 *       gift_language: "ja", gift_message: "..." }
 * (Variant key spellings are also accepted; see extractGiftFields_.)
 * The issued code is bound to the RECIPIENT's email in the
 * recipient's language, the localized gift email (with the buyer's
 * message) goes to the recipient only, and the thank-you session
 * response for a gift carries NO files, NO code, and NO redeem URL
 * — the buyer cannot download or redeem their own gift. Until the
 * placeholder ids are filled, a paid $5 checkout that itself
 * carries a recipient email is still treated as a gift (only the
 * gift checkout collects one); gift fields on any other tier are
 * ignored, so the $3 add-on can never become a full-book gift.
 * Idempotency is unchanged: payment_ref dedupes, so webhook +
 * thanks-page + poll racing one gift still issue one code and
 * send one gift email.
 *
 * Hold until launch: while HOLD_UNTIL_LAUNCH is true, newly issued
 * paid codes are created with status "held" and the buyer gets a
 * thank-you email WITHOUT the code. A held code cannot redeem (the
 * download-codes receiver refuses it with a friendly message and
 * logs result "held-not-released"). On launch morning, run
 * releaseHeldCodes() from the script editor: it flips every held
 * code to "unused" and emails each buyer their code. After launch,
 * set HOLD_UNTIL_LAUNCH to false and redeploy — new purchases are
 * issued "unused" and the code email goes out right away.
 *
 * Sheet schema: this script uses the existing Codes tab columns
 * A–H exactly as the download-codes receiver does, and APPENDS four
 * columns of its own (written by ensurePaidColumns_ on first use;
 * the redemption receiver ignores them, so this is backward
 * compatible and nothing already live breaks):
 *   I source           "paid-stripe" | "paid-manual" | "paid-paddle"
 *                      | "paid-gift-stripe" | "paid-gift-paddle"
 *                      | "paid-gift-manual"
 *   J payment_ref      Stripe Checkout Session / Payment Intent id
 *   K hold_until       "launch" while held, blank otherwise
 *   L code_email_sent_at  timestamp the code email was sent (to the
 *                      recipient, for a gift)
 *   M gift_buyer_email buyer email, gift rows only (col C holds the
 *                      recipient the code is bound to)
 *   N gift_message     buyer's gift message, gift rows only (kept
 *                      so a held/resent gift email can be rebuilt)
 *
 * Deploy (after Stripe is reconnected — see the design note):
 * script.google.com → new project with this code → set ISSUE_TOKEN
 * in Script Properties to a long random string → Deploy → Web app,
 * execute as Me, access "Anyone". Keep the SAME deployment updated
 * so the /exec URL never changes. Nothing in this file sends mail
 * or writes a row until it is deployed and called.
 */

var SPREADSHEET_ID = '1qFMu9sdIB7DYflm7gAnykcKodg6K72a87hlMeZkiqMc';
var CODES_SHEET = 'Codes';
var NOTIFY_EMAIL = 'kbaloun@gmail.com';
var EDITION = 'en-locked-1.0-2026-12-22'; // locked at file lock, Dec 21, 2026; matches download-codes-receiver.gs
var REDEEM_URL = 'https://bookofmuse.com/redeem.html';
var DOWNLOAD_EXEC = 'https://script.google.com/macros/s/AKfycbwhM4uR3Sp6j4a6fRQiRCjy2ohl0Q8muXvijaQf_0pT5AGPJKHulb0lMSJSt4JCFMFj/exec';
var DOWNLOAD_PAGE = 'https://bookofmuse.com/download/';

// Top block localized all 9 languages (Dec 29, 2026): buyer/gift/
// redemption email + download page. Lang = edition/lang param.
var TOP_I18N_={"en": {"title": "Your download — Muse It!", "h1": "Your Muse It! download", "startStrong": "Start with Muse (easiest).", "startRest": "Copy your private link, paste it into Muse, and say: “Hi Muse, where should I start!”", "privateLink": "Your private Muse link", "orPdf": "Or download the PDF", "pdfNote": "saves to your Downloads folder; the link stays good and makes a fresh download each tap", "pageNote": "saves to your Downloads folder. This page link stays good; each tap makes a fresh download. Viewing this page uses nothing.", "downloadBook": "Download the book ({ed} PDF)", "englishToo": "Download the English PDF too", "trouble": "Trouble?", "openWithCode": "Open the download page with your code", "replySort": "or reply to your email and we will sort it out.", "yourCode": "Your code:", "openDownload": "Open the download page", "codeFilled": "code already filled in", "linksSubject": "Your Muse It! download links", "sign": "Happy reading,\nKarel", "pdfH1": "Your Muse It! PDF", "tapFresh": "Tap below — this link was made fresh just now. It saves to your Downloads folder.", "instead": "Starting with Muse instead? Paste your private Muse link from your email into Muse and say: “Hi Muse, where should I start!”", "invalid": "That download link is not valid for this code. Please use the link in your email, or reply to it and we will sort it out.", "staysGood": "this link stays good; it makes a fresh download each time you tap it.", "edNames": {"en": "English", "ja": "Japanese", "ko": "Korean", "es": "Spanish", "pt": "Portuguese", "cs": "Czech", "de": "German", "fr": "French", "hi": "Hindi"}}, "ja": {"title": "ダウンロード — Muse It!", "h1": "Muse It! のダウンロード", "startStrong": "まずはMuseから始めるのが一番簡単です。", "startRest": "下の専用リンクをコピーして、Museに貼り付けて、こう言ってください。「やあMuse、どこから始めればいい？」", "privateLink": "あなたの専用Museリンク", "orPdf": "またはPDFをダウンロード", "pdfNote": "ダウンロードフォルダに保存されます。このリンクはずっと使えて、タップするたびに新しいダウンロードが作られます", "pageNote": "ダウンロードフォルダに保存されます。このページのリンクはずっと使えます。タップするたびに新しいダウンロードが作られます。このページを見るだけでは何も消費されません。", "downloadBook": "本をダウンロード（{ed}版PDF）", "englishToo": "英語版PDFもダウンロード", "trouble": "うまくいかないときは、", "openWithCode": "コード入りのダウンロードページを開く", "replySort": "か、メールに返信してください。こちらで対応します。", "yourCode": "あなたのコード：", "openDownload": "ダウンロードページを開く", "codeFilled": "コードは入力済みです", "linksSubject": "Muse It! ダウンロードリンクはこちら", "sign": "楽しい読書を。\nKarel", "pdfH1": "Muse It! のPDF", "tapFresh": "下をタップしてください。このリンクは今作られたばかりです。ダウンロードフォルダに保存されます。", "instead": "Museから始めますか？メールにある専用MuseリンクをMuseに貼り付けて、こう言ってください。「やあMuse、どこから始めればいい？」", "invalid": "このダウンロードリンクは、このコードには使えません。メールにあるリンクを使うか、メールに返信してください。こちらで対応します。", "staysGood": "このリンクはずっと使えます。タップするたびに新しいダウンロードが作られます。", "edNames": {"en": "英語", "ja": "日本語", "ko": "韓国語", "es": "スペイン語", "pt": "ポルトガル語", "cs": "チェコ語", "de": "ドイツ語", "fr": "フランス語", "hi": "ヒンディー語"}}, "ko": {"title": "다운로드 — Muse It!", "h1": "Muse It! 다운로드", "startStrong": "Muse로 시작하는 게 가장 쉬워요.", "startRest": "아래 전용 링크를 복사해 Muse에 붙여넣고 이렇게 말하세요. \"안녕 Muse, 어디서부터 시작하면 좋을까?\"", "privateLink": "여러분의 전용 Muse 링크", "orPdf": "또는 PDF 다운로드", "pdfNote": "다운로드 폴더에 저장돼요. 링크는 계속 유효하고, 누를 때마다 새 다운로드가 만들어져요", "pageNote": "다운로드 폴더에 저장돼요. 이 페이지 링크는 계속 유효하고, 누를 때마다 새 다운로드가 만들어져요. 이 페이지를 보는 것만으로는 아무것도 소모되지 않아요.", "downloadBook": "책 다운로드({ed} PDF)", "englishToo": "영어 PDF도 다운로드", "trouble": "문제가 있나요?", "openWithCode": "코드가 입력된 다운로드 페이지 열기", "replySort": "또는 이메일에 답장해 주세요. 해결해 드릴게요.", "yourCode": "여러분의 코드:", "openDownload": "다운로드 페이지 열기", "codeFilled": "코드는 이미 입력되어 있어요", "linksSubject": "Muse It! 다운로드 링크예요", "sign": "즐거운 독서 되세요.\nKarel", "pdfH1": "Muse It! PDF", "tapFresh": "아래를 누르세요. 이 링크는 방금 새로 만들어졌어요. 다운로드 폴더에 저장돼요.", "instead": "Muse로 시작하시겠어요? 이메일에 있는 전용 Muse 링크를 Muse에 붙여넣고 이렇게 말하세요. \"안녕 Muse, 어디서부터 시작하면 좋을까?\"", "invalid": "이 다운로드 링크는 이 코드에 유효하지 않아요. 이메일에 있는 링크를 사용하거나, 이메일에 답장해 주세요. 해결해 드릴게요.", "staysGood": "이 링크는 계속 유효해요. 누를 때마다 새 다운로드가 만들어져요.", "edNames": {"en": "영어", "ja": "일본어", "ko": "한국어", "es": "스페인어", "pt": "포르투갈어", "cs": "체코어", "de": "독일어", "fr": "프랑스어", "hi": "힌디어"}}, "es": {"title": "Tu descarga — Muse It!", "h1": "Tu descarga de Muse It!", "startStrong": "Empieza con Muse (lo más fácil).", "startRest": "Copia tu enlace privado, pégalo en Muse y di: «Hola Muse, ¿por dónde empiezo?»", "privateLink": "Tu enlace privado de Muse", "orPdf": "O descarga el PDF", "pdfNote": "se guarda en tu carpeta de Descargas; el enlace sigue válido y crea una descarga nueva con cada toque", "pageNote": "se guarda en tu carpeta de Descargas. El enlace de esta página sigue válido; cada toque crea una descarga nueva. Ver esta página no consume nada.", "downloadBook": "Descargar el libro (PDF en {ed})", "englishToo": "Descargar también el PDF en inglés", "trouble": "¿Problemas?", "openWithCode": "Abre la página de descarga con tu código", "replySort": "o responde a tu correo y lo resolvemos.", "yourCode": "Tu código:", "openDownload": "Abrir la página de descarga", "codeFilled": "el código ya está completado", "linksSubject": "Tus enlaces de descarga de Muse It!", "sign": "Feliz lectura,\nKarel", "pdfH1": "Tu PDF de Muse It!", "tapFresh": "Toca abajo: este enlace se acaba de crear. Se guarda en tu carpeta de Descargas.", "instead": "¿Empiezas con Muse? Pega tu enlace privado de Muse, el de tu correo, en Muse y di: «Hola Muse, ¿por dónde empiezo?»", "invalid": "Ese enlace de descarga no es válido para este código. Usa el enlace de tu correo o responde a ese correo y lo resolvemos.", "staysGood": "este enlace sigue válido; crea una descarga nueva cada vez que lo tocas.", "edNames": {"en": "inglés", "ja": "japonés", "ko": "coreano", "es": "español", "pt": "portugués", "cs": "checo", "de": "alemán", "fr": "francés", "hi": "hindi"}}, "pt": {"title": "Seu download — Muse It!", "h1": "Seu download do Muse It!", "startStrong": "Comece com o Muse (o mais fácil).", "startRest": "Copie seu link privado, cole no Muse e diga: \"Oi Muse, por onde eu começo?\"", "privateLink": "Seu link privado do Muse", "orPdf": "Ou baixe o PDF", "pdfNote": "salva na sua pasta de Downloads; o link continua válido e cria um download novo a cada toque", "pageNote": "salva na sua pasta de Downloads. O link desta página continua válido; cada toque cria um download novo. Ver esta página não consome nada.", "downloadBook": "Baixar o livro (PDF em {ed})", "englishToo": "Baixar também o PDF em inglês", "trouble": "Problemas?", "openWithCode": "Abra a página de download com seu código", "replySort": "ou responda ao seu e-mail e resolvemos.", "yourCode": "Seu código:", "openDownload": "Abrir a página de download", "codeFilled": "o código já está preenchido", "linksSubject": "Seus links de download do Muse It!", "sign": "Boa leitura,\nKarel", "pdfH1": "Seu PDF do Muse It!", "tapFresh": "Toque abaixo — este link acabou de ser criado. Ele salva na sua pasta de Downloads.", "instead": "Vai começar com o Muse? Cole seu link privado do Muse, o do seu e-mail, no Muse e diga: \"Oi Muse, por onde eu começo?\"", "invalid": "Esse link de download não é válido para este código. Use o link do seu e-mail ou responda a ele e resolvemos.", "staysGood": "este link continua válido; ele cria um download novo cada vez que você toca.", "edNames": {"en": "inglês", "ja": "japonês", "ko": "coreano", "es": "espanhol", "pt": "português", "cs": "tcheco", "de": "alemão", "fr": "francês", "hi": "hindi"}}, "cs": {"title": "Tvé stažení — Muse It!", "h1": "Tvé stažení Muse It!", "startStrong": "Začni s Muse (nejjednodušší).", "startRest": "Zkopíruj svůj soukromý odkaz, vlož ho do Muse a řekni: „Ahoj Muse, kde mám začít?“", "privateLink": "Tvůj soukromý odkaz pro Muse", "orPdf": "Nebo si stáhni PDF", "pdfNote": "uloží se do složky Stažené soubory; odkaz zůstává platný a každé klepnutí vytvoří nové stažení", "pageNote": "uloží se do složky Stažené soubory. Odkaz na tuto stránku zůstává platný; každé klepnutí vytvoří nové stažení. Pouhé zobrazení této stránky nic nespotřebuje.", "downloadBook": "Stáhnout knihu (PDF {ed})", "englishToo": "Stáhnout i anglické PDF", "trouble": "Potíže?", "openWithCode": "Otevři stahovací stránku se svým kódem", "replySort": "nebo odpověz na svůj e-mail a vyřešíme to.", "yourCode": "Tvůj kód:", "openDownload": "Otevřít stahovací stránku", "codeFilled": "kód je už vyplněný", "linksSubject": "Tvé odkazy ke stažení Muse It!", "sign": "Příjemné čtení,\nKarel", "pdfH1": "Tvé PDF Muse It!", "tapFresh": "Klepni níže — tento odkaz byl právě vytvořen. Uloží se do složky Stažené soubory.", "instead": "Začínáš raději s Muse? Vlož svůj soukromý odkaz pro Muse ze svého e-mailu do Muse a řekni: „Ahoj Muse, kde mám začít?“", "invalid": "Tento odkaz ke stažení pro tento kód neplatí. Použij odkaz ze svého e-mailu, nebo na něj odpověz a vyřešíme to.", "staysGood": "tento odkaz zůstává platný; každé klepnutí vytvoří nové stažení.", "edNames": {"en": "angličtina", "ja": "japonština", "ko": "korejština", "es": "španělština", "pt": "portugalština", "cs": "čeština", "de": "němčina", "fr": "francouzština", "hi": "hindština"}}, "de": {"title": "Dein Download — Muse It!", "h1": "Dein Muse It! Download", "startStrong": "Starte mit Muse (am einfachsten).", "startRest": "Kopiere deinen privaten Link, füge ihn in Muse ein und sag: „Hi Muse, wo soll ich anfangen?“", "privateLink": "Dein privater Muse-Link", "orPdf": "Oder lade das PDF herunter", "pdfNote": "wird in deinem Downloads-Ordner gespeichert; der Link bleibt gültig und erstellt bei jedem Tippen einen frischen Download", "pageNote": "wird in deinem Downloads-Ordner gespeichert. Der Link zu dieser Seite bleibt gültig; jedes Tippen erstellt einen frischen Download. Das Ansehen dieser Seite verbraucht nichts.", "downloadBook": "Buch herunterladen ({ed} PDF)", "englishToo": "Auch das englische PDF herunterladen", "trouble": "Probleme?", "openWithCode": "Öffne die Download-Seite mit deinem Code", "replySort": "oder antworte auf deine E-Mail, und wir klären es.", "yourCode": "Dein Code:", "openDownload": "Download-Seite öffnen", "codeFilled": "Code ist schon eingetragen", "linksSubject": "Deine Muse It! Download-Links", "sign": "Viel Freude beim Lesen,\nKarel", "pdfH1": "Dein Muse It! PDF", "tapFresh": "Tippe unten — dieser Link wurde gerade frisch erstellt. Er wird in deinem Downloads-Ordner gespeichert.", "instead": "Startest du lieber mit Muse? Füge deinen privaten Muse-Link aus deiner E-Mail in Muse ein und sag: „Hi Muse, wo soll ich anfangen?“", "invalid": "Dieser Download-Link ist für diesen Code nicht gültig. Bitte nutze den Link in deiner E-Mail oder antworte darauf, und wir klären es.", "staysGood": "dieser Link bleibt gültig; er erstellt bei jedem Tippen einen frischen Download.", "edNames": {"en": "Englisch", "ja": "Japanisch", "ko": "Koreanisch", "es": "Spanisch", "pt": "Portugiesisch", "cs": "Tschechisch", "de": "Deutsch", "fr": "Französisch", "hi": "Hindi"}}, "fr": {"title": "Votre téléchargement — Muse It!", "h1": "Votre téléchargement Muse It!", "startStrong": "Commencez avec Muse (le plus simple).", "startRest": "Copiez votre lien privé, collez-le dans Muse et dites : « Salut Muse, par où je commence ? »", "privateLink": "Votre lien Muse privé", "orPdf": "Ou téléchargez le PDF", "pdfNote": "enregistré dans votre dossier Téléchargements ; le lien reste valable et crée un nouveau téléchargement à chaque toucher", "pageNote": "enregistré dans votre dossier Téléchargements. Le lien de cette page reste valable ; chaque toucher crée un nouveau téléchargement. Voir cette page ne consomme rien.", "downloadBook": "Télécharger le livre (PDF en {ed})", "englishToo": "Télécharger aussi le PDF en anglais", "trouble": "Un souci ?", "openWithCode": "Ouvrez la page de téléchargement avec votre code", "replySort": "ou répondez à votre e-mail et nous réglerons cela.", "yourCode": "Votre code :", "openDownload": "Ouvrir la page de téléchargement", "codeFilled": "le code est déjà rempli", "linksSubject": "Vos liens de téléchargement Muse It!", "sign": "Bonne lecture,\nKarel", "pdfH1": "Votre PDF Muse It!", "tapFresh": "Touchez ci-dessous — ce lien vient d’être créé. Il s’enregistre dans votre dossier Téléchargements.", "instead": "Vous commencez avec Muse ? Collez votre lien Muse privé, celui de votre e-mail, dans Muse et dites : « Salut Muse, par où je commence ? »", "invalid": "Ce lien de téléchargement n’est pas valable pour ce code. Utilisez le lien de votre e-mail, ou répondez-y et nous réglerons cela.", "staysGood": "ce lien reste valable ; il crée un nouveau téléchargement à chaque toucher.", "edNames": {"en": "anglais", "ja": "japonais", "ko": "coréen", "es": "espagnol", "pt": "portugais", "cs": "tchèque", "de": "allemand", "fr": "français", "hi": "hindi"}}, "hi": {"title": "आपका डाउनलोड — Muse It!", "h1": "आपका Muse It! डाउनलोड", "startStrong": "Muse से शुरू करें (सबसे आसान)।", "startRest": "अपना निजी लिंक कॉपी करें, Muse में लगाएँ, और कहिए: \"हाय Muse, मैं कहाँ से शुरू करूँ?\"", "privateLink": "आपका निजी Muse लिंक", "orPdf": "या PDF डाउनलोड करें", "pdfNote": "आपके Downloads फ़ोल्डर में सहेजा जाता है; लिंक बना रहता है और हर टैप पर नया डाउनलोड बनाता है", "pageNote": "आपके Downloads फ़ोल्डर में सहेजा जाता है। इस पेज का लिंक बना रहता है; हर टैप नया डाउनलोड बनाता है। इस पेज को देखने से कुछ खर्च नहीं होता।", "downloadBook": "किताब डाउनलोड करें ({ed} PDF)", "englishToo": "अंग्रेज़ी PDF भी डाउनलोड करें", "trouble": "परेशानी?", "openWithCode": "अपने कोड के साथ डाउनलोड पेज खोलें", "replySort": "या अपने ईमेल का जवाब दें, हम ठीक कर देंगे।", "yourCode": "आपका कोड:", "openDownload": "डाउनलोड पेज खोलें", "codeFilled": "कोड पहले से भरा हुआ है", "linksSubject": "आपके Muse It! डाउनलोड लिंक", "sign": "अच्छा पढ़िए,\nKarel", "pdfH1": "आपका Muse It! PDF", "tapFresh": "नीचे टैप करें — यह लिंक अभी-अभी बनाया गया है। यह आपके Downloads फ़ोल्डर में सहेजा जाता है।", "instead": "Muse से शुरू कर रहे हैं? अपने ईमेल का निजी Muse लिंक Muse में लगाएँ और कहिए: \"हाय Muse, मैं कहाँ से शुरू करूँ?\"", "invalid": "यह डाउनलोड लिंक इस कोड के लिए मान्य नहीं है। कृपया अपने ईमेल का लिंक इस्तेमाल करें, या उसका जवाब दें, हम ठीक कर देंगे।", "staysGood": "यह लिंक बना रहता है; हर टैप पर नया डाउनलोड बनाता है।", "edNames": {"en": "अंग्रेज़ी", "ja": "जापानी", "ko": "कोरियाई", "es": "स्पेनिश", "pt": "पुर्तगाली", "cs": "चेक", "de": "जर्मन", "fr": "फ़्रेंच", "hi": "हिंदी"}}};
function topText_(lang){var l=String(lang||'en').split('-')[0].toLowerCase();return Object.prototype.hasOwnProperty.call(TOP_I18N_,l)?TOP_I18N_[l]:TOP_I18N_.en;}
function topPdfLabel_(lang,ed){var t=topText_(lang);var edName=(t.edNames&&Object.prototype.hasOwnProperty.call(t.edNames,ed))?t.edNames[ed]:String(ed).toUpperCase();return t.downloadBook.replace('{ed}',function(){return edName;});}
function escHtml_(x){return String(x||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function museLink_(code){return DOWNLOAD_EXEC+'?code='+encodeURIComponent(code);}
function stablePdfUrl_(code,email,edition,lang){return DOWNLOAD_PAGE+'?code='+encodeURIComponent(code)+'&email='+encodeURIComponent(email)+'&edition='+encodeURIComponent(edition)+'&lang='+encodeURIComponent(lang||edition);}
function pdfEditionsFor_(lang){var l=normalizeEdition_(lang);var eds=[];if(l&&l!=='en')eds.push(l);eds.push('en');return eds;}
// HTML buyer/gift email (Dec 28, 2026): Muse instruction FIRST,
// labeled tappable links, stable /download/ PDF link (fresh signed
// URL minted on tap, no code burn). Plain body keeps every URL.
function codeEmailHtml_(greeting,intro,code,email,lang,t,extraHtml,copyLang){
  var ml=museLink_(code);var copy=copyLang||lang;
  var redeem=REDEEM_URL+'?code='+encodeURIComponent(code)+'&email='+encodeURIComponent(email)+(copy?'&lang='+encodeURIComponent(copy):'');
  var tp=topText_(copy);var pdfs=pdfEditionsFor_(lang).map(function(ed){return '<p><a href="'+escHtml_(stablePdfUrl_(code,email,ed,copy))+'">'+escHtml_(topPdfLabel_(copy,ed))+'</a></p>';}).join('');
  return '<div style="font-family:Georgia,serif;font-size:17px;line-height:1.55;color:#222;max-width:36rem">'
   +'<p>'+escHtml_(greeting)+'</p><p>'+escHtml_(intro).replace(/\n/g,'<br>')+'</p>'
   +'<p><strong>'+escHtml_(tp.startStrong)+'</strong> '+escHtml_(tp.startRest)+'</p>'
   +'<p><a href="'+escHtml_(ml)+'">'+escHtml_(tp.privateLink)+'</a></p>'
   +'<p style="font-family:monospace;font-size:13px;word-break:break-all;background:#f6f1e7;padding:10px;border-radius:8px">'+escHtml_(ml)+'</p>'
   +'<p><strong>'+escHtml_(tp.orPdf)+'</strong> ('+escHtml_(tp.pdfNote)+'):</p>'+pdfs
   +'<p>'+escHtml_(tp.yourCode)+' <strong>'+escHtml_(code)+'</strong><br><a href="'+escHtml_(redeem)+'">'+escHtml_(tp.openDownload)+'</a> ('+escHtml_(tp.codeFilled)+')</p>'
   +(extraHtml||'')+'<p>'+escHtml_(t.sign).replace(/\n/g,'<br>')+'</p></div>';
}
function codeEmailPlain_(greeting,intro,code,email,lang,t,extra,copyLang){
  var ml=museLink_(code);var copy=copyLang||lang;
  var redeem=REDEEM_URL+'?code='+encodeURIComponent(code)+'&email='+encodeURIComponent(email)+(copy?'&lang='+encodeURIComponent(copy):'');
  var tp=topText_(copy);var pdfs=pdfEditionsFor_(lang).map(function(ed){return topPdfLabel_(copy,ed)+': '+stablePdfUrl_(code,email,ed,copy);}).join('\n');
return greeting+'\n\n'+intro+'\n\n'+tp.startStrong+' '+tp.startRest+'\n'+ml+'\n\n'+tp.orPdf+' ('+tp.pdfNote+'):\n'+pdfs+'\n\n'+tp.yourCode+' '+code+'\n'+tp.openDownload+' ('+tp.codeFilled+'): '+redeem+(extra||'')+'\n\n'+t.sign;
}

// Karel's ruling, Dec 20, 2026: downloads are available right at
// purchase — the $5 price is the only pre-order benefit. Sales begin
// as soon as the sale files are locked. Codes are therefore never
// held; the held machinery below remains only so releaseHeldCodes()
// can free any code created while the flag was on.
var HOLD_UNTIL_LAUNCH = false;

// The book's Stripe payment links and prices. Fill in the payment
// link ids (plink_...) after the Stripe reconnection / live switch;
// pollStripeAndIssue() ignores links left blank. Amounts are the
// two known prices for the digital edition, in cents.
// The $5 gift has its OWN Stripe payment link (custom_fields
// recipient_email / recipient_language / gift_message — see the
// header), filled in Dec 23, 2026. A paid
// $5 session carrying a recipient custom field is still read as a
// gift. Do NOT reuse the $5 waitlist link — the link id is how a
// gift is told apart from a waitlist purchase at the same price.
var STRIPE_GIFT_PAYMENT_LINK_ID = 'plink_1UpefaAlOtFqchZS0PahPcii'; // $5 gift link, filled Dec 23, 2026
var GIFT_TIER_INDEX = 3; // slot of the gift tier in the arrays below
var STRIPE_PAYMENT_LINK_IDS = ['plink_1Uoj04AlOtFqchZSlgVcybsm', 'plink_1Uoj05AlOtFqchZSzF801kfj', 'plink_1UpE5fAlOtFqchZSWq9kurlA', STRIPE_GIFT_PAYMENT_LINK_ID]; // [$8 public, $5 waitlist, $3 add-on, $5 gift] — LIVE ids, verified via the Stripe API Dec 20, 2026. Slot 2 is filled with the live $3 add-on link id at its creation (Dec 22, 2026 session). Amounts stay aligned by index.
var BOOK_AMOUNTS_CENTS = [800, 500, 300, 500]; // $8 book, $5 waitlist, $3 translated-edition add-on (Dec 22, 2026), $5 gift (Dec 23, 2026)
var GIFT_AMOUNT_CENTS = 500;

// Session-door file delivery. Same mechanism as the redemption
// receiver: the file bytes ride in the response as base64, so no
// public Drive link ever exists. DOWNLOAD_FILE_ID mirrors the
// download-codes receiver's constant (same placeholder; set both
// together at file lock). EDITION_FILE_IDS maps a thank-you-page
// edition code to its own Drive file; a blank entry falls back to
// DOWNLOAD_FILE_ID, so before per-language files exist every edition
// serves the direct-edition file.
var DOWNLOAD_FILE_ID = '1qzbPocEOfA6meArpmTtQGxulBK4pvDmr'; // the locked sale file (optimized derivative), bound Dec 21, 2026
var EDITION_FILE_IDS = {
  en: '', ja: '1SH1_uEkBtFu8sW86Dvryc1daFwt173ov', es: '1cwkx6XUeYIdkrA4TDCfEEu_zG4yaGGE-', pt: '1XZtM33yKPtBQ3_OrUYEjJPr45JnPLsOs', cs: '1ssmPgY-p8PbpORF1AhgM9E8pwfay_EfN', fr: '1W8zGw3Ah1Q-o-t3uTlZv6I9LZGgAPlLw', de: '1YscLv7ajlv6rNOqPTVP3lF3w3hvzoRxM', ko: '1cQPdFHnbA24JiDsWi6kzWourx4meJS45', hi: '1FW3vebCmWrjzPhBZqbDZ78U-eIPFmSyw',
  muse: '1-sTzVoIkaEhtpGy_eepMV2B7o_05VDgf' // the Muse edition (text), built from the locked book Dec 22, 2026
};

// Paddle verification (session door, non-US rail). Price ids mirror
// paddle-config.js and stay aligned with BOOK_AMOUNTS_CENTS by
// position: [$8 public, $5 waitlist]. Keep the two files in sync.
var PADDLE_API_BASE = 'https://api.paddle.com';
// PLACEHOLDER (Dec 23, 2026): the $5 gift needs its OWN Paddle
// price, distinct from the $5 waitlist price. Create it, then fill
// its pri_... id in here (and mirror it in paddle-config.js).
// Blank is safe: no transaction item matches '', and a paid $5
// transaction whose custom_data carries a gift recipient is still
// read as a gift.
var PADDLE_GIFT_PRICE_ID = 'pri_01mag9qtnfjff92dw8p11djqwa'; // $5 gift price
var PADDLE_PRICE_IDS = [
  'pri_01ma0y5f6nw4tvr1jvjgx711zj', // $8 public
  'pri_01ma0y678s1m1fkkhs4ce6ad5x', // $5 waitlist
  'pri_01madr7pm3ff0we2n7eas67eyt', // $3 translated-edition add-on
  PADDLE_GIFT_PRICE_ID               // $5 gift (placeholder above)
];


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
    var canonical = 'GET\n'+path+'\n'+qs+'\nhost:storage.googleapis.com\n\nhost\nUNSIGNED-PAYLOAD';
    var hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, canonical)
      .map(function(b){return ('0'+(b&0xff).toString(16)).slice(-2);}).join('');
    var toSign = 'GOOG4-RSA-SHA256\n'+stamp+'\n'+scope+'\n'+hash;
    var sig = Utilities.computeRsaSha256Signature(toSign, key)
      .map(function(b){return ('0'+(b&0xff).toString(16)).slice(-2);}).join('');
    return 'https://storage.googleapis.com'+path+'?'+qs+'&X-Goog-Signature='+sig;
  } catch (err) { return ''; }
}


// Masked identifiers for Karel-facing alerts: enough to find the
// sheet row, never the usable code / full processor id.
function maskCode_(code) {
  var c = String(code || '');
  return c.length > 8 ? c.slice(0, 9) + '••••-••••' + c.slice(-2) : '••••';
}
function maskId_(id) {
  var v = String(id || '');
  return v.length > 10 ? v.slice(0, 7) + '…' + v.slice(-4) : '…';
}
function maskEmail_(email) {
  var v = String(email || '');
  var at = v.indexOf('@');
  return at > 0 ? v.charAt(0) + '***' + v.slice(at) : '***';
}
function alertKarel_(subject, body) {
  try { MailApp.sendEmail(NOTIFY_EMAIL, subject, body); } catch (err) {}
}
// One alert per key per 6h: webhook/poll retries of the same failure
// must not mail-bomb Karel, but the first failure always alerts.
function oncePer6h_(key) {
  try {
    var cache = CacheService.getScriptCache();
    var k = 'once:' + String(key).slice(0, 200);
    if (cache.get(k)) return false;
    cache.put(k, '1', 21600);
  } catch (err) { /* no cache: act anyway */ }
  return true;
}
function alertKarelOnce_(key, subject, body) {
  if (!oncePer6h_('alert:' + key)) return false;
  alertKarel_(subject, body);
  return true;
}
function sheetUrl_() {
  return 'https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit';
}
// Formula-injection guard for EVERY sheet write: a string whose
// first non-space character is = + - or @ is stored as literal text
// (leading apostrophe = Sheets' text marker), never as a formula.
// Buyer/recipient names, gift messages, notes and log fields are
// attacker-influenced, so no appendRow/setValue bypasses this.
function safeCell_(v) {
  if (typeof v !== 'string') return v;
  return /^[\s\u0000-\u001f]*[=+\-@]/.test(v) ? "'" + v : v;
}
function safeRow_(row) {
  return row.map(function (v) { return safeCell_(v); });
}
// Refund/chargeback revocation, keyed on payment_ref. Creates a
// revoked tombstone row when the refund lands before issuance, so a
// later verify/poll cannot issue for refunded money. Returns
// {found, changed, code}; alerts are the caller's job (changed only,
// so repeats stay quiet).
function revokeCodeForPaymentRef_(paymentRef, reason, source) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var codes = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(CODES_SHEET);
    ensurePaidColumns_(codes);
    var existing = findRowByPaymentRef_(codes, paymentRef);
    if (existing) {
      if (existing.status === 'revoked') {
        return { found: true, changed: false, code: existing.code };
      }
      codes.getRange(existing.rowIndex, 5).setValue(safeCell_('revoked')); // col E
      codes.getRange(existing.rowIndex, 8).setValue(safeCell_(
        cleanText_((existing.note ? existing.note + ' — ' : '') + reason, 500)));
      return { found: true, changed: true, code: existing.code };
    }
    var code = generateCode_();
    codes.appendRow(safeRow_([code, '', '', new Date(), 'revoked', '', 'en',
      cleanText_(reason, 500), source || 'paid-paddle', paymentRef,
      '', '', '', '']));
    return { found: false, changed: true, code: code };
  } finally {
    try { SpreadsheetApp.flush(); } catch (err) {}
    lock.releaseLock();
  }
}

function doGet(e) {
  return json_({ ok: true, service: 'book-of-muse-paid-fulfillment' });
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    if (data.website) return json_({ ok: true }); // honeypot: accept-and-drop

    // Session door: no shared secret — the payment is verified with
    // the processor before anything is issued or released.
    if (data.action === 'verifySession') {
      return json_(verifySession_(data));
    }
    // Paddle webhook (Dec 22, 2026 fix): the destination was wired to
    // this receiver but doPost never handled webhook events, so a
    // completed Paddle purchase issued nothing. Apps Script cannot
    // read the Paddle-Signature header, so the body is trusted for
    // NOTHING except the transaction id: verifyPaddleTransaction_
    // re-reads the transaction from Paddle's API with our key and
    // only issues for a real, completed, book-price purchase.
    // Forged calls can at most re-trigger issuance for a real
    // purchase, which dedupes on payment_ref.
    if (data.event_type && String(data.event_type).indexOf('adjustment.') === 0) {
      return json_(handlePaddleAdjustment_(data));
    }
    if (data.event_type && String(data.event_type).indexOf('transaction.') === 0) {
      var txn = (data.data && data.data.id) || '';
      if (txn && (data.event_type === 'transaction.completed' || data.event_type === 'transaction.paid')) {
        // Edition/custom_data come from the API re-read inside
        // verifyPaddleTransaction_, never from this unverified body.
        var out = verifyPaddleTransaction_(txn, '', '', true);
        if (out.verified) {
          logVerify_(out.code || '', '', out.email || '',
            'webhook-paddle:verified:' + (out.ok ? 'ok' : 'failed'));
          if (!out.ok) {
            alertKarelOnce_('paddle-webhook:' + txn + ':' + String(out.error || ''),
              '[Book of Muse] Paddle webhook fulfillment FAILED',
              'An API-verified completed Paddle transaction did not ' +
              'fulfill.\n\nTransaction: ' + maskId_(txn) +
              '\nError: ' + String(out.error || 'unknown') +
              '\nBuyer: ' + maskEmail_(out.email || '') +
              '\nSheet: ' + sheetUrl_());
          }
        } else {
          // Unverified (forged id, API down, not a book purchase):
          // fixed log line + ONE aggregate alert per 6h, with no
          // attacker-chosen ids in either, so forged webhooks can
          // neither mail-bomb Karel nor flood the log with ids.
          if (!out.ok && alertKarelOnce_('paddle-webhook-unverified',
              '[Book of Muse] Paddle webhook could NOT be verified',
              'One or more Paddle transaction webhooks could not be ' +
              'confirmed with Paddle (forged, unknown, or API ' +
              'unavailable), so nothing was issued for them. This ' +
              'alert aggregates: at most one per 6 hours. If real ' +
              'buyers report missing codes, check Paddle manually.' +
              '\n\nSheet: ' + sheetUrl_())) {
            logVerify_('', '', '', 'webhook-paddle:unverified');
          }
        }
        return json_({ ok: !!out.ok });
      }
      return json_({ ok: true }); // other transaction events: ack
    }

    var token = PropertiesService.getScriptProperties().getProperty('ISSUE_TOKEN');
    if (!token || String(data.token || '') !== token) {
      return json_({ ok: false, error: 'not authorized' });
    }
    if (data.action !== 'issue') {
      return json_({ ok: false, error: 'unknown action' });
    }
    var manualGift = extractGiftFields_(data);
    var isManualGift = !!(manualGift.flagged || manualGift.hasRecipientField);
    var result = issueCodeForPayment_({
      buyerName: String(data.buyer_name || '').trim().slice(0, 200),
      buyerEmail: String(data.buyer_email || '').trim().slice(0, 200),
      paymentRef: String(data.payment_ref || '').trim().slice(0, 200),
      amountCents: parseInt(data.amount_cents, 10),
      lang: isManualGift
        ? (manualGift.lang || normalizeEdition_(data.edition || data.lang || ''))
        : normalizeEdition_(data.edition || data.lang || ''),
      isGift: isManualGift,
      recipientEmail: manualGift.recipientEmail,
      recipientName: manualGift.recipientName,
      giftMessage: manualGift.message,
      buyerLang: normalizeEdition_(data.buyer_lang || data.buyerLang || ''),
      source: isManualGift ? 'paid-gift-manual' : 'paid-manual'
    });
    return json_(result);
  } catch (err) {
    return json_({ ok: false, error: 'receiver error' });
  }
}

/**
 * Core issuance. Given one verified Stripe payment, create exactly
 * one bound code for the buyer. Safe to call twice for the same
 * payment: the second call returns the existing code and sends no
 * further email. Returns {ok, code, status, duplicate?} — the code
 * is returned to the authenticated caller only, never to the public.
 */
function issueCodeForPayment_(payment) {
  payment.buyerEmail = cleanEmail_(payment.buyerEmail);
  payment.buyerName = cleanName_(payment.buyerName);
  payment.recipientName = cleanName_(payment.recipientName);
  var buyerLang = normalizeEdition_(payment.buyerLang) || '';
  if (!payment.buyerEmail) {
    return { ok: false, error: 'a buyer email is required' };
  }
  if (!payment.paymentRef) {
    return { ok: false, error: 'a payment reference is required' };
  }
  if (BOOK_AMOUNTS_CENTS.indexOf(payment.amountCents) === -1) {
    return { ok: false, error: 'amount does not match a book price' };
  }
  // Gift invariants, enforced in the core so no entry point can
  // issue a gift bound to the buyer or at a non-gift price: the
  // code binds to the recipient, in the recipient's language.
  var isGift = !!payment.isGift;
  var recipientEmail = cleanEmail_(payment.recipientEmail);
  var giftLang = normalizeEdition_(payment.lang) || 'en';
  if (isGift) {
    if (payment.amountCents !== GIFT_AMOUNT_CENTS) {
      return { ok: false, error: 'a gift must be the $5 gift price' };
    }
    if (!recipientEmail) {
      return { ok: false, error: 'a valid gift recipient email is required' };
    }
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var codes = ss.getSheetByName(CODES_SHEET);
    ensurePaidColumns_(codes);

    var existing = findRowByPaymentRef_(codes, payment.paymentRef);
    if (existing) {
      var existingLang = normalizeEdition_(existing.edition) ||
        (existing.gift ? 'en' : '');
      var emailSent = !!existing.emailSentAt;
      // Email-failure recovery (Dec 29, 2026 QA): row creation and
      // MailApp are not atomic. If the first buyer/gift email threw,
      // column L is blank; a repeat poll/thanks visit must resend to
      // the ORIGINAL bound recipient, not return duplicate forever.
      // A poison address that throws every time is caught, alerted
      // once (note marker), and reported truthfully as ok:false with
      // emailSent:false — never as a fulfilled duplicate.
      if (!existing.emailSentAt && existing.status === 'unused') {
        try {
          if (existing.gift) {
            sendGiftCode_(payment.buyerName || '', existing.email,
              existing.name, existing.code,
              existingLang || 'en', existing.giftMessage || '');
          } else {
            sendBuyerCode_(existing.name || payment.buyerName || '',
              existing.email, existing.code, existingLang,
              buyerLang || existingLang);
          }
          markCodeEmailSent_(codes, existing.code);
          emailSent = true;
        } catch (mailErr) {
          if (String(existing.note || '').indexOf('email-failed') === -1) {
            try {
              codes.getRange(existing.rowIndex, 8).setValue(safeCell_(cleanText_(
                (existing.note ? existing.note + ' — ' : '') +
                'email-failed ' + new Date().toISOString(), 500)));
            } catch (noteErr) {}
            alertKarel_('[Book of Muse] Code email FAILED (repeat attempt)',
              'The code email still cannot be sent. The code exists; ' +
              'the buyer/recipient has not received it by email.\n\nCode: ' +
              maskCode_(existing.code) + '\nBound email: ' +
              maskEmail_(existing.email) + '\nPayment: ' +
              maskId_(payment.paymentRef) + '\nSheet: ' + sheetUrl_());
          }
          return {
            ok: false, duplicate: true, emailSent: false, emailError: true,
            error: 'code exists but its email could not be sent',
            code: existing.code, status: existing.status,
            gift: existing.gift, recipientEmail: existing.email,
            lang: existingLang, buyerLang: buyerLang
          };
        }
      }
      // Idempotent: same code, no second email — gift or not. The
      // bound email/language come from the sheet, so a repeat
      // thanks-page visit can never harvest a different edition by
      // claiming one; issued.lang is the only edition served.
      return {
        ok: true, duplicate: true, emailSent: emailSent,
        code: existing.code, status: existing.status,
        gift: existing.gift, recipientEmail: existing.email,
        lang: existingLang, buyerLang: buyerLang
      };
    }

    var held = HOLD_UNTIL_LAUNCH;
    var code = generateCode_();
    var existingCodes = Object.create(null);
    codes.getDataRange().getValues().forEach(function (r) {
      existingCodes[normalizeCodePaid_(r[0])] = true;
    });
    while (existingCodes[code]) code = generateCode_();
    var editionLang = isGift ? giftLang : (normalizeEdition_(payment.lang) || '');
    // Columns A–N: code, recipient_name, recipient_email,
    // created_at, status, redeemed_at, edition, note, source,
    // payment_ref, hold_until, code_email_sent_at,
    // gift_buyer_email, gift_message. For a gift, columns B/C are
    // the RECIPIENT (the code binds to them); the buyer is in M.
    codes.appendRow(safeRow_([
      code,
      isGift ? payment.recipientName : payment.buyerName,
      isGift ? recipientEmail : payment.buyerEmail,
      new Date(),
      held ? 'held' : 'unused',
      '',
      editionLang || EDITION,
      (isGift ? 'Gift purchase — ' : 'Paid purchase — ') + payment.paymentRef,
      payment.source || (isGift ? 'paid-gift-stripe' : 'paid-stripe'),
      payment.paymentRef,
      held ? 'launch' : '',
      '',
      isGift ? payment.buyerEmail : '',
      isGift ? cleanText_(payment.giftMessage, 1000) : ''
    ]));
    var newRow = codes.getLastRow();

    // Poison-email guard: the row is durable before MailApp runs.
    // If sending throws, alert Karel (masked) and return ok:false
    // with the code/status and emailSent:false, so no caller claims
    // fulfillment; a repeat visit retries via the duplicate path.
    try {
      if (held) {
        // Held gift: the recipient hears nothing until release; the
        // buyer gets the no-code thanks. releaseHeldCodes() sends
        // the gift email from columns M/N.
        sendPrePurchaseThanks_(payment.buyerName, payment.buyerEmail,
          isGift ? '' : editionLang, buyerLang);
      } else if (isGift) {
        sendGiftCode_(payment.buyerName, recipientEmail,
          payment.recipientName, code, giftLang,
          cleanText_(payment.giftMessage, 1000));
        markCodeEmailSent_(codes, code);
      } else {
        sendBuyerCode_(payment.buyerName, payment.buyerEmail, code,
          editionLang, buyerLang || editionLang);
        markCodeEmailSent_(codes, code);
      }
    } catch (mailErr2) {
      try {
        codes.getRange(newRow, 8).setValue(safeCell_(cleanText_(
          (isGift ? 'Gift purchase — ' : 'Paid purchase — ') +
          payment.paymentRef + ' — email-failed ' +
          new Date().toISOString(), 500)));
      } catch (noteErr2) {}
      alertKarel_('[Book of Muse] Code email FAILED',
        'A paid code was issued but its email could not be sent. ' +
        'A repeat thanks-page visit or poll will retry.\n\nCode: ' +
        maskCode_(code) + '\nBound email: ' +
        maskEmail_(isGift ? recipientEmail : payment.buyerEmail) +
        '\nPayment: ' + maskId_(payment.paymentRef) +
        '\nSheet: ' + sheetUrl_());
      return {
        ok: false, emailSent: false, emailError: true,
        error: 'code issued but its email could not be sent',
        code: code, status: held ? 'held' : 'unused',
        gift: isGift,
        recipientEmail: isGift ? recipientEmail : payment.buyerEmail,
        lang: editionLang, buyerLang: buyerLang
      };
    }

    alertKarel_(
      '[Book of Muse] Paid code issued: ' + maskCode_(code),
      'A download code was issued for a paid purchase.\n\nCode: ' +
      maskCode_(code) +
      '\nBuyer: ' + payment.buyerName + ' <' + payment.buyerEmail + '>' +
      (isGift
        ? '\nGift recipient: ' + recipientEmail + ' (language: ' + giftLang + ')'
        : '') +
      '\nPayment: ' + payment.paymentRef +
      '\nStatus: ' + (held ? 'held until launch' : 'unused') +
      '\nSheet: ' + sheetUrl_());
    return {
      ok: true, emailSent: true, code: code,
      status: held ? 'held' : 'unused',
      gift: isGift,
      recipientEmail: isGift ? recipientEmail : payment.buyerEmail,
      lang: editionLang, buyerLang: buyerLang
    };
  } finally {
    try { SpreadsheetApp.flush(); } catch (flushErr) {}
    lock.releaseLock();
  }
}

/**
 * Launch-morning release. Run from the script editor (or let Muse
 * walk Karel through it). Flips every "held" code to "unused" and
 * emails each buyer their code. Idempotent: a code only transitions
 * once, and the code email is stamped in column L when sent, so a
 * second run sends nothing twice.
 */
function releaseHeldCodes() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var codes = ss.getSheetByName(CODES_SHEET);
    ensurePaidColumns_(codes);
    var rows = codes.getDataRange().getValues();
    var released = 0, failures = 0;
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][4] || '').trim().toLowerCase() !== 'held') continue;
      var code = String(rows[i][0]);
      var name = cleanName_(rows[i][1]);
      var email = String(rows[i][2] || '');
      try {
        // Send BEFORE flipping status: a poison address stays held
        // (retryable on the next run) and never blocks later rows.
        if (email && !rows[i][11]) {
          if (String(rows[i][8] || '').indexOf('gift') !== -1) {
            // Held gift: col C is the recipient, M the buyer, N the
            // message; the gift email goes to the recipient only.
            sendGiftCode_('', email, name, code,
              normalizeEdition_(rows[i][6] || '') || 'en',
              String(rows[i][13] || ''));
          } else {
            sendBuyerCode_(name, email, code,
              normalizeEdition_(rows[i][6] || ''));
          }
          codes.getRange(i + 1, 12).setValue(safeCell_(new Date())); // col L
        }
        codes.getRange(i + 1, 5).setValue(safeCell_('unused')); // status (col E)
        codes.getRange(i + 1, 11).setValue(safeCell_('')); // hold_until (col K)
        released++;
      } catch (rowErr) {
        failures++;
        alertKarelOnce_('release-email:' + code,
          '[Book of Muse] Held-code release email FAILED',
          'One held code could not be emailed and stays held for ' +
          'retry; other rows continued.\n\nCode: ' + maskCode_(code) +
          '\nBound email: ' + maskEmail_(email) +
          '\nSheet: ' + sheetUrl_());
      }
    }
    alertKarel_(
      '[Book of Muse] Held codes released: ' + released,
      released + ' held download code(s) were released and emailed to buyers.' +
      (failures ? '\n' + failures + ' row(s) FAILED and stay held.' : '') +
      '\n\nSheet: ' + sheetUrl_());
    return released;
  } finally {
    try { SpreadsheetApp.flush(); } catch (flushErr) {}
    lock.releaseLock();
  }
}


// ---- Processor validation helpers (Dec 29, 2026 QA 16-21) ----
// All checks are fail-safe: a field that is absent is not enforced
// (API shapes vary by expansion), a field that is present and wrong
// rejects. Tax may raise the charged total above the tier; a
// discount may never lower it — no discount is ever offered.
function numOrNull_(v) {
  if (v == null || v === '') return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}
// Refund/dispute signals wherever Stripe may nest them: the session
// itself, an expanded payment_intent, its latest_charge, charges.
function stripeRefundProblem_(s) {
  var objs = [s || {}];
  var pi = s && s.payment_intent;
  if (pi && typeof pi === 'object') {
    objs.push(pi);
    if (pi.latest_charge && typeof pi.latest_charge === 'object') {
      objs.push(pi.latest_charge);
    }
    var charges = pi.charges && pi.charges.data;
    if (charges && charges.length) objs = objs.concat(charges);
  }
  if (s && s.latest_charge && typeof s.latest_charge === 'object') {
    objs.push(s.latest_charge);
  }
  for (var i = 0; i < objs.length; i++) {
    var o = objs[i];
    if (o.refunded === true || numOrNull_(o.amount_refunded) > 0) {
      return 'refunded';
    }
    if (o.disputed === true || o.dispute) return 'disputed';
  }
  return '';
}
// '' when the session is a clean one-copy payment for the tier, else
// a short reason. line_items is only present when expanded; when it
// is, quantity / unit price / per-line discount are enforced.
function stripeSessionProblem_(s, tierCents) {
  if (!s) return 'no-session';
  if (s.mode && String(s.mode) !== 'payment') return 'mode';
  var refund = stripeRefundProblem_(s);
  if (refund) return refund;
  if (s.discounts && s.discounts.length) return 'discount';
  var td = s.total_details || {};
  var discount = numOrNull_(td.amount_discount);
  if (discount > 0) return 'discount';
  var tax = numOrNull_(td.amount_tax);
  var shipping = numOrNull_(td.amount_shipping);
  var currency = String(s.currency || '').toLowerCase();
  var subtotal = numOrNull_(s.amount_subtotal);
  var total = numOrNull_(s.amount_total);
  if (total != null && total <= 0) return 'amount-total';
  var items = s.line_items && s.line_items.data;
  if (items && items.length) {
    if (items.length !== 1) return 'quantity';
    var item = items[0] || {};
    var qty = numOrNull_(item.quantity);
    if (qty != null && qty !== 1) return 'quantity';
    if (numOrNull_(item.amount_discount) > 0) return 'discount';
    var price = item.price || {};
    if (price.recurring) return 'mode';
    // Unit price is comparable only in its own currency: a USD price
    // must be the tier whatever Adaptive Pricing charged in.
    if (String(price.currency || '').toLowerCase() === 'usd' &&
        numOrNull_(price.unit_amount) != null &&
        numOrNull_(price.unit_amount) !== tierCents) return 'unit-amount';
    if (currency === 'usd' && numOrNull_(item.amount_subtotal) != null &&
        numOrNull_(item.amount_subtotal) !== tierCents) return 'amount-subtotal';
  }
  if (currency === 'usd') {
    // Subtotal is pre-tax/pre-discount: it must be exactly the tier
    // (this also catches quantity > 1 when line_items is absent).
    if (subtotal != null && subtotal !== tierCents) return 'amount-subtotal';
    if (total != null && total < tierCents) return 'amount-total';
    if (total != null && (tax != null || shipping != null || discount != null) &&
        total !== (subtotal != null ? subtotal : tierCents) -
          (discount || 0) + (tax || 0) + (shipping || 0)) {
      return 'amount-total';
    }
  } else if (currency) {
    // Adaptive Pricing: amounts are in the buyer's currency and
    // cannot be compared to the USD tier. Enforce only internal
    // consistency (total = subtotal - discount + tax + shipping,
    // 1 minor unit of conversion rounding allowed).
    if (subtotal != null && subtotal <= 0) return 'amount-subtotal';
    if (subtotal != null && total != null &&
        (tax != null || shipping != null || discount != null) &&
        Math.abs(total - (subtotal - (discount || 0) +
          (tax || 0) + (shipping || 0))) > 1) return 'amount-total';
  }
  return '';
}
// Paddle totals: amounts are integer strings in minor units of the
// transaction currency. Discount > 0 always rejects. In USD the
// subtotal must be the tier and grand_total may exceed it only by
// tax. In other currencies the subtotal/grand_total/tax relationship
// is enforced, and a USD-denominated price unit_amount must still be
// the tier. Absent fields are not enforced.
function paddleTotalsProblem_(t, tierCents) {
  var totals = (t.details || {}).totals || {};
  var discount = numOrNull_(totals.discount);
  if (discount > 0) return 'discount';
  var tax = numOrNull_(totals.tax);
  if (tax != null && tax < 0) return 'tax';
  var subtotal = numOrNull_(totals.subtotal);
  var grand = numOrNull_(totals.grand_total != null ?
    totals.grand_total : totals.total);
  var currency = String(t.currency_code || '').toUpperCase();
  var lineItems = (t.details || {}).line_items;
  if (lineItems && lineItems.length) {
    var liDiscount = 0, liSubtotal = 0, liSeen = false;
    for (var i = 0; i < lineItems.length; i++) {
      var lt = (lineItems[i] || {}).totals || {};
      if (numOrNull_(lt.discount) > 0) return 'discount';
      if (numOrNull_(lt.subtotal) != null) {
        liSubtotal += numOrNull_(lt.subtotal); liSeen = true;
      }
      liDiscount += numOrNull_(lt.discount) || 0;
    }
    if (liDiscount > 0) return 'discount';
    if (liSeen && subtotal != null && Math.abs(liSubtotal - subtotal) > 1) {
      return 'amount-subtotal';
    }
  }
  (t.items || []).forEach(function (item) { /* unit price below */ });
  for (var j = 0; j < (t.items || []).length; j++) {
    var up = ((t.items[j] || {}).price || {}).unit_price || {};
    if (String(up.currency_code || '').toUpperCase() === 'USD' &&
        numOrNull_(up.amount) != null &&
        numOrNull_(up.amount) !== tierCents) return 'unit-amount';
  }
  if (currency === 'USD') {
    if (subtotal != null && subtotal !== tierCents) return 'amount-subtotal';
    if (grand != null && grand < tierCents) return 'amount-total';
    if (grand != null && grand > tierCents &&
        !(tax > 0 && grand - tax === tierCents)) return 'amount-total';
  } else if (currency) {
    if (subtotal != null && subtotal <= 0) return 'amount-subtotal';
    if (grand != null && grand <= 0) return 'amount-total';
    var totalField = numOrNull_(totals.total);
    var checkTotal = totalField != null ? totalField : grand;
    if (subtotal != null && checkTotal != null &&
        Math.abs(checkTotal - (subtotal - (discount || 0) + (tax || 0))) > 1) {
      return 'amount-total';
    }
  }
  // Approved refund/chargeback adjustments riding the transaction.
  var adjs = t.adjustments || (t.details || {}).adjustments;
  if (adjs && adjs.length) {
    for (var k = 0; k < adjs.length; k++) {
      var a = adjs[k] || {};
      if ((a.action === 'refund' || a.action === 'chargeback') &&
          (!a.status || a.status === 'approved')) return a.action;
    }
  }
  return '';
}
// Paddle adjustment webhook (refund / chargeback). The body is
// trusted for nothing: the adjustment is re-read from Paddle's API
// and only an API-confirmed approved refund/chargeback revokes the
// code (tombstone if it was never issued). Everything alerts Karel
// masked, once per adjustment.
function handlePaddleAdjustment_(data) {
  var d = data.data || {};
  var adjId = String(d.id || '');
  var key = PropertiesService.getScriptProperties().getProperty('PADDLE_API_KEY');
  var verified = null;
  if (adjId && key) {
    try {
      var res = UrlFetchApp.fetch(
        PADDLE_API_BASE + '/adjustments/' + encodeURIComponent(adjId),
        { method: 'get', headers: { Authorization: 'Bearer ' + key },
          muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        verified = (JSON.parse(res.getContentText()) || {}).data || null;
      }
    } catch (err) { verified = null; }
  }
  if (!verified) {
    // Unverified: fixed log + ONE aggregate alert per 6h, no
    // attacker-chosen ids/action — forged adjustment webhooks must
    // not mail-bomb Karel or flood the log. Only the API-verified
    // branch below alerts with specifics.
    if (alertKarelOnce_('paddle-adjustment-unverified',
      '[Book of Muse] Paddle adjustment could NOT be verified',
      'One or more adjustment webhooks could not be confirmed ' +
      'with Paddle (forged, unknown, or API unavailable), so ' +
      'nothing was revoked for them. This alert aggregates: at ' +
      'most one per 6 hours. Check Paddle manually if a real ' +
      'refund/chargeback is expected.\n\nSheet: ' + sheetUrl_())) {
      logVerify_('', '', '', 'adjustment-unverified:paddle');
    }
    return { ok: false };
  }
  var action = String(verified.action || '');
  var status = String(verified.status || '');
  var txnId = String(verified.transaction_id || '');
  logVerify_('', '', '', 'adjustment:paddle:' + action + ':' + status);
  if ((action === 'refund' || action === 'chargeback') &&
      status === 'approved' && txnId) {
    var revoked = revokeCodeForPaymentRef_(txnId,
      'Revoked: Paddle ' + action + ' ' + maskId_(adjId), 'paid-paddle');
    if (revoked.changed) {
      alertKarel_('[Book of Muse] Code REVOKED: Paddle ' + action,
        'A Paddle ' + action + ' was approved; the download code ' +
        'for that transaction has been revoked' +
        (revoked.found ? '.' : ' (tombstone row created; it had not been issued).') +
        '\n\nCode: ' + maskCode_(revoked.code) +
        '\nTransaction: ' + maskId_(txnId) +
        '\nSheet: ' + sheetUrl_());
    }
    return { ok: true };
  }
  alertKarelOnce_('paddle-adjustment:' + adjId + ':' + status,
    '[Book of Muse] Paddle adjustment: ' + action + ' (' + status + ')',
    'A verified Paddle adjustment needs a look; nothing was ' +
    'revoked automatically for this action/status.\n\nAdjustment: ' +
    maskId_(adjId) + '\nTransaction: ' + maskId_(txnId) +
    '\nSheet: ' + sheetUrl_());
  return { ok: true };
}

/**
 * Optional self-polling path. Lists recent Checkout Sessions for
 * each configured payment link from Stripe's own API and issues a
 * code for every paid, complete session not already issued. Needs
 * STRIPE_SECRET_KEY in Script Properties (use a restricted,
 * read-only key). Safe to run on a time-driven trigger: issuance is
 * idempotent on the session id.
 */
function pollStripeAndIssue() {
  var key = PropertiesService.getScriptProperties().getProperty('STRIPE_SECRET_KEY');
  if (!key) return { ok: false, error: 'STRIPE_SECRET_KEY is not set' };
  var issued = 0, seen = 0, failures = 0, deferred = 0;
  var failureNotes = [];
  var noteFailure = function (note) {
    failures++;
    if (failureNotes.length < 10) failureNotes.push(note);
  };
  STRIPE_PAYMENT_LINK_IDS.forEach(function (linkId, linkIdx) {
    if (!linkId) return;
    // Per-link guard: one link's HTTP/parse failure is logged and
    // counted, and never stops the other links.
    try {
      var baseUrl = 'https://api.stripe.com/v1/checkout/sessions?limit=100&payment_link=' +
        encodeURIComponent(linkId);
      var fetchOpts = {
        method: 'get',
        headers: { Authorization: 'Bearer ' + key },
        muteHttpExceptions: true
      };
      // Expand line_items (quantity/discount/unit price) and the
      // charge (refund/dispute) so stripeSessionProblem_ can enforce
      // them on the poll path too, not only the session door.
      // Fail-safe: a restricted key that cannot read the expansions
      // gets a non-200 and we retry the plain list — absent fields
      // are then simply not enforced, buyers are never blocked.
      var res = UrlFetchApp.fetch(baseUrl +
        '&expand[]=data.line_items' +
        '&expand[]=data.payment_intent.latest_charge', fetchOpts);
      if (res.getResponseCode() !== 200) {
        res = UrlFetchApp.fetch(baseUrl, fetchOpts);
      }
      if (res.getResponseCode() !== 200) {
        noteFailure('link ' + linkIdx + ' HTTP ' + res.getResponseCode());
        logVerify_('', '', '', 'poll-http-failed:stripe:link-' + linkIdx +
          ':http-' + res.getResponseCode());
        return;
      }
      var body = JSON.parse(res.getContentText());
      (body.data || []).forEach(function (sess) {
        // Per-session guard: one poison session (bad email, sheet
        // hiccup) is logged/counted and the rest still fulfill.
        try {
          seen++;
          if (sess.status !== 'complete' || sess.payment_status !== 'paid') return;
          if (sess.payment_link && String(sess.payment_link) !== linkId) {
            noteFailure('session ' + maskId_(sess.id) + ' wrong link');
            logVerify_('', '', '', 'poll-link-mismatch:stripe');
            return;
          }
          var problem = stripeSessionProblem_(sess, BOOK_AMOUNTS_CENTS[linkIdx]);
          if (problem === 'refunded' || problem === 'disputed') {
            var revoked = revokeCodeForPaymentRef_(String(sess.id),
              'Revoked: Stripe ' + problem, 'paid-stripe');
            if (revoked.changed) {
              alertKarel_('[Book of Muse] Code REVOKED: Stripe ' + problem,
                'A polled Stripe session is ' + problem +
                '; its code has been revoked.\n\nCode: ' +
                maskCode_(revoked.code) + '\nSession: ' +
                maskId_(sess.id) + '\nSheet: ' + sheetUrl_());
            }
            return;
          }
          if (problem) {
            noteFailure('session ' + maskId_(sess.id) + ' ' + problem);
            logVerify_('', '', '', 'poll-invalid:stripe:' + problem);
            return;
          }
          var details = sess.customer_details || {};
          var gift = extractGiftFields_(stripeCustomFieldsMap_(sess));
          if (!gift.hasRecipientField && sess.metadata) {
            var metaGift = extractGiftFields_(sess.metadata);
            if (metaGift.hasRecipientField || metaGift.flagged) gift = metaGift;
          }
          var isGift = linkIdx === GIFT_TIER_INDEX ||
            (BOOK_AMOUNTS_CENTS[linkIdx] === GIFT_AMOUNT_CENTS &&
              (gift.hasRecipientField || gift.flagged));
          var localeLang = normalizeEdition_(
            String(sess.locale || '').split('-')[0]);
          var metaLang = normalizeEdition_(
            sess.metadata && sess.metadata.edition);
          // Defer, never guess: the poll has no claimed edition.
          // (a) $3 add-on: WHICH translation was bought is the
          // buyer's thanks-page claim; locale would bind the wrong
          // edition (an English buyer adding Japanese). Metadata
          // naming the edition is proof enough to issue now.
          // (b) Gift with missing/unknown recipient language:
          // guessing 'en' mails the recipient the wrong edition.
          // Deferred sessions issue on the thanks visit (claimed
          // edition / gift fields re-read there); no failure alert.
          if (!isGift && BOOK_AMOUNTS_CENTS[linkIdx] === 300 && !metaLang) {
            deferred++;
            if (oncePer6h_('poll-defer:' + sess.id)) {
              logVerify_('', '', '', 'poll-deferred:stripe:addon-edition');
            }
            return;
          }
          if (isGift && !gift.lang) {
            deferred++;
            if (oncePer6h_('poll-defer:' + sess.id)) {
              logVerify_('', '', '', 'poll-deferred:stripe:gift-language');
            }
            return;
          }
          var editionLang = isGift ? gift.lang
            : (metaLang || localeLang || '');
          var result = issueCodeForPayment_({
            buyerName: String(details.name || ''),
            buyerEmail: String(details.email || sess.customer_email || ''),
            paymentRef: String(sess.id),
            amountCents: BOOK_AMOUNTS_CENTS[linkIdx],
            lang: editionLang,
            buyerLang: localeLang || editionLang,
            isGift: isGift,
            recipientEmail: gift.recipientEmail,
            recipientName: gift.recipientName,
            giftMessage: gift.message,
            source: isGift ? 'paid-gift-stripe' : 'paid-stripe'
          });
          if (result.ok && !result.duplicate) issued++;
          if (!result.ok) {
            noteFailure('session ' + maskId_(sess.id) + ' ' +
              String(result.error || 'issue failed').slice(0, 60));
            logVerify_('', String(details.name || ''),
              String(details.email || ''),
              'poll-issue-failed:stripe:' +
              String(result.error || 'unknown').slice(0, 80));
          }
        } catch (sessErr) {
          noteFailure('session ' + maskId_(sess && sess.id) + ' threw');
          logVerify_('', '', '', 'poll-session-error:stripe');
        }
      });
    } catch (linkErr) {
      noteFailure('link ' + linkIdx + ' threw');
      logVerify_('', '', '', 'poll-link-error:stripe:link-' + linkIdx);
    }
  });
  if (failures) {
    alertKarelOnce_('poll-failures:' + failureNotes.join('|'),
      '[Book of Muse] Stripe poll failures: ' + failures,
      'The Stripe poll finished with ' + failures + ' failure(s); ' +
      'other sessions still fulfilled.\n\n' + failureNotes.join('\n') +
      '\n\nSheet: ' + sheetUrl_());
  }
  return { ok: true, seen: seen, issued: issued, failures: failures, deferred: deferred };
}

/**
 * Session door. The thank-you page presents a checkout proof; the
 * payment is re-read from the processor's own API, and only a paid
 * payment for a known book price issues (through the core, keyed on
 * the proof id, so repeat visits return the same code) and releases
 * files. Returns { ok, email, editions, files } on success,
 * { ok: true, held: true, email } while the purchase is held until
 * launch (no file payloads), or { ok: false, error } otherwise.
 */
// Charged amount for Meta Purchase value (Dec 24, 2026): processor
// minor units -> major units. Zero-decimal currencies (JPY, KRW, ...)
// are NOT divided; three-decimal currencies divide by 1000.
function chargedAmount_(minor, currency) {
  var cur = String(currency || '').trim().toUpperCase();
  var n = Number(minor);
  if (!cur || !isFinite(n) || n <= 0) return null;
  var zero = ['BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF'];
  var three = ['BHD','JOD','KWD','OMR','TND'];
  var div = zero.indexOf(cur) !== -1 ? 1 : (three.indexOf(cur) !== -1 ? 1000 : 100);
  return { amount: n / div, currency: cur };
}

function verifySession_(data) {
  var rail = String(data.rail || '').trim().toLowerCase();
  var proof = String(data.proof || '').trim().slice(0, 200);
  if (!proof || (rail !== 'stripe' && rail !== 'paddle')) {
    return { ok: false, error: 'a checkout proof is required' };
  }
  try {
    return rail === 'stripe'
      ? verifyStripeSession_(proof, data.edition, data.lang)
      : verifyPaddleTransaction_(proof, data.edition, data.lang);
  } catch (err) {
    logVerify_('', '', '', 'session-error:' + rail);
    return { ok: false, error: 'receiver error' };
  }
}

function verifyStripeSession_(sessionId, claimedEdition, claimedLang) {
  var key = PropertiesService.getScriptProperties().getProperty('STRIPE_READ_KEY');
  if (!key) {
    logVerify_('', '', '', 'session-unconfigured:stripe');
    return { ok: false, error: 'session verification is not configured' };
  }
  // Try the expanded read first (line_items for quantity/discount,
  // payment_intent.latest_charge for refund/dispute). A restricted
  // key without those reads gets a non-200; fall back to the plain
  // session read so legitimate buyers are never blocked by the
  // expansion — absent fields are simply not enforced.
  var fetchOpts = {
    method: 'get',
    headers: { Authorization: 'Bearer ' + key },
    muteHttpExceptions: true
  };
  var res = UrlFetchApp.fetch(
    'https://api.stripe.com/v1/checkout/sessions/' +
      encodeURIComponent(sessionId) +
      '?expand[]=line_items&expand[]=payment_intent.latest_charge',
    fetchOpts
  );
  if (res.getResponseCode() !== 200) {
    res = UrlFetchApp.fetch(
      'https://api.stripe.com/v1/checkout/sessions/' +
        encodeURIComponent(sessionId),
      fetchOpts
    );
  }
  if (res.getResponseCode() !== 200) {
    logVerify_('', '', '', 'session-not-found:stripe');
    return { ok: false, error: 'that checkout could not be confirmed' };
  }
  var s = JSON.parse(res.getContentText());
  if (s.status !== 'complete' || s.payment_status !== 'paid') {
    logVerify_('', '', '', 'session-unpaid:stripe');
    return { ok: false, error: 'that checkout is not paid' };
  }
  // Tier from the payment link when the session names one: link
  // membership proves the purchase and survives Adaptive Pricing,
  // whose sessions carry the buyer's currency in amount_total
  // (a ¥1,346 session is still the $8 book).
  // Guard the empty string: the blank gift placeholder sits in the
  // array, and indexOf('') would match every session that names no
  // payment link, misreading it as the gift tier.
  var linkIdx = s.payment_link
    ? STRIPE_PAYMENT_LINK_IDS.indexOf(String(s.payment_link)) : -1;
  if (linkIdx === -1) {
    // Known payment link REQUIRED: an amount-only match could be any
    // $8/$5/$3 checkout on the account, not the book.
    logVerify_('', '', '', 'session-unknown-link:stripe');
    return { ok: false, error: 'that checkout is not a book purchase' };
  }
  var amountCents = BOOK_AMOUNTS_CENTS[linkIdx];
  var problem = stripeSessionProblem_(s, amountCents);
  if (problem === 'refunded' || problem === 'disputed') {
    var revoked = revokeCodeForPaymentRef_(sessionId,
      'Revoked: Stripe ' + problem, 'paid-stripe');
    if (revoked.changed) {
      alertKarel_('[Book of Muse] Code REVOKED: Stripe ' + problem,
        'A verified Stripe session is ' + problem +
        '; its code has been revoked.\n\nCode: ' + maskCode_(revoked.code) +
        '\nSession: ' + maskId_(sessionId) + '\nSheet: ' + sheetUrl_());
    }
    logVerify_('', '', '', 'session-' + problem + ':stripe');
    return { ok: false, error: 'that checkout is no longer valid' };
  }
  if (problem) {
    logVerify_('', '', '', 'session-invalid:stripe:' + problem);
    return { ok: false, error: 'that checkout is not a book purchase' };
  }
  var details = s.customer_details || {};
  // Gift fields ride the session's custom_fields (the gift payment
  // link collects recipient_email / recipient_language /
  // gift_message); metadata is a fallback spelling. A gift is the
  // gift link itself, or any paid $5 session carrying a recipient
  // (only the gift checkout collects one — this keeps gifts working
  // before STRIPE_GIFT_PAYMENT_LINK_ID is filled in). Gift fields
  // on other tiers are ignored.
  var gift = extractGiftFields_(stripeCustomFieldsMap_(s));
  if (!gift.hasRecipientField && s.metadata) {
    var metaGift = extractGiftFields_(s.metadata);
    if (metaGift.hasRecipientField || metaGift.flagged) gift = metaGift;
  }
  var isGift = linkIdx === GIFT_TIER_INDEX ||
    (amountCents === GIFT_AMOUNT_CENTS &&
      (gift.hasRecipientField || gift.flagged));
  if (isGift && gift.langRaw && !gift.lang) {
    logVerify_('', '', '', 'session-gift-language:stripe');
    return { ok: false, error: 'the gift language could not be read' };
  }
  if (isGift && !gift.recipientEmail) {
    // Gift checkout, but no usable recipient: issue nothing rather
    // than binding the code to the buyer.
    logVerify_('', '', '', 'session-gift-recipient:stripe');
    return { ok: false, error: 'the gift recipient email could not be read' };
  }
  // Language edition, when the session itself says: an explicit
  // metadata.edition wins; the session's display locale is next.
  // For a gift, the recipient's chosen language wins over both.
  var lang = isGift ? (gift.lang || 'en') : '';
  // Claimed edition honored on EVERY tier: all editions cost the
  // same, the payment link already proves the price/tier, and the
  // buyer's pick comes from our own /<lang>/ stub via the thank-you
  // page (honor-system, Karel's design Dec 22, 2026 for the $3
  // add-on, extended to all tiers). The claim wins over metadata
  // and locale; a gift's recipient language is never overridden.
  // On a duplicate verify the sheet's issued.lang still wins, so a
  // later claim cannot harvest a different edition.
  if (!isGift && claimedEdition) {
    lang = normalizeEdition_(claimedEdition);
  }
  if (!lang && s.metadata && s.metadata.edition) lang = normalizeEdition_(s.metadata.edition);
  if (!lang && s.locale) lang = normalizeEdition_(String(s.locale).split('-')[0]);
  return finishVerifiedPurchase_({
    buyerName: String(details.name || ''),
    buyerEmail: String(details.email || s.customer_email || ''),
    paymentRef: sessionId,
    amountCents: amountCents,
    source: isGift ? 'paid-gift-stripe' : 'paid-stripe',
    lang: lang,
    isGift: isGift,
    recipientEmail: gift.recipientEmail,
    recipientName: gift.recipientName,
    giftMessage: gift.message,
    buyerLang: normalizeEdition_(claimedLang) || normalizeEdition_(String(s.locale || '').split('-')[0]) || 'en',
    rail: 'stripe',
    charged: chargedAmount_(s.amount_total, s.currency)
  });
}

function verifyPaddleTransaction_(txnId, claimedEdition, claimedLang,
    quietUnverified) {
  var key = PropertiesService.getScriptProperties().getProperty('PADDLE_API_KEY');
  if (!key) {
    if (!quietUnverified) logVerify_('', '', '', 'session-unconfigured:paddle');
    return { ok: false, error: 'session verification is not configured' };
  }
  var headers = { Authorization: 'Bearer ' + key };
  // include=customer embeds the buyer (email/name) in one call.
  // It needs customer.read on the API key, same as GET /customers;
  // a key with only transaction.read gets 403 here AND on the
  // customer endpoint, while the plain transaction read succeeds —
  // that was the Dec 23, 2026 session-email failure (key created
  // Transaction->Read only). Fall back to the plain read so price/
  // status verification still runs and the log can name the cause.
  var res = UrlFetchApp.fetch(
    PADDLE_API_BASE + '/transactions/' + encodeURIComponent(txnId) +
      '?include=customer',
    { method: 'get', headers: headers, muteHttpExceptions: true }
  );
  var includeStatus = res.getResponseCode();
  if (includeStatus !== 200) {
    res = UrlFetchApp.fetch(
      PADDLE_API_BASE + '/transactions/' + encodeURIComponent(txnId),
      { method: 'get', headers: headers, muteHttpExceptions: true }
    );
  }
  if (res.getResponseCode() !== 200) {
    if (!quietUnverified) {
      logVerify_('', '', '', 'session-not-found:paddle:http-' +
        res.getResponseCode());
    }
    return { ok: false, error: 'that checkout could not be confirmed' };
  }
  var t = (JSON.parse(res.getContentText()) || {}).data || {};
  if (t.status !== 'completed') {
    if (!quietUnverified) logVerify_('', '', '', 'session-unpaid:paddle');
    return { ok: false, error: 'that checkout is not completed' };
  }
  // The amount comes from the purchased price, not from anything
  // the caller sent: a known book price id must be among the items.
  var amount = 0, priceIdx = -1, bookQty = 0, otherItems = 0;
  (t.items || []).forEach(function (item) {
    var priceId = item && item.price && item.price.id;
    if (!priceId) return; // never match the blank gift placeholder
    var idx = PADDLE_PRICE_IDS.indexOf(priceId);
    var qty = parseInt(item.quantity, 10) || 1;
    if (idx !== -1) { amount = BOOK_AMOUNTS_CENTS[idx]; priceIdx = idx; bookQty += qty; }
    else otherItems += qty;
  });
  if (bookQty !== 1 || otherItems !== 0) {
    logVerify_('', '', '', 'session-quantity:paddle:' + bookQty + ':' + otherItems);
    return { ok: false, verified: true, error: 'that checkout quantity is not supported — contact us and we will sort it out' };
  }
  if (!amount) {
    logVerify_('', '', '', 'session-price:paddle');
    return { ok: false, verified: true, error: 'that checkout is not a book purchase' };
  }
  // Validate discount/tax/totals in every currency (see
  // paddleTotalsProblem_): discount > 0 rejects, USD grand_total may
  // exceed the tier only by tax, localized totals must be internally
  // consistent, and an approved refund/chargeback adjustment revokes.
  var totals = (t.details || {}).totals || {};
  var totalStr = totals.grand_total != null ? totals.grand_total : totals.total;
  var totalsProblem = paddleTotalsProblem_(t, amount);
  if (totalsProblem === 'refund' || totalsProblem === 'chargeback') {
    var revokedP = revokeCodeForPaymentRef_(txnId,
      'Revoked: Paddle ' + totalsProblem, 'paid-paddle');
    if (revokedP.changed) {
      alertKarel_('[Book of Muse] Code REVOKED: Paddle ' + totalsProblem,
        'A Paddle transaction carries an approved ' + totalsProblem +
        '; its code has been revoked.\n\nCode: ' +
        maskCode_(revokedP.code) + '\nTransaction: ' + maskId_(txnId) +
        '\nSheet: ' + sheetUrl_());
    }
    logVerify_('', '', '', 'session-' + totalsProblem + ':paddle');
    return { ok: false, verified: true, error: 'that checkout is no longer valid' };
  }
  if (totalsProblem) {
    logVerify_('', '', '', 'session-invalid:paddle:' + totalsProblem);
    return { ok: false, verified: true, error: 'that checkout total does not match a book price' };
  }
  // Email resolution, in order: embedded customer (include=customer),
  // a customer_email field if Paddle ever sends one, then the
  // customer endpoint. The webhook payload itself carries only
  // customer_id, never the email, and is not trusted for it anyway.
  // Address include is deliberately not used: addresses hold no
  // email and would need address.read on top.
  var email = '', name = '', custStatus = 0;
  if (t.customer) {
    email = String(t.customer.email || '');
    name = String(t.customer.name || '');
  }
  if (!email && t.customer_email) email = String(t.customer_email);
  if (!email && t.customer_id) {
    var cres = UrlFetchApp.fetch(
      PADDLE_API_BASE + '/customers/' + encodeURIComponent(t.customer_id),
      { method: 'get', headers: headers, muteHttpExceptions: true }
    );
    custStatus = cres.getResponseCode();
    if (custStatus === 200) {
      var c = (JSON.parse(cres.getContentText()) || {}).data || {};
      email = String(c.email || '');
      name = String(c.name || '');
    }
  }
  if (!email) {
    // Name the cause in the log: no-customer-id, or the HTTP status
    // of the include/customer reads (403 = key lacks customer.read).
    logVerify_('', '', '', 'session-email:paddle:' +
      (!t.customer_id ? 'no-customer-id'
        : 'include-http-' + includeStatus + ':cust-http-' + custStatus));
    return { ok: false, verified: true, error: 'the buyer email could not be read from Paddle' };
  }
  // Gift fields come from the transaction's custom_data as re-read
  // from Paddle's API (never from the webhook body): canonical
  // { gift: true, gift_recipient_email, gift_language,
  // gift_message }. A gift is the gift price itself, or any paid
  // $5 transaction carrying a recipient (keeps gifts working before
  // PADDLE_GIFT_PRICE_ID is filled in). Gift fields on other tiers
  // are ignored, so a $3 add-on cannot redirect into a full gift.
  var gift = extractGiftFields_(t.custom_data || {});
  var isGift = priceIdx === GIFT_TIER_INDEX ||
    (amount === GIFT_AMOUNT_CENTS &&
      (gift.hasRecipientField || gift.flagged));
  if (isGift && gift.langRaw && !gift.lang) {
    logVerify_('', '', '', 'session-gift-language:paddle');
    return { ok: false, verified: true, error: 'the gift language could not be read' };
  }
  if (isGift && !gift.recipientEmail) {
    logVerify_('', '', '', 'session-gift-recipient:paddle');
    return { ok: false, verified: true, error: 'the gift recipient email could not be read' };
  }
  var lang = isGift ? (gift.lang || 'en') : '';
  // Claimed edition honored on every tier (same price; see the
  // Stripe door). Webhook calls pass no claim, so custom_data
  // decides there; a gift's recipient language is never overridden.
  if (!isGift && claimedEdition) lang = normalizeEdition_(claimedEdition);
  if (!lang && t.custom_data && t.custom_data.edition) {
    lang = normalizeEdition_(t.custom_data.edition);
  }
  return finishVerifiedPurchase_({
    buyerName: name,
    buyerEmail: email,
    paymentRef: txnId,
    amountCents: amount,
    source: isGift ? 'paid-gift-paddle' : 'paid-paddle',
    lang: lang,
    isGift: isGift,
    recipientEmail: gift.recipientEmail,
    recipientName: gift.recipientName,
    giftMessage: gift.message,
    buyerLang: normalizeEdition_((t.custom_data || {}).buyer_language || (t.custom_data || {}).sender_lang) ||
      normalizeEdition_(claimedLang) || 'en',
    rail: 'paddle', verified: true,
    charged: chargedAmount_(totalStr, t.currency_code)
  });
}

/**
 * Shared tail of the session door: issue through the core (which
 * validates the email and amount, dedupes on the payment reference,
 * and sends the buyer their code email — the backup path), then, if
 * the code is live, build the file payloads. A held code returns
 * held with NO files; the code itself is never returned to the page.
 */
function finishVerifiedPurchase_(p) {
  var issued = issueCodeForPayment_({
    buyerName: p.buyerName,
    buyerEmail: p.buyerEmail,
    paymentRef: p.paymentRef,
    amountCents: p.amountCents,
    source: p.source,
    lang: p.lang || '',
    isGift: !!p.isGift,
    recipientEmail: p.recipientEmail || '',
    recipientName: p.recipientName || '',
    giftMessage: p.giftMessage || '',
    buyerLang: p.buyerLang || ''
  });
  if (!issued.ok && !issued.code) {
    logVerify_('', p.buyerName, p.buyerEmail, 'session-issue-failed:' + p.rail);
    return { ok: false, verified: !!p.verified,
      error: issued.error || 'issuance failed' };
  }
  // Email failed but the code exists (poison address): purchase is
  // CONFIRMED either way, so ok stays true and emailFailed carries
  // the truth — ok:false would make the thanks page treat a paid
  // gift as unconfirmed and retry verifySession in a loop (each
  // retry re-attempting the poison email). Thanks contract:
  // gift => { ok:true, gift:true, giftConfirmed:true,
  // emailFailed:<bool>, editions:[], files:{} } — branch on
  // giftConfirmed before the no-files check, warn (don't retry)
  // when emailFailed. Karel was already alerted in the core.
  var emailFailed = !issued.ok && !!issued.emailError;
  if (issued.status === 'revoked') {
    logVerify_(issued.code, p.buyerName, p.buyerEmail,
      'session-revoked:' + p.rail);
    return { ok: false, verified: !!p.verified,
      error: 'this purchase code is not active' };
  }
  if (p.isGift) {
    // Gift thanks response: confirm the gift, hand over NOTHING —
    // no files, no code, no redeem URL — so the buyer cannot
    // download or redeem their own gift. The code went to the
    // recipient by email, bound to the recipient. A repeat visit
    // (duplicate issuance) returns this same shape and sends no
    // second email. recipientEmail echoes the address the buyer
    // themselves entered, so the thanks page can show where the
    // gift went; editions/files are present-but-empty so existing
    // thanks code sees a well-formed no-files answer.
    logVerify_(issued.code, p.buyerName, p.buyerEmail,
      'session-gift:' + p.rail + ':lang=' + (issued.lang || p.lang || 'en') +
      (issued.duplicate ? ':duplicate' : ''), issued.lang || p.lang || 'en');
    return {
      ok: true, gift: true, giftConfirmed: true,
      emailFailed: emailFailed, verified: !!p.verified,
      held: issued.status === 'held',
      email: p.buyerEmail,
      recipientEmail: issued.recipientEmail || p.recipientEmail || '',
      lang: issued.lang || p.lang || 'en',
      buyerLang: p.buyerLang || 'en',
      hasMessage: !!String(p.giftMessage || '').trim(),
      amount: p.charged ? p.charged.amount : null,
      currency: p.charged ? p.charged.currency : null,
      editions: [], files: {}
    };
  }
  if (issued.status === 'held') {
    logVerify_(issued.code, p.buyerName, p.buyerEmail,
      'session-held:' + p.rail + ':lang=' + (issued.lang || 'en'),
      issued.lang || 'en');
    return { ok: true, held: true, gift: false, giftConfirmed: false,
      emailFailed: emailFailed, verified: !!p.verified,
      email: p.buyerEmail,
      amount: p.charged ? p.charged.amount : null,
      currency: p.charged ? p.charged.currency : null };
  }
  if (issued.status !== 'unused' && issued.status !== 'redeemed') {
    logVerify_(issued.code, p.buyerName, p.buyerEmail,
      'session-bad-status:' + issued.status);
    return { ok: false, verified: !!p.verified,
      error: 'this purchase code is not active' };
  }
  // Serve ONLY the issued edition: on a duplicate verify the caller
  // may claim any edition, and issued.lang (from the sheet) is the
  // edition actually bought. Claimed editions never harvest files.
  var servedLang = issued.lang || 'en';
  if (!issued.lang && !p.lang) {
    // No language could be determined from the payment: the buyer
    // gets English + Muse, and the gap is on the record.
    logVerify_(issued.code, p.buyerName, p.buyerEmail, 'session-lang-unknown:' + p.rail);
  }
  var editions = editionsFor_(servedLang);
  var files = {};
  editions.forEach(function (ed) {
    var payload = editionFilePayload_(ed);
    if (payload) files[ed] = payload;
  });
  var served = editions.filter(function (ed) { return !!files[ed]; });
  if (!served.length) {
    logVerify_(issued.code, p.buyerName, p.buyerEmail, 'session-nofile:' + p.rail);
    return { ok: false, verified: !!p.verified, emailFailed: emailFailed,
      error: 'no edition file is available yet' };
  }
  logVerify_(issued.code, p.buyerName, p.buyerEmail,
    'session-verified:' + p.rail + ':lang=' + servedLang +
    ':editions=' + served.join(','), served.join(','));
  var boundEmail = issued.recipientEmail || p.buyerEmail;
  return { ok: true, email: boundEmail, code: issued.code,
    gift: false, giftConfirmed: false,
    emailFailed: emailFailed, verified: !!p.verified,
    lang: servedLang, buyerLang: p.buyerLang || servedLang,
    amount: p.charged ? p.charged.amount : null,
    currency: p.charged ? p.charged.currency : null,
    redeemUrl: REDEEM_URL + '?code=' + encodeURIComponent(issued.code) +
      '&email=' + encodeURIComponent(boundEmail) +
      '&lang=' + encodeURIComponent(p.buyerLang || servedLang),
    editions: served, files: files };
}

// Edition order (Karel, Dec 22, 2026): Muse edition first —
// smallest file, readers figure out the handoff before reading —
// then the purchased language, then English.
function editionsFor_(code) {
  var list = ['muse'];
  if (code && code !== 'en' && code !== 'muse') list.push(code);
  list.push('en');
  return list;
}

// A language value from a processor -> a thank-you edition code, or
// '' when it names no edition we sell.
function normalizeEdition_(value) {
  var ed = String(value || '').trim().toLowerCase();
  if (ed === 'jp') ed = 'ja';
  if (['ja', 'es', 'pt', 'cs', 'fr', 'de', 'ko', 'hi', 'en'].indexOf(ed) !== -1) return ed; // ko/hi added Dec 22, 2026 — the door previously could not name them
  // Gift language pickers may carry full or native names instead of
  // codes ("Japanese", "日本語", "ja — Japanese"): accept those too.
  var names = {
    english: 'en', japanese: 'ja', spanish: 'es', portuguese: 'pt',
    czech: 'cs', french: 'fr', german: 'de', korean: 'ko', hindi: 'hi',
    '日本語': 'ja', 'español': 'es', 'português': 'pt', 'čeština': 'cs',
    'français': 'fr', deutsch: 'de', '한국어': 'ko', 'हिन्दी': 'hi', 'हिंदी': 'hi'
  };
  if (Object.prototype.hasOwnProperty.call(names, ed)) return names[ed];
  var prefix = ed.split(/[^a-z]+/)[0];
  if (prefix === 'jp') prefix = 'ja';
  return ['ja', 'es', 'pt', 'cs', 'fr', 'de', 'ko', 'hi', 'en'].indexOf(prefix) !== -1 &&
    ed.length > prefix.length ? prefix : '';
}

// One edition's file as a response payload, the redemption
// receiver's shape: { fileName, mimeType, base64 }.
function editionFilePayload_(edition) {
  var id = EDITION_FILE_IDS[edition] || DOWNLOAD_FILE_ID;
  if (!id) return null;
  try {
    var file = DriveApp.getFileById(id);
    // Direct Drive download link, NOT base64: 17 MB PDFs truncated
    // in Apps Script responses (redeem receiver v14, Dec 22, 2026).
    // Files are anyone-with-link; the verified session is the gate
    // for learning the link here.
    return {
      fileName: file.getName(),
      mimeType: file.getMimeType(),
      driveUrl: gcsSignedUrl_(edition) || ('https://drive.google.com/uc?export=download&id=' + id),
      fallbackUrl: 'https://drive.google.com/uc?export=download&id=' + id
    };
  } catch (err) {
    return null;
  }
}

// Session-door outcomes land in the Redemptions tab — the same log
// (same columns) the redemption receiver writes. Logging never
// blocks delivery.
function logVerify_(code, name, email, result, edition) {
  try {
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var log = ss.getSheetByName('Redemptions');
    if (log) {
      log.appendRow(safeRow_([new Date(), code || '', cleanName_(name),
        email || '', edition || EDITION, result,
        'bookofmuse.com/thanks']));
    }
  } catch (err) { /* the log is a record, not a gate */ }
}

function findRowByPaymentRef_(codesSheet, paymentRef) {
  var rows = codesSheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim() === paymentRef) { // col J
      return {
        rowIndex: i + 1,
        note: String(rows[i][7] || ''),
        code: String(rows[i][0]),
        status: String(rows[i][4] || '').trim().toLowerCase(),
        name: String(rows[i][1] || ''),
        email: String(rows[i][2] || ''), // bound email (recipient for a gift)
        edition: String(rows[i][6] || ''),
        emailSentAt: rows[i][11] || '',
        giftBuyerEmail: String(rows[i][12] || ''),
        giftMessage: String(rows[i][13] || ''),
        gift: String(rows[i][8] || '').indexOf('gift') !== -1 // col I source
      };
    }
  }
  return null;
}

function markCodeEmailSent_(codesSheet, code) {
  var rows = codesSheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === code) {
      codesSheet.getRange(i + 1, 12).setValue(safeCell_(new Date())); // col L
      return;
    }
  }
}

function ensurePaidColumns_(codesSheet) {
  var headers = ['source', 'payment_ref', 'hold_until', 'code_email_sent_at',
    'gift_buyer_email', 'gift_message'];
  for (var c = 0; c < headers.length; c++) {
    var cell = codesSheet.getRange(1, 9 + c); // columns I–N
    if (!String(cell.getValue() || '').trim()) cell.setValue(safeCell_(headers[c]));
  }
}


// ---- Gift field extraction (Dec 23, 2026) ----

// Plain-text hygiene for values that land in an email body or a
// sheet cell: collapse control characters, cap the length.
function cleanText_(value, maxLen) {
  return String(value == null ? '' : value)
    .replace(/\r\n?/g, '\n')
    // Bidi controls, zero-width and soft-hyphen characters: they can
    // visually reorder or hide text in email/sheet cells.
    .replace(/[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\t/g, ' ')
    .trim().slice(0, maxLen || 200).trim();
}
// A person's name for greeting/sheet: cleanText plus one line,
// collapsed spaces (no newline can forge email body structure).
function cleanName_(value) {
  return cleanText_(value, 200).replace(/\s+/g, ' ').trim();
}

// A usable recipient address, or ''. Strict ASCII shape: one @, no
// controls/bidi/zero-width/quotes/commas, dotted domain with sane
// labels — this becomes a MailApp recipient and the bound address.
function cleanEmail_(value) {
  var email = String(value == null ? '' : value).trim().toLowerCase();
  if (!email || email.length > 200) return '';
  if (/[\u0000-\u0020\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff<>()[\]\\,;:"']/.test(email)) {
    return '';
  }
  var parts = email.split('@');
  if (parts.length !== 2) return '';
  var local = parts[0], domain = parts[1];
  if (!local || local.length > 64 || domain.length > 253) return '';
  if (local.charAt(0) === '.' || local.slice(-1) === '.' ||
      local.indexOf('..') !== -1) return '';
  if (!/^[a-z0-9.!#$%&*+\/=?^_`{|}~-]+$/.test(local)) return '';
  var labels = domain.split('.');
  if (labels.length < 2) return '';
  for (var i = 0; i < labels.length; i++) {
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(labels[i])) return '';
  }
  var tld = labels[labels.length - 1];
  if (!/^[a-z]{2,}$/.test(tld) && tld.indexOf('xn--') !== 0) return '';
  return email;
}

// Stripe Checkout Sessions carry custom_fields as
// [{ key, label: { custom }, type, text: { value },
//    dropdown: { value }, numeric: { value } }, ...].
// Flatten to a plain { key: value } map (label as fallback key).
function stripeCustomFieldsMap_(session) {
  var map = Object.create(null);
  ((session && session.custom_fields) || []).forEach(function (f) {
    if (!f) return;
    var value = '';
    if (f.text && f.text.value != null) value = f.text.value;
    else if (f.dropdown && f.dropdown.value != null) value = f.dropdown.value;
    else if (f.numeric && f.numeric.value != null) value = f.numeric.value;
    else if (f.value != null) value = f.value;
    var key = String(f.key || (f.label && f.label.custom) || '')
      .trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (key) map[key] = value;
  });
  return map;
}

// One gift-field reader for every rail: Stripe custom_fields (via
// the map above), Paddle custom_data, and the manual issue action.
// Canonical keys: recipient_email / recipient_language /
// gift_message (Stripe) and gift_recipient_email / gift_language /
// gift_message (Paddle); common variants accepted so a checkout
// configured with a slightly different spelling still fulfills.
// A nested { gift: { ... } } object is read too.
function extractGiftFields_(obj) {
  var src = obj || {};
  var nested = (src.gift && typeof src.gift === 'object') ? src.gift : {};
  var pick = function (keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = src[keys[i]];
      if (v == null || v === '') v = nested[keys[i]];
      if (v != null && String(v).trim() !== '') return String(v);
    }
    return '';
  };
  var rawRecipient = pick([
    'recipient_email', 'gift_recipient_email', 'gift_email']);
  return {
    // Presence, valid or not: a gift checkout whose recipient was
    // mistyped must error, never silently bind the code to the
    // buyer as a waitlist self-purchase.
    hasRecipientField: !!rawRecipient,
    flagged: src.gift === true || src.is_gift === true ||
      String(src.gift || src.is_gift || '').toLowerCase() === 'true',
    recipientEmail: cleanEmail_(rawRecipient),
    recipientName: cleanName_(pick([
      'recipient_name', 'gift_recipient_name'])),
    langRaw: pick([
      'recipient_language', 'gift_language', 'gift_recipient_language',
      'language', 'recipient_edition', 'edition']),
    lang: normalizeEdition_(pick([
      'recipient_language', 'gift_language', 'gift_recipient_language',
      'language', 'recipient_edition', 'edition'])),
    message: cleanText_(pick([
      'gift_message', 'message', 'gift_note', 'note']), 1000)
  };
}

function normalizeCodePaid_(c) { return String(c || '').trim().toUpperCase().replace(/\s+/g, ''); }

function generateCode_() {
  // CSPRNG-ish: bytes from Utilities.getUuid() (Apps Script's UUID
  // source is a secure random generator), rejection-sampled so the
  // 31-char alphabet has no modulo bias (accept bytes < 248 = 8*31).
  var ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var limit = Math.floor(256 / ALPHABET.length) * ALPHABET.length;
  var chars = [];
  while (chars.length < 12) {
    var hex = Utilities.getUuid().replace(/-/g, '');
    for (var i = 0; i + 1 < hex.length && chars.length < 12; i += 2) {
      var b = parseInt(hex.slice(i, i + 2), 16);
      if (b < limit) chars.push(ALPHABET.charAt(b % ALPHABET.length));
    }
  }
  return 'MUSEIT-' + chars.slice(0, 6).join('') + '-' +
    chars.slice(6, 12).join('');
}



// Buyer email, localized (Dec 23, 2026 fix: a /ja/ purchase sent an
// English email). Language comes from the purchased edition
// (payment.lang, set from Paddle custom_data / Stripe metadata /
// locale); unknown or English falls back to en. Handoff sentences
// are the locked Dec 22, 2026 localized forms. The $3 add-on offer
// rides every buyer email (Karel, Dec 22, 2026).
var BUYER_EMAIL_ = {
  en: { subject: 'Your copy of Muse It! — download code inside', hello: 'Hello,', hi: 'Hi {name},',
    thanks: 'Thank you for buying Muse It!',
    addon: 'Want the book in another language? As a buyer, you can add any translated edition for $3 — it is delivered the same way, downloads on the thank-you page and a code by email:',
    sign: 'Happy reading,\nKarel',
    names: { ja: 'Japanese', es: 'Spanish', pt: 'Portuguese', cs: 'Czech', fr: 'French', de: 'German', ko: 'Korean', hi: 'Hindi' } },
  ja: { subject: 'Muse It! 日本語版 — ダウンロードコードはこちら', hello: 'こんにちは。', hi: '{name}さん、こんにちは。',
    thanks: 'Muse It! をご購入いただき、ありがとうございます。',
    addon: '別の言語でも読みたいですか？購入者特典として、翻訳版をどれでも3ドルで追加できます。届け方は同じで、サンキューページからダウンロードでき、コードもメールで届きます。',
    sign: '楽しい読書を。\nKarel',
    names: { ja: '日本語', es: 'スペイン語', pt: 'ポルトガル語', cs: 'チェコ語', fr: 'フランス語', de: 'ドイツ語', ko: '韓国語', hi: 'ヒンディー語' } },
  ko: { subject: 'Muse It! 한국어판 — 다운로드 코드가 들어 있어요', hello: '안녕하세요.', hi: '{name}님, 안녕하세요.',
    thanks: 'Muse It!를 구매해 주셔서 감사합니다.',
    addon: '다른 언어로도 읽고 싶으세요? 구매하신 분은 번역판을 어느 언어든 3달러에 추가할 수 있어요. 전달 방식은 같아요. 감사 페이지에서 다운로드하고, 코드도 이메일로 받아요.',
    sign: '즐거운 독서 되세요.\nKarel',
    names: { ja: '일본어', es: '스페인어', pt: '포르투갈어', cs: '체코어', fr: '프랑스어', de: '독일어', ko: '한국어', hi: '힌디어' } },
  es: { subject: 'Tu copia de Muse It! — código de descarga dentro', hello: 'Hola:', hi: 'Hola, {name}:',
    thanks: 'Gracias por comprar Muse It!',
    addon: '¿Quieres el libro en otro idioma? Como comprador, puedes agregar cualquier edición traducida por $3; se entrega igual, con descargas en la página de agradecimiento y un código por correo:',
    sign: 'Feliz lectura,\nKarel',
    names: { ja: 'Japonés', es: 'Español', pt: 'Portugués', cs: 'Checo', fr: 'Francés', de: 'Alemán', ko: 'Coreano', hi: 'Hindi' } },
  pt: { subject: 'Sua cópia de Muse It! — código de download dentro', hello: 'Olá,', hi: 'Olá, {name},',
    thanks: 'Obrigado por comprar Muse It!',
    addon: 'Quer o livro em outro idioma? Como comprador, você pode adicionar qualquer edição traduzida por US$ 3 — a entrega é a mesma, com downloads na página de agradecimento e um código por e-mail:',
    sign: 'Boa leitura,\nKarel',
    names: { ja: 'Japonês', es: 'Espanhol', pt: 'Português', cs: 'Tcheco', fr: 'Francês', de: 'Alemão', ko: 'Coreano', hi: 'Hindi' } },
  cs: { subject: 'Tvůj výtisk Muse It! — stahovací kód uvnitř', hello: 'Ahoj,', hi: 'Ahoj {name},',
    thanks: 'Děkuji za koupi Muse It!',
    addon: 'Chceš knihu v jiném jazyce? Jako kupující si můžeš přidat libovolnou přeloženou edici za 3 $ — doručení je stejné, stažení na děkovací stránce a kód e-mailem:',
    sign: 'Příjemné čtení,\nKarel',
    names: { ja: 'Japonština', es: 'Španělština', pt: 'Portugalština', cs: 'Čeština', fr: 'Francouzština', de: 'Němčina', ko: 'Korejština', hi: 'Hindština' } },
  de: { subject: 'Dein Exemplar von Muse It! — Download-Code enthalten', hello: 'Hallo,', hi: 'Hallo {name},',
    thanks: 'Danke für den Kauf von Muse It!',
    addon: 'Möchtest du das Buch in einer anderen Sprache? Als Käufer kannst du jede übersetzte Ausgabe für 3 $ hinzufügen — geliefert wird genauso, mit Downloads auf der Dankesseite und einem Code per E-Mail:',
    sign: 'Viel Freude beim Lesen,\nKarel',
    names: { ja: 'Japanisch', es: 'Spanisch', pt: 'Portugiesisch', cs: 'Tschechisch', fr: 'Französisch', de: 'Deutsch', ko: 'Koreanisch', hi: 'Hindi' } },
  fr: { subject: 'Votre exemplaire de Muse It! — votre code de téléchargement', hello: 'Bonjour,', hi: 'Bonjour {name},',
    thanks: 'Merci d’avoir acheté Muse It!',
    addon: 'Vous voulez le livre dans une autre langue ? En tant qu’acheteur, vous pouvez ajouter n’importe quelle édition traduite pour 3 $ — livraison identique, téléchargements sur la page de remerciement et code par e-mail :',
    sign: 'Bonne lecture,\nKarel',
    names: { ja: 'Japonais', es: 'Espagnol', pt: 'Portugais', cs: 'Tchèque', fr: 'Français', de: 'Allemand', ko: 'Coréen', hi: 'Hindi' } },
  hi: { subject: 'Muse It! की आपकी प्रति — डाउनलोड कोड अंदर है', hello: 'नमस्ते,', hi: 'नमस्ते {name},',
    thanks: 'Muse It! खरीदने के लिए धन्यवाद!',
    addon: 'किताब किसी और भाषा में चाहिए? खरीदार के तौर पर आप कोई भी अनुवादित संस्करण $3 में जोड़ सकते हैं — डिलीवरी वही है, धन्यवाद पेज पर डाउनलोड और ईमेल से कोड:',
    sign: 'अच्छा पढ़िए,\nKarel',
    names: { ja: 'जापानी', es: 'स्पेनिश', pt: 'पुर्तगाली', cs: 'चेक', fr: 'फ़्रेंच', de: 'जर्मन', ko: 'कोरियाई', hi: 'हिंदी' } }
};

function buyerEmailText_(lang) {
  var l = normalizeEdition_(lang);
  return (l && Object.prototype.hasOwnProperty.call(BUYER_EMAIL_, l))
    ? BUYER_EMAIL_[l] : BUYER_EMAIL_.en;
}
function giftEmailText_(lang) {
  var l = normalizeEdition_(lang);
  return (l && Object.prototype.hasOwnProperty.call(GIFT_EMAIL_, l))
    ? GIFT_EMAIL_[l] : GIFT_EMAIL_.en;
}

function addonCodes_(ownedLang) {
  var owned = normalizeEdition_(ownedLang);
  return ['ja', 'es', 'pt', 'cs', 'fr', 'de', 'ko', 'hi'].filter(
    function (code) { return code !== owned; });
}
function addonOfferText_(copyLang, ownedLang) {
  var t = buyerEmailText_(copyLang);
  var lines = addonCodes_(ownedLang).map(function (code) {
    return t.names[code] + ' — https://bookofmuse.com/' + code + '/add';
  });
  return '\n\n' + t.addon + '\n' + lines.join('\n');
}
function addonOfferHtml_(copyLang, ownedLang) {
  var t = buyerEmailText_(copyLang);
  return '<p>' + escHtml_(t.addon) + '</p><p>' +
    addonCodes_(ownedLang).map(function (c) {
      return '<a href="https://bookofmuse.com/' + c + '/add">' +
        escHtml_(t.names[c]) + '</a>';
    }).join(' · ') + '</p>';
}


// Follow request (Karel, Dec 23, 2026): buyer + gift-recipient
// emails ask readers to follow the book accounts so they get free
// updates to what they bought / were given.
var FOLLOW_EMAIL_ = {
  en: 'Follow the book for free updates to what you just got — new chapters, corrections, and new Muse tricks as they land:\nInstagram @just.muse.it — https://www.instagram.com/just.muse.it/\nFacebook Book of Muse — https://www.facebook.com/bookofmuse',
  ja: '無料アップデートを受け取るために、本のアカウントをフォローしてください。新しい章、訂正、新しいMuseの使い方をお届けします。\nInstagram @just.muse.it — https://www.instagram.com/just.muse.it/\nFacebook Book of Muse — https://www.facebook.com/bookofmuse',
  ko: '무료 업데이트를 받으려면 책 계정을 팔로우하세요. 새 챕터, 정정, 새로운 Muse 활용법을 전해 드려요.\nInstagram @just.muse.it — https://www.instagram.com/just.muse.it/\nFacebook Book of Muse — https://www.facebook.com/bookofmuse',
  es: 'Sigue las cuentas del libro para recibir actualizaciones gratuitas de lo que acabas de obtener: capítulos nuevos, correcciones y trucos nuevos de Muse.\nInstagram @just.muse.it — https://www.instagram.com/just.muse.it/\nFacebook Book of Muse — https://www.facebook.com/bookofmuse',
  pt: 'Siga as contas do livro para receber atualizações gratuitas do que você acabou de receber: capítulos novos, correções e truques novos do Muse.\nInstagram @just.muse.it — https://www.instagram.com/just.muse.it/\nFacebook Book of Muse — https://www.facebook.com/bookofmuse',
  cs: 'Sleduj účty knihy a dostávej zdarma aktualizace toho, co jsi právě získal(a) — nové kapitoly, opravy a nové triky s Muse.\nInstagram @just.muse.it — https://www.instagram.com/just.muse.it/\nFacebook Book of Muse — https://www.facebook.com/bookofmuse',
  de: 'Folge den Konten des Buches für kostenlose Updates zu dem, was du gerade bekommen hast — neue Kapitel, Korrekturen und neue Muse-Tricks.\nInstagram @just.muse.it — https://www.instagram.com/just.muse.it/\nFacebook Book of Muse — https://www.facebook.com/bookofmuse',
  fr: 'Suivez les comptes du livre pour recevoir gratuitement les mises à jour de ce que vous venez de recevoir : nouveaux chapitres, corrections et nouvelles astuces Muse.\nInstagram @just.muse.it — https://www.instagram.com/just.muse.it/\nFacebook Book of Muse — https://www.facebook.com/bookofmuse',
  hi: 'मुफ़्त अपडेट पाने के लिए किताब के अकाउंट फ़ॉलो करें — नए अध्याय, सुधार और Muse के नए तरीके मिलते रहेंगे।\nInstagram @just.muse.it — https://www.instagram.com/just.muse.it/\nFacebook Book of Muse — https://www.facebook.com/bookofmuse'
};

function followText_(lang) {
  var l = normalizeEdition_(lang);
  return '\n\n' + ((l && Object.prototype.hasOwnProperty.call(FOLLOW_EMAIL_, l))
    ? FOLLOW_EMAIL_[l] : FOLLOW_EMAIL_.en);
}
function followHtml_(lang) {
  var first = followText_(lang).replace(/^\n+/, '').split('\n')[0];
  return '<p>' + escHtml_(first) + '<br>' +
    '<a href="https://www.instagram.com/just.muse.it/">Instagram @just.muse.it</a> · ' +
    '<a href="https://www.facebook.com/bookofmuse">Facebook Book of Muse</a></p>';
}

function sendBuyerCode_(name, email, code, editionLang, buyerLang) {
  // Copy language (buyerLang) is split from the edition bought:
  // an English buyer of the Japanese edition reads English, gets the
  // Japanese+English PDFs, and the add-on offer (in English) omits
  // the Japanese edition they already own.
  var copyLang = normalizeEdition_(buyerLang) ||
    normalizeEdition_(editionLang) || 'en';
  var owned = normalizeEdition_(editionLang) || 'en';
  var t = buyerEmailText_(copyLang);
  var clean = cleanName_(name);
  var first = clean ? clean.split(' ')[0] : '';
  var greeting = first
    ? t.hi.replace('{name}', function () { return first; }) : t.hello;
  var extra = addonOfferText_(copyLang, owned) + followText_(copyLang);
  var extraHtml = addonOfferHtml_(copyLang, owned) + followHtml_(copyLang);
  MailApp.sendEmail({to:email, subject:t.subject,
    body: codeEmailPlain_(greeting, t.thanks, code, email, owned, t, extra, copyLang),
    htmlBody: codeEmailHtml_(greeting, t.thanks, code, email, owned, t, extraHtml, copyLang)});
}



// Gift email, localized (Dec 23, 2026): goes to the RECIPIENT in
// the recipient's language; the code inside is bound to the
// recipient's address. Reuses BUYER_EMAIL_'s greeting/sign for
// that language.
// No $3 add-on offer: the recipient did not buy anything.
var GIFT_EMAIL_ = {
  en: { subject: 'A gift for you: Muse It! — download code inside',
    sent: '{buyer} sent you Muse It! as a gift.',
    sentAnon: 'Someone sent you Muse It! as a gift.',
    messageLabel: 'Their message:' },
  ja: { subject: 'あなたへの贈り物：Muse It! — ダウンロードコードはこちら',
    sent: '{buyer}さんから、Muse It! が贈り物として届きました。',
    sentAnon: 'Muse It! が贈り物として届きました。',
    messageLabel: 'メッセージ：' },
  ko: { subject: '선물이 도착했어요: Muse It! — 다운로드 코드가 들어 있어요',
    sent: '{buyer}님이 Muse It!를 선물로 보냈어요.',
    sentAnon: '누군가 Muse It!를 선물로 보냈어요.',
    messageLabel: '메시지:' },
  es: { subject: 'Un regalo para ti: Muse It! — código de descarga dentro',
    sent: '{buyer} te envió Muse It! como regalo.',
    sentAnon: 'Alguien te envió Muse It! como regalo.',
    messageLabel: 'Su mensaje:' },
  pt: { subject: 'Um presente para você: Muse It! — código de download dentro',
    sent: '{buyer} enviou Muse It! de presente para você.',
    sentAnon: 'Alguém enviou Muse It! de presente para você.',
    messageLabel: 'A mensagem:' },
  cs: { subject: 'Dárek pro tebe: Muse It! — stahovací kód uvnitř',
    sent: '{buyer} ti posílá Muse It! jako dárek.',
    sentAnon: 'Někdo ti posílá Muse It! jako dárek.',
    messageLabel: 'Vzkaz:' },
  de: { subject: 'Ein Geschenk für dich: Muse It! — Download-Code enthalten',
    sent: '{buyer} hat dir Muse It! geschenkt.',
    sentAnon: 'Jemand hat dir Muse It! geschenkt.',
    messageLabel: 'Die Nachricht dazu:' },
  fr: { subject: 'Un cadeau pour vous : Muse It! — votre code de téléchargement',
    sent: '{buyer} vous a offert Muse It!',
    sentAnon: 'Quelqu’un vous a offert Muse It!',
    messageLabel: 'Son message :' },
  hi: { subject: 'आपके लिए एक उपहार: Muse It! — डाउनलोड कोड अंदर है',
    sent: '{buyer} ने आपको Muse It! उपहार में भेजा है।',
    sentAnon: 'किसी ने आपको Muse It! उपहार में भेजा है।',
    messageLabel: 'उनका संदेश:' }
};

function sendGiftCode_(buyerName, recipientEmail, recipientName, code, lang, message) {
  var t = buyerEmailText_(lang);
  var g = giftEmailText_(lang);
  var clean = cleanName_(recipientName);
  var first = clean ? clean.split(' ')[0] : '';
  var greeting = first
    ? t.hi.replace('{name}', function () { return first; }) : t.hello;
  var buyer = cleanName_(buyerName).split(' ')[0];
  var sentLine = buyer
    ? g.sent.replace('{buyer}', function () { return buyer; }) : g.sentAnon;
  var cleanMessage = cleanText_(message, 1000);
  // No code intro up here: the code itself sits below the Muse/PDF
  // links under its own localized label (codeEmailPlain_/Html_).
  var intro = sentLine + (cleanMessage
    ? '\n\n' + g.messageLabel + '\n' + cleanMessage : '');
  var extra = followText_(lang);
  var extraHtml = followHtml_(lang);
  MailApp.sendEmail({to:recipientEmail, subject:g.subject,
    body: codeEmailPlain_(greeting, intro, code, recipientEmail, lang, t, extra),
    htmlBody: codeEmailHtml_(greeting, intro, code, recipientEmail, lang, t, extraHtml)});
}

function sendPrePurchaseThanks_(name, email, editionLang, buyerLang) {
  var copyLang = normalizeEdition_(buyerLang) ||
    normalizeEdition_(editionLang) || 'en';
  var t = buyerEmailText_(copyLang);
  var clean = cleanName_(name);
  var first = clean ? clean.split(' ')[0] : '';
  var greeting = first
    ? t.hi.replace('{name}', function () { return first; }) : t.hello;
  MailApp.sendEmail(
    email,
    t.subject,
    greeting + '\n\n' + t.thanks +
    addonOfferText_(copyLang, editionLang) + '\n\n' + t.sign
  );
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Manual rendering test (Dec 28, 2026): run from editor, check Gmail
// iOS/Android/web — labeled links tappable, Muse instruction first.
// Fake code: links intentionally do not redeem/burn anything.
function testBuyerEmailRendering() {
  sendBuyerCode_('Karel', 'kbaloun@gmail.com', 'MUSEIT-TEST00-TEST00', 'ja');
}

// Render-only QA (Dec 29, 2026): builds buyer+gift plain/HTML for all
// 9 languages, sends NOTHING, returns lengths + first lines for log.
function testEmailRenderingAllLanguagesNoSend() {
  var out = {};
  ['en','ja','ko','es','pt','cs','de','fr','hi'].forEach(function (lang) {
    var t = buyerEmailText_(lang);
    var g = GIFT_EMAIL_[lang];
    var buyerPlain = codeEmailPlain_('Hi Test,', t.thanks, 'MUSEIT-TEST00-TEST00', 'test@example.com', lang, t, '');
    var buyerHtml = codeEmailHtml_('Hi Test,', t.thanks, 'MUSEIT-TEST00-TEST00', 'test@example.com', lang, t, '');
    var giftIntro = g.sent.replace('{buyer}', function () { return 'Test'; }) + '\n\n' + g.messageLabel + '\nQA <message> & test';
    var giftPlain = codeEmailPlain_(t.hello, giftIntro, 'MUSEIT-TEST00-TEST00', 'test@example.com', lang, t, '');
    var giftHtml = codeEmailHtml_(t.hello, giftIntro, 'MUSEIT-TEST00-TEST00', 'test@example.com', lang, t, '');
    out[lang] = { buyerSubject: t.subject, giftSubject: g.subject,
      buyerPlain: buyerPlain.length, buyerHtml: buyerHtml.length,
      giftPlain: giftPlain.length, giftHtml: giftHtml.length,
      giftHtmlEscaped: giftHtml.indexOf('&lt;message&gt;') !== -1 };
  });
  Logger.log(JSON.stringify(out));
  return out;
}
