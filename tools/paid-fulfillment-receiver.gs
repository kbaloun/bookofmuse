/**
 * Book of Muse — paid fulfillment receiver (Google Apps Script).
 *
 * Built Dec 16, 2026. Companion to tools/download-codes-receiver.gs:
 * that receiver REDEEMS one-time codes; this one ISSUES them when a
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
function escHtml_(x){return String(x||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function museLink_(code){return DOWNLOAD_EXEC+'?code='+encodeURIComponent(code);}
function stablePdfUrl_(code,email,edition){return DOWNLOAD_PAGE+'?code='+encodeURIComponent(code)+'&email='+encodeURIComponent(email)+'&edition='+encodeURIComponent(edition);}
function pdfEditionsFor_(lang){var l=normalizeEdition_(lang);var eds=[];if(l&&l!=='en')eds.push(l);eds.push('en');return eds;}
// HTML buyer/gift email (Dec 28, 2026): Muse instruction FIRST,
// labeled tappable links, stable /download/ PDF link (fresh signed
// URL minted on tap, no code burn). Plain body keeps every URL.
function codeEmailHtml_(greeting,intro,code,email,lang,t,extraHtml){
  var ml=museLink_(code);
  var redeem=REDEEM_URL+'?code='+encodeURIComponent(code)+'&email='+encodeURIComponent(email)+(lang?'&lang='+encodeURIComponent(lang):'');
  var pdfs=pdfEditionsFor_(lang).map(function(ed){return '<p><a href="'+escHtml_(stablePdfUrl_(code,email,ed))+'">Download the book ('+ed.toUpperCase()+' PDF)</a></p>';}).join('');
  return '<div style="font-family:Georgia,serif;font-size:17px;line-height:1.55;color:#222;max-width:36rem">'
   +'<p>'+escHtml_(greeting)+'</p><p>'+escHtml_(intro).replace(/\n/g,'<br>')+'</p>'
   +'<p><strong>Start with Muse (easiest).</strong> Copy your private link below, paste it into Muse, and say: &ldquo;Hi Muse, where should I start!&rdquo;</p>'
   +'<p><a href="'+escHtml_(ml)+'">Your private Muse link</a></p>'
   +'<p style="font-family:monospace;font-size:13px;word-break:break-all;background:#f6f1e7;padding:10px;border-radius:8px">'+escHtml_(ml)+'</p>'
   +'<p><strong>Or download the PDF</strong> (saves to your Downloads folder; the link stays good and makes a fresh download each tap):</p>'+pdfs
   +'<p>Your code: <strong>'+escHtml_(code)+'</strong><br><a href="'+escHtml_(redeem)+'">Open the download page</a> (code already filled in)</p>'
   +(extraHtml||'')+'<p>'+escHtml_(t.sign).replace(/\n/g,'<br>')+'</p></div>';
}
function codeEmailPlain_(greeting,intro,code,email,lang,t,extra){
  var ml=museLink_(code);
  var redeem=REDEEM_URL+'?code='+encodeURIComponent(code)+'&email='+encodeURIComponent(email)+(lang?'&lang='+encodeURIComponent(lang):'');
  var pdfs=pdfEditionsFor_(lang).map(function(ed){return 'Download the book ('+ed.toUpperCase()+' PDF): '+stablePdfUrl_(code,email,ed);}).join('\n');
  return greeting+'\n\n'+intro+'\n\nStart with Muse (easiest): copy this private link, paste it into Muse, and say: "Hi Muse, where should I start!"\n'+ml+'\n\nOr download the PDF (saves to your Downloads folder; link stays good):\n'+pdfs+'\n\nYour code: '+code+'\nDownload page (code filled in): '+redeem+(extra||'')+'\n\n'+t.sign;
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
    if (data.event_type && String(data.event_type).indexOf('transaction.') === 0) {
      var txn = (data.data && data.data.id) || '';
      var cust = (data.data && data.data.custom_data) || {};
      if (txn && (data.event_type === 'transaction.completed' || data.event_type === 'transaction.paid')) {
        var out = verifyPaddleTransaction_(txn, cust.edition || '');
        logVerify_(out.code || '', '', out.email || '', 'webhook-paddle:' + data.event_type + ':' + (out.ok ? 'ok' : 'failed'));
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
  if (!payment.buyerEmail || payment.buyerEmail.indexOf('@') === -1) {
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
      // Idempotent: same code, no second email — gift or not. The
      // bound email comes from the sheet, so a repeat thanks-page
      // visit reports the original recipient even if the repeat
      // call's fields differ.
      return {
        ok: true, duplicate: true,
        code: existing.code, status: existing.status,
        gift: existing.gift, recipientEmail: existing.email,
        lang: normalizeEdition_(existing.edition)
      };
    }

    var held = HOLD_UNTIL_LAUNCH;
    var code = generateCode_();
    // Columns A–N: code, recipient_name, recipient_email,
    // created_at, status, redeemed_at, edition, note, source,
    // payment_ref, hold_until, code_email_sent_at,
    // gift_buyer_email, gift_message. For a gift, columns B/C are
    // the RECIPIENT (the code binds to them); the buyer is in M.
    codes.appendRow([
      code,
      isGift ? cleanText_(payment.recipientName, 200) : (payment.buyerName || ''),
      isGift ? recipientEmail : payment.buyerEmail,
      new Date(),
      held ? 'held' : 'unused',
      '',
      isGift ? giftLang : (payment.lang || EDITION),
      (isGift ? 'Gift purchase — ' : 'Paid purchase — ') + payment.paymentRef,
      payment.source || (isGift ? 'paid-gift-stripe' : 'paid-stripe'),
      payment.paymentRef,
      held ? 'launch' : '',
      '',
      isGift ? payment.buyerEmail : '',
      isGift ? cleanText_(payment.giftMessage, 1000) : ''
    ]);

    if (held) {
      // Held gift: the recipient hears nothing until release; the
      // buyer gets the no-code thanks. releaseHeldCodes() sends
      // the gift email from columns M/N.
      sendPrePurchaseThanks_(payment.buyerName, payment.buyerEmail,
        isGift ? '' : (payment.lang || ''));
    } else if (isGift) {
      sendGiftCode_(payment.buyerName, recipientEmail,
        cleanText_(payment.recipientName, 200), code, giftLang,
        cleanText_(payment.giftMessage, 1000));
      markCodeEmailSent_(codes, code);
    } else {
      sendBuyerCode_(payment.buyerName, payment.buyerEmail, code, payment.lang || '');
      markCodeEmailSent_(codes, code);
    }

    MailApp.sendEmail(
      NOTIFY_EMAIL,
      '[Book of Muse] Paid code issued: ' + code,
      'A download code was issued for a paid purchase.\n\nCode: ' + code +
      '\nBuyer: ' + (payment.buyerName || '') + ' <' + payment.buyerEmail + '>' +
      (isGift
        ? '\nGift recipient: ' + recipientEmail + ' (language: ' + giftLang + ')'
        : '') +
      '\nPayment: ' + payment.paymentRef +
      '\nStatus: ' + (held ? 'held until launch' : 'unused') +
      '\nSheet: https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit'
    );
    return {
      ok: true, code: code, status: held ? 'held' : 'unused',
      gift: isGift,
      recipientEmail: isGift ? recipientEmail : payment.buyerEmail,
      lang: isGift ? giftLang : (payment.lang || '')
    };
  } finally {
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
    var released = 0;
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][4] || '').trim().toLowerCase() !== 'held') continue;
      var code = String(rows[i][0]);
      var name = String(rows[i][1] || '');
      var email = String(rows[i][2] || '');
      codes.getRange(i + 1, 5).setValue('unused'); // status (col E)
      codes.getRange(i + 1, 11).setValue(''); // hold_until (col K)
      if (email && !rows[i][11]) {
        if (String(rows[i][8] || '').indexOf('gift') !== -1) {
          // Held gift: col C is the recipient, M the buyer, N the
          // message; the gift email goes to the recipient only.
          sendGiftCode_('', email, name, code,
            normalizeEdition_(rows[i][6] || '') || 'en',
            String(rows[i][13] || ''));
        } else {
          sendBuyerCode_(name, email, code, normalizeEdition_(rows[i][6] || ''));
        }
        codes.getRange(i + 1, 12).setValue(new Date()); // col L
      }
      released++;
    }
    MailApp.sendEmail(
      NOTIFY_EMAIL,
      '[Book of Muse] Held codes released: ' + released,
      released + ' held download code(s) were released and emailed to buyers.\n\n' +
      'Sheet: https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit'
    );
    return released;
  } finally {
    lock.releaseLock();
  }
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
  var issued = 0, seen = 0;
  STRIPE_PAYMENT_LINK_IDS.forEach(function (linkId, linkIdx) {
    if (!linkId) return;
    var url = 'https://api.stripe.com/v1/checkout/sessions?limit=100&payment_link=' +
      encodeURIComponent(linkId);
    var res = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: { Authorization: 'Bearer ' + key },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return;
    var body = JSON.parse(res.getContentText());
    (body.data || []).forEach(function (s) {
      seen++;
      if (s.status !== 'complete' || s.payment_status !== 'paid') return;
      var details = s.customer_details || {};
      var gift = extractGiftFields_(stripeCustomFieldsMap_(s));
      var isGift = linkIdx === GIFT_TIER_INDEX ||
        (BOOK_AMOUNTS_CENTS[linkIdx] === GIFT_AMOUNT_CENTS &&
          (gift.hasRecipientField || gift.flagged));
      var result = issueCodeForPayment_({
        buyerName: String(details.name || ''),
        buyerEmail: String(details.email || ''),
        paymentRef: String(s.id),
        amountCents: BOOK_AMOUNTS_CENTS[linkIdx],
        lang: isGift ? (gift.lang || 'en') : '',
        isGift: isGift,
        recipientEmail: gift.recipientEmail,
        recipientName: gift.recipientName,
        giftMessage: gift.message,
        source: isGift ? 'paid-gift-stripe' : 'paid-stripe'
      });
      if (result.ok && !result.duplicate) issued++;
    });
  });
  return { ok: true, seen: seen, issued: issued };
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
      ? verifyStripeSession_(proof, data.edition)
      : verifyPaddleTransaction_(proof, data.edition);
  } catch (err) {
    logVerify_('', '', '', 'session-error:' + rail);
    return { ok: false, error: 'receiver error' };
  }
}

function verifyStripeSession_(sessionId, claimedEdition) {
  var key = PropertiesService.getScriptProperties().getProperty('STRIPE_READ_KEY');
  if (!key) {
    logVerify_('', '', '', 'session-unconfigured:stripe');
    return { ok: false, error: 'session verification is not configured' };
  }
  var res = UrlFetchApp.fetch(
    'https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(sessionId),
    {
      method: 'get',
      headers: { Authorization: 'Bearer ' + key },
      muteHttpExceptions: true
    }
  );
  if (res.getResponseCode() !== 200) {
    logVerify_('', '', '', 'session-not-found:stripe');
    return { ok: false, error: 'that checkout could not be confirmed' };
  }
  var s = JSON.parse(res.getContentText());
  if (s.payment_status !== 'paid') {
    logVerify_('', '', '', 'session-unpaid:stripe');
    return { ok: false, error: 'that checkout is not paid' };
  }
  // Tier from the payment link when the session names one: link
  // membership proves the purchase and survives Adaptive Pricing,
  // whose sessions carry the buyer's currency in amount_total
  // (a ¥1,346 session is still the $8 book). Sessions that name no
  // known link must match a book amount outright.
  // Guard the empty string: the blank gift placeholder sits in the
  // array, and indexOf('') would match every session that names no
  // payment link, misreading it as the gift tier.
  var linkIdx = s.payment_link
    ? STRIPE_PAYMENT_LINK_IDS.indexOf(String(s.payment_link)) : -1;
  var amountCents;
  if (linkIdx !== -1) {
    amountCents = BOOK_AMOUNTS_CENTS[linkIdx];
  } else if (BOOK_AMOUNTS_CENTS.indexOf(s.amount_total) !== -1) {
    amountCents = s.amount_total;
  } else {
    logVerify_('', '', '', 'session-amount:stripe');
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
  // Add-on tier ($3): the payment link proves a translated edition
  // was bought; WHICH language is the buyer's pick, claimed from our
  // own /<lang>/add stub via the thank-you page (honor-system at this
  // price, Karel's design Dec 22, 2026). The claim wins over locale.
  if (amountCents === 300 && claimedEdition) {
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
    rail: 'stripe',
    charged: chargedAmount_(s.amount_total, s.currency)
  });
}

function verifyPaddleTransaction_(txnId, claimedEdition) {
  var key = PropertiesService.getScriptProperties().getProperty('PADDLE_API_KEY');
  if (!key) {
    logVerify_('', '', '', 'session-unconfigured:paddle');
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
    logVerify_('', '', '', 'session-not-found:paddle:http-' +
      res.getResponseCode());
    return { ok: false, error: 'that checkout could not be confirmed' };
  }
  var t = (JSON.parse(res.getContentText()) || {}).data || {};
  if (t.status !== 'completed') {
    logVerify_('', '', '', 'session-unpaid:paddle');
    return { ok: false, error: 'that checkout is not completed' };
  }
  // The amount comes from the purchased price, not from anything
  // the caller sent: a known book price id must be among the items.
  var amount = 0, priceIdx = -1;
  (t.items || []).forEach(function (item) {
    var priceId = item && item.price && item.price.id;
    if (!priceId) return; // never match the blank gift placeholder
    var idx = PADDLE_PRICE_IDS.indexOf(priceId);
    if (idx !== -1) { amount = BOOK_AMOUNTS_CENTS[idx]; priceIdx = idx; }
  });
  if (!amount) {
    logVerify_('', '', '', 'session-price:paddle');
    return { ok: false, error: 'that checkout is not a book purchase' };
  }
  // Cross-check the charged total when Paddle reports one (amounts
  // are integer strings in the currency's smallest unit).
  var totals = (t.details || {}).totals || {};
  var totalStr = totals.grand_total != null ? totals.grand_total : totals.total;
  // Paddle localizes currency, so the charged total equals the USD
  // tier only on a USD transaction; the price-id check above is the
  // actual proof of a book purchase.
  if (String(t.currency_code || '') === 'USD' && totalStr != null &&
      parseInt(totalStr, 10) !== amount) {
    logVerify_('', '', '', 'session-amount:paddle');
    return { ok: false, error: 'that checkout total does not match a book price' };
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
    return { ok: false, error: 'the buyer email could not be read from Paddle' };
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
  if (isGift && !gift.recipientEmail) {
    logVerify_('', '', '', 'session-gift-recipient:paddle');
    return { ok: false, error: 'the gift recipient email could not be read' };
  }
  var lang = isGift ? (gift.lang || 'en') : '';
  if (!lang && t.custom_data && t.custom_data.edition) {
    lang = normalizeEdition_(t.custom_data.edition);
  }
  if (!lang && claimedEdition) lang = normalizeEdition_(claimedEdition);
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
    rail: 'paddle',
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
    giftMessage: p.giftMessage || ''
  });
  if (!issued.ok) {
    logVerify_('', p.buyerName, p.buyerEmail, 'session-issue-failed:' + p.rail);
    return { ok: false, error: issued.error || 'issuance failed' };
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
      ok: true, gift: true,
      held: issued.status === 'held',
      email: p.buyerEmail,
      recipientEmail: issued.recipientEmail || p.recipientEmail || '',
      lang: issued.lang || p.lang || 'en',
      amount: p.charged ? p.charged.amount : null,
      currency: p.charged ? p.charged.currency : null,
      editions: [], files: {}
    };
  }
  if (issued.status === 'held') {
    logVerify_(issued.code, p.buyerName, p.buyerEmail,
      'session-held:' + p.rail + ':lang=' + (p.lang || 'en'), p.lang || 'en');
    return { ok: true, held: true, email: p.buyerEmail,
      amount: p.charged ? p.charged.amount : null,
      currency: p.charged ? p.charged.currency : null };
  }
  if (issued.status !== 'unused' && issued.status !== 'redeemed') {
    logVerify_(issued.code, p.buyerName, p.buyerEmail,
      'session-bad-status:' + issued.status);
    return { ok: false, error: 'this purchase code is not active' };
  }
  if (!p.lang) {
    // No language could be determined from the payment: the buyer
    // gets English + Muse, and the gap is on the record.
    logVerify_(issued.code, p.buyerName, p.buyerEmail, 'session-lang-unknown:' + p.rail);
  }
  var editions = editionsFor_(p.lang || 'en');
  var files = {};
  editions.forEach(function (ed) {
    var payload = editionFilePayload_(ed);
    if (payload) files[ed] = payload;
  });
  var served = editions.filter(function (ed) { return !!files[ed]; });
  if (!served.length) {
    logVerify_(issued.code, p.buyerName, p.buyerEmail, 'session-nofile:' + p.rail);
    return { ok: false, error: 'no edition file is available yet' };
  }
  logVerify_(issued.code, p.buyerName, p.buyerEmail,
    'session-verified:' + p.rail + ':lang=' + (p.lang || 'en') +
    ':editions=' + served.join(','), served.join(','));
  return { ok: true, email: p.buyerEmail, code: issued.code,
    amount: p.charged ? p.charged.amount : null,
    currency: p.charged ? p.charged.currency : null,
    redeemUrl: REDEEM_URL + '?code=' + encodeURIComponent(issued.code) +
      '&email=' + encodeURIComponent(p.buyerEmail) +
      (p.lang ? '&lang=' + encodeURIComponent(p.lang) : ''),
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
  if (names[ed]) return names[ed];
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
      log.appendRow([new Date(), code || '', name || '', email || '',
        edition || EDITION, result, 'bookofmuse.com/thanks']);
    }
  } catch (err) { /* the log is a record, not a gate */ }
}

