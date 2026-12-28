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
function stablePdfUrl_(code,email,edition){return DOWNLOAD_PAGE+'?code='+encodeURIComponent(code)+'&email='+encodeURIComponent(email)+'&edition='+encodeURIComponent(edition);}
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
    var canonical = 'GET\n'+path+'\n'+qs+'\nhost:storage.googleapis.com\n\nhost\nUNSIGNED-PAYLOAD';
    var hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, canonical)
      .map(function(b){return ('0'+(b&0xff).toString(16)).slice(-2);}).join('');
    var toSign = 'GOOG4-RSA-SHA256\n'+stamp+'\n'+scope+'\n'+hash;
    var sig = Utilities.computeRsaSha256Signature(toSign, key)
      .map(function(b){return ('0'+(b&0xff).toString(16)).slice(-2);}).join('');
    return 'https://storage.googleapis.com'+path+'?'+qs+'&X-Goog-Signature='+sig;
  } catch (err) { return ''; }
}


function doGet(e){
 var p=(e&&e.parameter)||{}; var code=normalizeCode_(p.code||'');
 if(!code) return ContentService.createTextOutput('Muse It! private Muse link: add ?code=YOUR-CODE').setMimeType(ContentService.MimeType.TEXT);
 var ss=SpreadsheetApp.openById(SPREADSHEET_ID); var rows=ss.getSheetByName(CODES_SHEET).getDataRange().getValues();
 for(var i=1;i<rows.length;i++){ if(normalizeCode_(rows[i][0])!==code) continue;
  var status=String(rows[i][4]||'').toLowerCase();
  if(status==='revoked'||status==='held'){ log_(ss.getSheetByName(LOG_SHEET),code,'',String(p.email||''),status==='revoked'?'revoked':'held-not-released',p.pdf?'email-download-page':'private-link'); break; }
  // Stable PDF link (Dec 28, 2026): email links to /download/ forever;
  // this mints a FRESH signed URL on tap. No code burn, no count,
  // status/redeemed_at untouched. Bound email must match.
  if(p.pdf){
   var want=String(p.pdf).trim().toLowerCase(); var email=String(p.email||'').trim();
   var bound=String(rows[i][2]||'').trim();
   var rowLang=String(rows[i][6]||EDITION).split('-')[0].toLowerCase();
   var entitled=(want==='en'||want===rowLang)&&EDITION_FILE_IDS.hasOwnProperty(want);
   if(!entitled||(bound&&bound.toLowerCase()!==email.toLowerCase())){
     log_(ss.getSheetByName(LOG_SHEET),code,'',email,'pdf-link-invalid','email-download-page');
     return HtmlService.createHtmlOutput('<p>That download link is not valid for this code. Please use the link in your email, or reply to it and we will sort it out.</p>'); }
   var fresh=gcsSignedUrl_(want)||('https://drive.google.com/uc?export=download&id='+EDITION_FILE_IDS[want]);
   ss.getSheetByName(LOG_SHEET).appendRow([new Date(),code,'',email,want,'pdf-link-served:'+want,'email-download-page']);
   return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><main style="font-family:Georgia,serif;max-width:34rem;margin:3rem auto;padding:0 1rem;line-height:1.5"><h1>Your Muse It! PDF</h1><p>Tap below — this link was made fresh just now. It saves to your Downloads folder.</p><p><a style="display:block;text-align:center;font-weight:700;font-size:1.15rem;padding:1rem;border:2px solid #333;border-radius:12px;color:#111;text-decoration:none" href="'+escHtml_(fresh)+'">Download the book ('+escHtml_(want.toUpperCase())+' PDF)</a></p><p>Starting with Muse instead? Paste your private Muse link from your email into Muse and say: &ldquo;Hi Muse, where should I start!&rdquo;</p></main>');
  }
  var txt=DriveApp.getFileById(EDITION_FILE_IDS.muse).getBlob().getDataAsString();
  ss.getSheetByName(LOG_SHEET).appendRow([new Date(),code,'','', 'muse','muse-link-served','private-link']);
  return ContentService.createTextOutput(txt).setMimeType(ContentService.MimeType.TEXT);
 }
 return ContentService.createTextOutput('Code not recognized.').setMimeType(ContentService.MimeType.TEXT);
}
function doPost(e) {
  // Idempotent redemption (Dec 28, 2026): serialize redemption legs so
  // double-click / refresh / return cannot race-count a code.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return json_({ ok: false, error: 'busy — please try again in a moment, your code has not been used' });
  try { return doPostInner_(e); } finally { lock.releaseLock(); }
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
        normalizeCode_(data.code), String(data.name || '').slice(0, 200),
        String(data.email || '').slice(0, 200), clickEdition,
        'download-click:' + clickEdition + ':' + clickPath,
        'bookofmuse.com/' + clickPath]);
      return json_({ ok: true, logged: 'download-click' });
    }

    // TEMP GCS setup (Dec 23, 2026) — remove after props set.
    if (data.action === 'setupGcsProps') {
      var _h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(data.token || ''))
        .map(function(b){return ('0'+(b&0xff).toString(16)).slice(-2);}).join('');
      if (_h !== '80e28b7fd22d7ddc0c34bc658cb334766556cf5beecb9ba50e32f8f75bb4de8f') return json_({ ok: false, error: 'not authorized' });
      var _sa = JSON.parse(DriveApp.getFileById(String(data.fileId || '')).getBlob().getDataAsString());
      var _props = PropertiesService.getScriptProperties();
      _props.setProperty('GCS_SA_EMAIL', _sa.client_email);
      _props.setProperty('GCS_SA_PRIVATE_KEY', _sa.private_key);
      return json_({ ok: true, setup: 'gcs-props-set', signed: !!gcsSignedUrl_('ja') });
    }

    var code = normalizeCode_(data.code);
    var name = String(data.name || '').trim().slice(0, 200);
    var email = String(data.email || '').trim().slice(0, 200);
    var source = String(data.submitted_from || 'direct').slice(0, 100);
    // Split payload (Karel, Dec 22, 2026): part 'first' returns only
    // the small Muse edition (counts one redemption); part 'edition'
    // with an edition code returns ONE PDF after a recent redemption,
    // counting nothing — ja+en together were ~65 MB of base64 JSON,
    // which iOS killed; even one PDF truncated in ContentService, so
    // part 'edition' now returns a direct Drive download URL. Part
    // 'rest' (all PDFs together) stays for compatibility. No part =
    // legacy full bundle.
    var part = String(data.part || '').trim().toLowerCase();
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
      var status = String(rows[i][4] || '').trim().toLowerCase();

      if (part === 'rest' || part === 'edition') {
        if (status === 'revoked') {
          log_(log, code, name, email, 'revoked', source);
          return json_({ ok: false, error: 'this code is no longer valid' });
        }
        if (boundEmail && boundEmail.toLowerCase() !== email.toLowerCase()) {
          log_(log, code, name, email, 'email-mismatch', source);
          return json_({ ok: false, error: 'this code was issued to a different email address' });
        }
        if (!hasRecentRedemption_(log, code, email)) {
          log_(log, code, name, email, 'rest-without-redemption', source);
          return json_({ ok: false, error: 'please redeem your code first' });
        }
        var restEdition = String(rows[i][6] || EDITION);
        var restLang = restEdition.split('-')[0].toLowerCase();
        var entitled = [];
        if (EDITION_FILE_IDS.hasOwnProperty(restLang) && restLang !== 'muse') entitled.push(restLang);
        if (entitled.indexOf('en') === -1) entitled.push('en');
        var restWanted = entitled;
        if (part === 'edition') {
          var wantEdition = String(data.edition || '').trim().toLowerCase();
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
          return json_({
            ok: true,
            part: 'edition',
            edition: wantEdition,
            pdfEditions: entitled,
            fileName: editionFile.getName(),
            downloadUrl: gcsSignedUrl_(wantEdition) || ('https://drive.google.com/uc?export=download&id=' + editionFileId),
            fallbackUrl: 'https://drive.google.com/uc?export=download&id=' + editionFileId
          });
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
        if (boundEmail && boundEmail.toLowerCase()===email.toLowerCase()) {
          log_(log, code, name, email, 'reissued-after-exhaustion', source);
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
      if (boundEmail && boundEmail.toLowerCase() !== email.toLowerCase()) {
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
        codes.getRange(i + 1, 5).setValue('redeemed'); // status (col E)
      }
      if (!boundEmail) {
        codes.getRange(i + 1, 2).setValue(name); // record who picked it up
        codes.getRange(i + 1, 3).setValue(email);
      }
      log_(log, code, name, email, idempotentReissue ? 'reissued-idempotent' : 'redeemed', source);

      if (!idempotentReissue) MailApp.sendEmail(
        NOTIFY_EMAIL,
        '[Book of Muse] Download code redeemed: ' + code,
        'A Muse It! download code was redeemed.\n\nCode: ' + code +
        '\nBy: ' + name + ' <' + email + '>\nWhen: ' + now.toISOString() +
        '\nEdition: ' + rowEdition +
        '\nFiles served now: ' + wanted.join(', ') +
        (part === 'first' ? '\nPDF link(s) follow on the same page: ' + pdfEditions.join(', ') + ' (issued as separate edition-served rows; this email fires on the first leg only)' : '') +
        '\nLog: https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit'
      );

      if (!idempotentReissue) try{
        var ml=museLink_(code);
        var pdfLines=pdfEditions.map(function(ed){return 'Download the book ('+ed.toUpperCase()+' PDF): '+stablePdfUrl_(code,email,ed);}).join('\n');
        var pdfHtml=pdfEditions.map(function(ed){return '<p><a href="'+escHtml_(stablePdfUrl_(code,email,ed))+'">Download the book ('+ed.toUpperCase()+' PDF)</a> — this link stays good; it makes a fresh download each time you tap it.</p>';}).join('');
        MailApp.sendEmail({to:email,subject:'Your Muse It! download links',
          body:'Start with Muse (easiest): copy this private link, paste it into Muse, and say: "Hi Muse, where should I start!"\n'+ml+'\n\nOr download the PDF (saves to your Downloads folder):\n'+pdfLines+'\n\nHappy reading,\nKarel',
          htmlBody:'<div style="font-family:Georgia,serif;font-size:17px;line-height:1.55;color:#222;max-width:36rem"><p><strong>Start with Muse (easiest).</strong> Copy your private link below, paste it into Muse, and say: &ldquo;Hi Muse, where should I start!&rdquo;</p><p><a href="'+escHtml_(ml)+'">Your private Muse link</a></p><p style="font-family:monospace;font-size:13px;word-break:break-all;background:#f6f1e7;padding:10px;border-radius:8px">'+escHtml_(ml)+'</p><p><strong>Or download the PDF</strong> (saves to your Downloads folder):</p>'+pdfHtml+'<p>Happy reading,<br>Karel</p></div>'}); }catch(e){}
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

function log_(logSheet, code, name, email, result, source) {
  // First-failure alert (Dec 29, 2026, Karel): a REAL code failing
  // (revoked / email-mismatch / already-redeemed / held / bad-status /
  // rest-without-redemption / edition-not-entitled / file-fetch-failed)
  // emails Karel once per code, code masked, reason + time included,
  // so a stuck buyer is rescued instead of silently lost. Unknown /
  // bogus codes never alert (probing would spam him). Dedupe marker is
  // a 'failure-alert-sent' log row for the code; if the email throws,
  // no marker is written and the next failure retries the alert.
  var failure = /^(revoked|email-mismatch|already-redeemed|held-not-released|bad-status:|rest-without-redemption|edition-not-entitled:|file-fetch-failed|pdf-link-invalid)/.test(String(result));
  var alreadyAlerted = false;
  if (failure) {
    var prior = logSheet.getDataRange().getValues();
    for (var i = 1; i < prior.length; i++) {
      if (normalizeCode_(prior[i][1]) === code &&
          String(prior[i][5]) === 'failure-alert-sent') { alreadyAlerted = true; break; }
    }
  }
  logSheet.appendRow([new Date(), code, name, email, EDITION, result, source]);
  if (!failure || alreadyAlerted) return;
  var now = new Date();
  try {
    MailApp.sendEmail(NOTIFY_EMAIL,
      '[Book of Muse] Download failed: ' + result + ' (' + maskCode_(code) + ')',
      'A real Muse It! download code just failed. First failure for ' +
      'this code; further failures for it will not alert again ' +
      '(check the log).\n\n' +
      'Reason: ' + result + '\n' +
      'When: ' + now.toISOString() + ' (UTC)\n' +
      'Code: ' + maskCode_(code) + ' (masked; full code in the log)\n' +
      'Name: ' + name + '\n' +
      'Email used: ' + email + '\n' +
      'Source: ' + source + '\n' +
      'Log: https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit');
    logSheet.appendRow([now, code, name, email, EDITION, 'failure-alert-sent', source]);
  } catch (e) { /* no marker: next failure retries the alert */ }
}

function maskCode_(code) {
  var c = normalizeCode_(code);
  return c.length > 4 ? 'MUSEIT-\u2026' + c.slice(-4) : 'MUSEIT-\u2026';
}

function normalizeCode_(c) {
  return String(c || '').trim().toUpperCase().replace(/\s+/g, '');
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
  var ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var codes = ss.getSheetByName(CODES_SHEET);
  RECIPIENTS.forEach(function (r) {
    var block = function () {
      var s = '';
      for (var k = 0; k < 6; k++) s += ALPHABET.charAt(Math.floor(Math.random() * ALPHABET.length));
      return s;
    };
    var code = 'MUSEIT-' + block() + '-' + block();
    codes.appendRow([code, r[0], r[1], new Date(), 'unused', '', EDITION, r[2] || '']);
  });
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
    if (String(rows[i][3] || '').trim().toLowerCase() !== email.toLowerCase()) continue;
    var t = new Date(rows[i][0]).getTime();
    if (t >= cutoff) return true;
  }
  return false;
}
