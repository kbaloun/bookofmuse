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
// Placeholder test file (Dec 4, 2026). REPLACE at launch wiring with
// the locked direct-edition file's Drive ID.
var DOWNLOAD_FILE_ID = '1FyoCirgTzWaj5L521sphwDPQ6Mb_xs6b';
var EDITION = 'direct-2026-12-placeholder';

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    if (data.website) return json_({ ok: true }); // honeypot: accept-and-drop

    var code = normalizeCode_(data.code);
    var name = String(data.name || '').trim().slice(0, 200);
    var email = String(data.email || '').trim().slice(0, 200);
    var source = String(data.submitted_from || 'direct').slice(0, 100);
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

      if (status === 'redeemed') {
        log_(log, code, name, email, 'already-redeemed', source);
        return json_({ ok: false, error: 'this code has already been used' });
      }
      if (status === 'revoked') {
        log_(log, code, name, email, 'revoked', source);
        return json_({ ok: false, error: 'this code is no longer valid' });
      }
      if (status !== 'unused') {
        log_(log, code, name, email, 'bad-status:' + status, source);
        return json_({ ok: false, error: 'this code is not active' });
      }
      if (boundEmail && boundEmail.toLowerCase() !== email.toLowerCase()) {
        log_(log, code, name, email, 'email-mismatch', source);
        return json_({ ok: false, error: 'this code was issued to a different email address' });
      }

      // First valid redemption: burn the code, then log, then serve.
      var now = new Date();
      codes.getRange(i + 1, 6).setValue(now); // redeemed_at (col F)
      codes.getRange(i + 1, 5).setValue('redeemed'); // status (col E)
      if (!boundEmail) {
        codes.getRange(i + 1, 2).setValue(name); // record who picked it up
        codes.getRange(i + 1, 3).setValue(email);
      }
      log_(log, code, name, email, 'redeemed', source);

      MailApp.sendEmail(
        NOTIFY_EMAIL,
        '[Book of Muse] Download code redeemed: ' + code,
        'A Muse It! download code was redeemed.\n\nCode: ' + code +
        '\nBy: ' + name + ' <' + email + '>\nWhen: ' + now.toISOString() +
        '\nEdition: ' + EDITION +
        '\nLog: https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit'
      );

      var file = DriveApp.getFileById(DOWNLOAD_FILE_ID);
      return json_({
        ok: true,
        fileName: file.getName(),
        mimeType: file.getMimeType(),
        base64: Utilities.base64Encode(file.getBlob().getBytes())
      });
    }

    log_(log, code, name, email, 'unknown-code', source);
    return json_({ ok: false, error: 'this code was not recognized' });
  } catch (err) {
    return json_({ ok: false, error: 'receiver error' });
  }
}

function log_(logSheet, code, name, email, result, source) {
  logSheet.appendRow([new Date(), code, name, email, EDITION, result, source]);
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