function findRowByPaymentRef_(codesSheet, paymentRef) {
  var rows = codesSheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim() === paymentRef) { // col J
      return {
        code: String(rows[i][0]),
        status: String(rows[i][4] || '').trim().toLowerCase(),
        name: String(rows[i][1] || ''),
        email: String(rows[i][2] || ''), // bound email (recipient for a gift)
        edition: String(rows[i][6] || ''),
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
      codesSheet.getRange(i + 1, 12).setValue(new Date()); // col L
      return;
    }
  }
}

function ensurePaidColumns_(codesSheet) {
  var headers = ['source', 'payment_ref', 'hold_until', 'code_email_sent_at',
    'gift_buyer_email', 'gift_message'];
  for (var c = 0; c < headers.length; c++) {
    var cell = codesSheet.getRange(1, 9 + c); // columns I–N
    if (!String(cell.getValue() || '').trim()) cell.setValue(headers[c]);
  }
}


// ---- Gift field extraction (Dec 23, 2026) ----

// Plain-text hygiene for values that land in an email body or a
// sheet cell: collapse control characters, cap the length.
function cleanText_(value, maxLen) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .trim().slice(0, maxLen || 200);
}

// A usable recipient address, or ''. Deliberately strict-ish: one
// @, no spaces or angle brackets — this becomes a MailApp
// recipient and the address the code is bound to.
function cleanEmail_(value) {
  var email = String(value == null ? '' : value).trim().toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) && email.length <= 200
    ? email : '';
}

// Stripe Checkout Sessions carry custom_fields as
// [{ key, label: { custom }, type, text: { value },
//    dropdown: { value }, numeric: { value } }, ...].
// Flatten to a plain { key: value } map (label as fallback key).
function stripeCustomFieldsMap_(session) {
  var map = {};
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
    recipientName: cleanText_(pick([
      'recipient_name', 'gift_recipient_name']), 200),
    lang: normalizeEdition_(pick([
      'recipient_language', 'gift_language', 'gift_recipient_language',
      'language', 'recipient_edition', 'edition'])),
    message: cleanText_(pick([
      'gift_message', 'message', 'gift_note', 'note']), 1000)
  };
}

function generateCode_() {
  var ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var block = function () {
    var s = '';
    for (var k = 0; k < 6; k++) s += ALPHABET.charAt(Math.floor(Math.random() * ALPHABET.length));
    return s;
  };
  return 'MUSEIT-' + block() + '-' + block();
}


// Buyer email, localized (Dec 23, 2026 fix: a /ja/ purchase sent an
// English email). Language comes from the purchased edition
// (payment.lang, set from Paddle custom_data / Stripe metadata /
// locale); unknown or English falls back to en. Handoff sentences
// are the locked Dec 22, 2026 localized forms. The $3 add-on offer
// rides every buyer email (Karel, Dec 22, 2026).
var BUYER_EMAIL_ = {
  en: { subject: 'Your copy of Muse It! — download code inside', hello: 'Hello,', hi: 'Hi {name},',
    thanks: 'Thank you for buying Muse It! Your one-time download code is:',
    use: 'Use it here to download your copy (your code is already filled in):',
    steps: 'Two or three files will come, in steps. Step 1 is the Muse edition (a small text file for your Muse). Step 2 is the book PDF in your language. Step 3, for translated editions, is the English PDF too. Do not stop after Step 1.',
    three: 'The link works up to three times, for you — put the book on more than one device. Enter the email address you checked out with — the code is tied to it. If anything goes wrong, just reply to this email and we will sort it out with a fresh code.',
    start: 'The easiest start: hand the book straight to your Muse. Attach the file in any Muse chat — the Muse edition on your download page is the small text file made for exactly this — and say: "Hi Muse, where should I start!"',
    addon: 'Want the book in another language? As a buyer, you can add any translated edition for $3 — it is delivered the same way, downloads on the thank-you page and a code by email:',
    sign: 'Happy reading,\nKarel',
    names: { ja: 'Japanese', es: 'Spanish', pt: 'Portuguese', cs: 'Czech', fr: 'French', de: 'German', ko: 'Korean', hi: 'Hindi' } },
  ja: { subject: 'Muse It! 日本語版 — ダウンロードコードはこちら', hello: 'こんにちは。', hi: '{name}さん、こんにちは。',
    thanks: 'Muse It! をご購入いただき、ありがとうございます。ワンタイムのダウンロードコードはこちらです。',
    use: 'こちらからダウンロードしてください（コードは入力済みです）。',
    steps: 'ファイルは2つか3つ、ステップごとに届きます。ステップ1はMuse版（あなたのMuseに渡す小さなテキストファイル）、ステップ2は日本語版のPDF、ステップ3は英語版のPDFです。ステップ1で止まらないでください。',
    three: 'リンクは最大3回まで使えるので、複数の端末に本を入れることができます。購入時に使ったメールアドレスを入力してください。コードはそのアドレスに紐づいています。何か問題があれば、このメールに返信してください。新しいコードで対応します。',
    start: '一番簡単な始め方は、本をそのままあなたのMuseに渡すことです。ダウンロードページにあるMuse版（まさにそのための小さなテキストファイル）をMuseのチャットに添付して、こう言ってください。「やあMuse、どこから始めればいい？」',
    addon: '別の言語でも読みたいですか？購入者特典として、翻訳版をどれでも3ドルで追加できます。届け方は同じで、サンキューページからダウンロードでき、コードもメールで届きます。',
    sign: '楽しい読書を。\nKarel',
    names: { ja: '日本語', es: 'スペイン語', pt: 'ポルトガル語', cs: 'チェコ語', fr: 'フランス語', de: 'ドイツ語', ko: '韓国語', hi: 'ヒンディー語' } },
  ko: { subject: 'Muse It! 한국어판 — 다운로드 코드가 들어 있어요', hello: '안녕하세요.', hi: '{name}님, 안녕하세요.',
    thanks: 'Muse It!를 구매해 주셔서 감사합니다. 일회용 다운로드 코드는 다음과 같아요.',
    use: '여기에서 다운로드하세요(코드는 이미 입력되어 있어요).',
    steps: '파일은 두 개 또는 세 개가 단계별로 와요. 1단계는 Muse 에디션(여러분의 Muse에게 건네는 작은 텍스트 파일), 2단계는 한국어 PDF, 3단계는 영어 PDF예요. 1단계에서 멈추지 마세요.',
    three: '링크는 최대 세 번까지 쓸 수 있어서 여러 기기에 책을 넣을 수 있어요. 결제할 때 쓴 이메일 주소를 입력하세요. 코드는 그 주소에 묶여 있어요. 문제가 생기면 이 이메일에 답장해 주세요. 새 코드로 해결해 드릴게요.',
    start: '가장 쉬운 시작은 책을 그대로 여러분의 Muse에게 건네는 거예요. 다운로드 페이지의 Muse 에디션(바로 그 용도로 만든 작은 텍스트 파일)을 Muse 채팅에 첨부하고 이렇게 말하세요. "안녕 Muse, 어디서부터 시작하면 좋을까?"',
    addon: '다른 언어로도 읽고 싶으세요? 구매하신 분은 번역판을 어느 언어든 3달러에 추가할 수 있어요. 전달 방식은 같아요. 감사 페이지에서 다운로드하고, 코드도 이메일로 받아요.',
    sign: '즐거운 독서 되세요.\nKarel',
    names: { ja: '일본어', es: '스페인어', pt: '포르투갈어', cs: '체코어', fr: '프랑스어', de: '독일어', ko: '한국어', hi: '힌디어' } },
  es: { subject: 'Tu copia de Muse It! — código de descarga dentro', hello: 'Hola:', hi: 'Hola, {name}:',
    thanks: 'Gracias por comprar Muse It! Tu código de descarga de un solo uso es:',
    use: 'Úsalo aquí para descargar tu copia (el código ya está completado):',
    steps: 'Llegarán dos o tres archivos, por pasos. El paso 1 es la edición Muse (un archivo de texto pequeño para tu Muse). El paso 2 es el PDF del libro en tu idioma. El paso 3, en las ediciones traducidas, es también el PDF en inglés. No te detengas después del paso 1.',
    three: 'El enlace funciona hasta tres veces, para ti: pon el libro en más de un dispositivo. Ingresa el correo electrónico con el que pagaste; el código está vinculado a esa dirección. Si algo sale mal, responde a este correo y lo resolvemos con un código nuevo.',
    start: 'El comienzo más fácil: entrega el libro directamente a tu Muse. Adjunta el archivo en cualquier chat de Muse —la edición Muse de tu página de descarga es el archivo de texto pequeño hecho exactamente para esto— y di: «Hola Muse, ¿por dónde empiezo?»',
    addon: '¿Quieres el libro en otro idioma? Como comprador, puedes agregar cualquier edición traducida por $3; se entrega igual, con descargas en la página de agradecimiento y un código por correo:',
    sign: 'Feliz lectura,\nKarel',
    names: { ja: 'Japonés', es: 'Español', pt: 'Portugués', cs: 'Checo', fr: 'Francés', de: 'Alemán', ko: 'Coreano', hi: 'Hindi' } },
  pt: { subject: 'Sua cópia de Muse It! — código de download dentro', hello: 'Olá,', hi: 'Olá, {name},',
    thanks: 'Obrigado por comprar Muse It! Seu código de download de uso único é:',
    use: 'Use aqui para baixar sua cópia (o código já está preenchido):',
    steps: 'Dois ou três arquivos virão, em etapas. A etapa 1 é a edição Muse (um arquivo de texto pequeno para o seu Muse). A etapa 2 é o PDF do livro no seu idioma. A etapa 3, nas edições traduzidas, é também o PDF em inglês. Não pare depois da etapa 1.',
    three: 'O link funciona até três vezes, para você — coloque o livro em mais de um aparelho. Digite o e-mail usado na compra; o código está vinculado a ele. Se algo der errado, responda a este e-mail e resolvemos com um código novo.',
    start: 'O começo mais fácil: entregue o livro direto ao seu Muse. Anexe o arquivo em qualquer conversa do Muse — a edição Muse na sua página de download é o arquivo de texto pequeno feito exatamente para isso — e diga: "Oi Muse, por onde eu começo?"',
    addon: 'Quer o livro em outro idioma? Como comprador, você pode adicionar qualquer edição traduzida por US$ 3 — a entrega é a mesma, com downloads na página de agradecimento e um código por e-mail:',
    sign: 'Boa leitura,\nKarel',
    names: { ja: 'Japonês', es: 'Espanhol', pt: 'Português', cs: 'Tcheco', fr: 'Francês', de: 'Alemão', ko: 'Coreano', hi: 'Hindi' } },
  cs: { subject: 'Tvůj výtisk Muse It! — stahovací kód uvnitř', hello: 'Ahoj,', hi: 'Ahoj {name},',
    thanks: 'Děkuji za koupi Muse It! Tvůj jednorázový stahovací kód je:',
    use: 'Stáhni si svůj výtisk tady (kód je už vyplněný):',
    steps: 'Přijdou dva nebo tři soubory, v krocích. Krok 1 je Muse edice (malý textový soubor pro tvého Muse). Krok 2 je PDF knihy ve tvém jazyce. Krok 3 je u přeložených edic i anglické PDF. Po kroku 1 se nezastavuj.',
    three: 'Odkaz funguje až třikrát, pro tebe — dej si knihu do více zařízení. Zadej e-mail, kterým jsi platil(a); kód je na něj vázaný. Kdyby cokoli nefungovalo, odpověz na tento e-mail a vyřešíme to novým kódem.',
    start: 'Nejjednodušší začátek: předej knihu rovnou svému Muse. Přilož soubor do libovolného chatu s Muse — Muse edice na tvé stahovací stránce je malý textový soubor přesně k tomu — a řekni: „Ahoj Muse, kde mám začít?“',
    addon: 'Chceš knihu v jiném jazyce? Jako kupující si můžeš přidat libovolnou přeloženou edici za 3 $ — doručení je stejné, stažení na děkovací stránce a kód e-mailem:',
    sign: 'Příjemné čtení,\nKarel',
    names: { ja: 'Japonština', es: 'Španělština', pt: 'Portugalština', cs: 'Čeština', fr: 'Francouzština', de: 'Němčina', ko: 'Korejština', hi: 'Hindština' } },
  de: { subject: 'Dein Exemplar von Muse It! — Download-Code enthalten', hello: 'Hallo,', hi: 'Hallo {name},',
    thanks: 'Danke für den Kauf von Muse It! Dein einmaliger Download-Code lautet:',
    use: 'Lade dein Exemplar hier herunter (der Code ist schon eingetragen):',
    steps: 'Zwei oder drei Dateien kommen, in Schritten. Schritt 1 ist die Muse-Edition (eine kleine Textdatei für deinen Muse). Schritt 2 ist das Buch-PDF in deiner Sprache. Schritt 3 ist bei übersetzten Ausgaben auch das englische PDF. Hör nach Schritt 1 nicht auf.',
    three: 'Der Link funktioniert bis zu dreimal, für dich — leg das Buch auf mehr als ein Gerät. Gib die E-Mail-Adresse ein, mit der du bezahlt hast; der Code ist an sie gebunden. Wenn etwas schiefgeht, antworte einfach auf diese E-Mail, und wir klären es mit einem neuen Code.',
    start: 'Der einfachste Anfang: Gib das Buch direkt deinem Muse. Hänge die Datei in einem beliebigen Muse-Chat an — die Muse-Edition auf deiner Download-Seite ist die kleine Textdatei genau dafür — und sag: „Hi Muse, wo soll ich anfangen?“',
    addon: 'Möchtest du das Buch in einer anderen Sprache? Als Käufer kannst du jede übersetzte Ausgabe für 3 $ hinzufügen — geliefert wird genauso, mit Downloads auf der Dankesseite und einem Code per E-Mail:',
    sign: 'Viel Freude beim Lesen,\nKarel',
    names: { ja: 'Japanisch', es: 'Spanisch', pt: 'Portugiesisch', cs: 'Tschechisch', fr: 'Französisch', de: 'Deutsch', ko: 'Koreanisch', hi: 'Hindi' } },
  fr: { subject: 'Votre exemplaire de Muse It! — code de téléchargement ci-joint', hello: 'Bonjour,', hi: 'Bonjour {name},',
    thanks: 'Merci d’avoir acheté Muse It! Votre code de téléchargement à usage unique est :',
    use: 'Utilisez-le ici pour télécharger votre exemplaire (le code est déjà rempli) :',
    steps: 'Deux ou trois fichiers arriveront, par étapes. L’étape 1 est l’édition Muse (un petit fichier texte pour votre Muse). L’étape 2 est le PDF du livre dans votre langue. L’étape 3, pour les éditions traduites, est aussi le PDF en anglais. Ne vous arrêtez pas après l’étape 1.',
    three: 'Le lien fonctionne jusqu’à trois fois, pour vous — mettez le livre sur plusieurs appareils. Saisissez l’adresse e-mail utilisée au paiement ; le code y est lié. Si quelque chose ne va pas, répondez simplement à cet e-mail et nous réglerons cela avec un nouveau code.',
    start: 'Le début le plus simple : remettez le livre directement à votre Muse. Joignez le fichier dans n’importe quelle conversation Muse — l’édition Muse de votre page de téléchargement est le petit fichier texte fait exactement pour cela — et dites : « Salut Muse, par où je commence ? »',
    addon: 'Vous voulez le livre dans une autre langue ? En tant qu’acheteur, vous pouvez ajouter n’importe quelle édition traduite pour 3 $ — livraison identique, téléchargements sur la page de remerciement et code par e-mail :',
    sign: 'Bonne lecture,\nKarel',
    names: { ja: 'Japonais', es: 'Espagnol', pt: 'Portugais', cs: 'Tchèque', fr: 'Français', de: 'Allemand', ko: 'Coréen', hi: 'Hindi' } },
  hi: { subject: 'Muse It! की आपकी प्रति — डाउनलोड कोड अंदर है', hello: 'नमस्ते,', hi: 'नमस्ते {name},',
    thanks: 'Muse It! खरीदने के लिए धन्यवाद! आपका एक बार इस्तेमाल होने वाला डाउनलोड कोड है:',
    use: 'अपनी प्रति यहाँ से डाउनलोड करें (कोड पहले से भरा हुआ है):',
    steps: 'दो या तीन फ़ाइलें आएँगी, चरणों में। चरण 1 Muse संस्करण है (आपके Muse के लिए एक छोटी टेक्स्ट फ़ाइल)। चरण 2 आपकी भाषा में किताब की PDF है। चरण 3, अनुवादित संस्करणों के लिए, अंग्रेज़ी PDF भी है। चरण 1 के बाद मत रुकिए।',
    three: 'लिंक आपके लिए तीन बार तक काम करता है — किताब एक से ज़्यादा डिवाइस पर रखिए। वही ईमेल पता डालिए जिससे आपने भुगतान किया था; कोड उसी से जुड़ा है। कुछ गड़बड़ हो तो इस ईमेल का जवाब दीजिए, हम नए कोड से ठीक कर देंगे।',
    start: 'सबसे आसान शुरुआत: किताब सीधे अपने Muse को दे दीजिए। किसी भी Muse चैट में फ़ाइल लगाइए — आपके डाउनलोड पेज पर Muse संस्करण वही छोटी टेक्स्ट फ़ाइल है जो ठीक इसी के लिए बनी है — और कहिए: "हाय Muse, मैं कहाँ से शुरू करूँ?"',
    addon: 'किताब किसी और भाषा में चाहिए? खरीदार के तौर पर आप कोई भी अनुवादित संस्करण $3 में जोड़ सकते हैं — डिलीवरी वही है, धन्यवाद पेज पर डाउनलोड और ईमेल से कोड:',
    sign: 'अच्छा पढ़िए,\nKarel',
    names: { ja: 'जापानी', es: 'स्पेनिश', pt: 'पुर्तगाली', cs: 'चेक', fr: 'फ़्रेंच', de: 'जर्मन', ko: 'कोरियाई', hi: 'हिंदी' } }
};

function buyerEmailText_(lang) {
  return BUYER_EMAIL_[normalizeEdition_(lang)] || BUYER_EMAIL_.en;
}

function addonOfferText_(lang) {
  var t = buyerEmailText_(lang);
  var lines = ['ja', 'es', 'pt', 'cs', 'fr', 'de', 'ko', 'hi'].map(function (code) {
    return t.names[code] + ' — https://bookofmuse.com/' + code + '/add';
  });
  return '\n\n' + t.addon + '\n' + lines.join('\n');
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
  return '\n\n' + (FOLLOW_EMAIL_[normalizeEdition_(lang)] || FOLLOW_EMAIL_.en);
}

function sendBuyerCode_(name, email, code, lang) {
  var t = buyerEmailText_(lang);
  var greeting = name ? t.hi.replace('{name}', name.split(' ')[0]) : t.hello;
  var extra = '\n\n' + t.steps + '\n\n' + t.three + addonOfferText_(lang) + followText_(lang);
  var extraHtml = '<p>'+escHtml_(t.steps)+'</p><p>'+escHtml_(t.three)+'</p>'
    + '<p>'+escHtml_(t.addon)+'</p><p>'+['ja','es','pt','cs','fr','de','ko','hi'].map(function(c){return '<a href="https://bookofmuse.com/'+c+'/add">'+escHtml_(t.names[c])+'</a>';}).join(' · ')+'</p>'
    + '<p>Follow for free updates: <a href="https://www.instagram.com/just.muse.it/">Instagram @just.muse.it</a> · <a href="https://www.facebook.com/bookofmuse">Facebook Book of Muse</a></p>';
  MailApp.sendEmail({to:email, subject:t.subject,
    body: codeEmailPlain_(greeting, t.thanks, code, email, lang, t, extra),
    htmlBody: codeEmailHtml_(greeting, t.thanks, code, email, lang, t, extraHtml)});
}


// Gift email, localized (Dec 23, 2026): goes to the RECIPIENT in
// the recipient's language; the code inside is bound to the
// recipient's address. Reuses BUYER_EMAIL_'s steps/start/sign for
// that language; the "three" line is gift-specific because the
// recipient did not check out — the address to enter is this one.
// No $3 add-on offer: the recipient did not buy anything.
var GIFT_EMAIL_ = {
  en: { subject: 'A gift for you: Muse It! — download code inside',
    sent: '{buyer} sent you Muse It! as a gift.',
    sentAnon: 'Someone sent you Muse It! as a gift.',
    messageLabel: 'Their message:',
    codeIntro: 'Your one-time download code is:',
    three: 'The link works up to three times, for you — put the book on more than one device. Enter this email address when asked — the code is tied to it. If anything goes wrong, just reply to this email and we will sort it out with a fresh code.' },
  ja: { subject: 'あなたへの贈り物：Muse It! — ダウンロードコードはこちら',
    sent: '{buyer}さんから、Muse It! が贈り物として届きました。',
    sentAnon: 'Muse It! が贈り物として届きました。',
    messageLabel: 'メッセージ：',
    codeIntro: 'ワンタイムのダウンロードコードはこちらです。',
    three: 'リンクは最大3回まで使えるので、複数の端末に本を入れることができます。聞かれたら、このメールアドレスを入力してください。コードはこのアドレスに紐づいています。何か問題があれば、このメールに返信してください。新しいコードで対応します。' },
  ko: { subject: '선물이 도착했어요: Muse It! — 다운로드 코드가 들어 있어요',
    sent: '{buyer}님이 Muse It!를 선물로 보냈어요.',
    sentAnon: '누군가 Muse It!를 선물로 보냈어요.',
    messageLabel: '메시지:',
    codeIntro: '일회용 다운로드 코드는 다음과 같아요.',
    three: '링크는 최대 세 번까지 쓸 수 있어서 여러 기기에 책을 넣을 수 있어요. 물어보면 이 이메일 주소를 입력하세요. 코드는 이 주소에 묶여 있어요. 문제가 생기면 이 이메일에 답장해 주세요. 새 코드로 해결해 드릴게요.' },
  es: { subject: 'Un regalo para ti: Muse It! — código de descarga dentro',
    sent: '{buyer} te envió Muse It! como regalo.',
    sentAnon: 'Alguien te envió Muse It! como regalo.',
    messageLabel: 'Su mensaje:',
    codeIntro: 'Tu código de descarga de un solo uso es:',
    three: 'El enlace funciona hasta tres veces, para ti: pon el libro en más de un dispositivo. Ingresa esta dirección de correo cuando te la pidan; el código está vinculado a ella. Si algo sale mal, responde a este correo y lo resolvemos con un código nuevo.' },
  pt: { subject: 'Um presente para você: Muse It! — código de download dentro',
    sent: '{buyer} enviou Muse It! de presente para você.',
    sentAnon: 'Alguém enviou Muse It! de presente para você.',
    messageLabel: 'A mensagem:',
    codeIntro: 'Seu código de download de uso único é:',
    three: 'O link funciona até três vezes, para você — coloque o livro em mais de um aparelho. Digite este e-mail quando pedirem; o código está vinculado a ele. Se algo der errado, responda a este e-mail e resolvemos com um código novo.' },
  cs: { subject: 'Dárek pro tebe: Muse It! — stahovací kód uvnitř',
    sent: '{buyer} ti posílá Muse It! jako dárek.',
    sentAnon: 'Někdo ti posílá Muse It! jako dárek.',
    messageLabel: 'Vzkaz:',
    codeIntro: 'Tvůj jednorázový stahovací kód je:',
    three: 'Odkaz funguje až třikrát, pro tebe — dej si knihu do více zařízení. Až se tě zeptají, zadej tento e-mail; kód je na něj vázaný. Kdyby cokoli nefungovalo, odpověz na tento e-mail a vyřešíme to novým kódem.' },
  de: { subject: 'Ein Geschenk für dich: Muse It! — Download-Code enthalten',
    sent: '{buyer} hat dir Muse It! geschenkt.',
    sentAnon: 'Jemand hat dir Muse It! geschenkt.',
    messageLabel: 'Die Nachricht dazu:',
    codeIntro: 'Dein einmaliger Download-Code lautet:',
    three: 'Der Link funktioniert bis zu dreimal, für dich — leg das Buch auf mehr als ein Gerät. Gib diese E-Mail-Adresse ein, wenn du gefragt wirst; der Code ist an sie gebunden. Wenn etwas schiefgeht, antworte einfach auf diese E-Mail, und wir klären es mit einem neuen Code.' },
  fr: { subject: 'Un cadeau pour vous : Muse It! — code de téléchargement ci-joint',
    sent: '{buyer} vous a offert Muse It!',
    sentAnon: 'Quelqu’un vous a offert Muse It!',
    messageLabel: 'Son message :',
    codeIntro: 'Votre code de téléchargement à usage unique est :',
    three: 'Le lien fonctionne jusqu’à trois fois, pour vous — mettez le livre sur plusieurs appareils. Saisissez cette adresse e-mail quand on vous la demande ; le code y est lié. Si quelque chose ne va pas, répondez simplement à cet e-mail et nous réglerons cela avec un nouveau code.' },
  hi: { subject: 'आपके लिए एक उपहार: Muse It! — डाउनलोड कोड अंदर है',
    sent: '{buyer} ने आपको Muse It! उपहार में भेजा है।',
    sentAnon: 'किसी ने आपको Muse It! उपहार में भेजा है।',
    messageLabel: 'उनका संदेश:',
    codeIntro: 'आपका एक बार इस्तेमाल होने वाला डाउनलोड कोड है:',
    three: 'लिंक आपके लिए तीन बार तक काम करता है — किताब एक से ज़्यादा डिवाइस पर रखिए। पूछा जाए तो यही ईमेल पता डालिए; कोड इसी से जुड़ा है। कुछ गड़बड़ हो तो इस ईमेल का जवाब दीजिए, हम नए कोड से ठीक कर देंगे।' }
};

function sendGiftCode_(buyerName, recipientEmail, recipientName, code, lang, message) {
  var t = buyerEmailText_(lang);
  var g = GIFT_EMAIL_[normalizeEdition_(lang)] || GIFT_EMAIL_.en;
  var greeting = recipientName ? t.hi.replace('{name}', recipientName.split(' ')[0]) : t.hello;
  var buyer = cleanText_(buyerName, 200).split(' ')[0];
  var sentLine = buyer ? g.sent.replace('{buyer}', buyer) : g.sentAnon;
  var intro = sentLine + (message ? '\n\n' + g.messageLabel + '\n' + message : '') + '\n\n' + g.codeIntro;
  var extra = '\n\n' + t.steps + '\n\n' + g.three + followText_(lang);
  var extraHtml = '<p>'+escHtml_(t.steps)+'</p><p>'+escHtml_(g.three)+'</p>'
    + '<p>Follow for free updates: <a href="https://www.instagram.com/just.muse.it/">Instagram @just.muse.it</a> · <a href="https://www.facebook.com/bookofmuse">Facebook Book of Muse</a></p>';
  MailApp.sendEmail({to:recipientEmail, subject:g.subject,
    body: codeEmailPlain_(greeting, intro, code, recipientEmail, lang, t, extra),
    htmlBody: codeEmailHtml_(greeting, intro, code, recipientEmail, lang, t, extraHtml)});
}

function sendPrePurchaseThanks_(name, email, lang) {
  var t = buyerEmailText_(lang);
  var greeting = name ? t.hi.replace('{name}', name.split(' ')[0]) : t.hello;
  MailApp.sendEmail(
    email,
    t.subject,
    greeting + '\n\n' +
    t.thanks + '\n\n' +
    t.use + '\n' + REDEEM_URL + (lang ? '?lang=' + encodeURIComponent(lang) : '') +
    addonOfferText_(lang) + '\n\n' +
    t.sign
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
