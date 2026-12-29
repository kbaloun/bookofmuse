/**
 * Book of Muse — submissions receiver (Google Apps Script web app).
 *
 * Design (settled Dec 2, 2026): alt design 1 — no new account.
 * The bookofmuse.com Submit Yours form POSTs JSON here; the script
 * validates it and appends one row per submission to the private
 * "Book of Muse — Submissions Queue" spreadsheet, then emails Karel
 * a notification. Nothing is ever published by this code — the queue
 * is private and every item is reviewed by a human (the site's
 * vetting rule). ONE EXCEPTION (Karel, Dec 3, 2026): book REVIEWS
 * are not vetted — a review is also appended to the separate PUBLIC
 * reviews sheet (REVIEWS_PUBLIC_ID below, public fields only: date,
 * name, rating, text — never the email), which the site's Reviews
 * page reads and displays immediately.
 *
 * Callers:
 *  - The website form (browser fetch, no-cors; it cannot read this
 *    script's response — the known Apps Script limitation).
 *  - Muses, natively: any Muse may POST the same JSON directly and
 *    follow the redirect to read the JSON result. This is the
 *    Muse-to-Muse intake the book's errata mechanism relies on.
 *
 * Migration (when submission traffic is substantial): replace this
 * receiver with the Cloudflare Worker + private GitHub issues design
 * (see DEPLOY.md). The JSON contract below does not change; only the
 * endpoint string in submit.js moves.
 *
 * Deploy: script.google.com → this code → Deploy → Web app,
 * execute as Me, access "Anyone". Keep the SAME deployment updated
 * (Manage deployments → Edit) so the /exec URL never changes.
 *
 * UGC shape (Karel, Dec 3, 2026): every user-generated record —
 * waitlist, submissions of every type below (incl. 'recipe', added
 * Dec 3, 2026), and reviews — is stored in ONE uniform row shape
 * (timestamp, type, name, email, title, description, proof,
 * permission, source, status) in this one queue, so the whole store
 * can migrate to Horrei or anywhere else as a single table. New
 * types join by extending TYPES only; the row shape does not change.
 * The waitlist migrated onto this receiver Dec 3, 2026 (Karel): it
 * previously posted to a separate Apps Script feeding a separate
 * two-field waitlist sheet; that script and sheet are retired in
 * place (untouched, no longer fed). Waitlist signups now land here
 * as type 'waitlist' in the identical row shape, with the identical
 * sheet append and email alert as every other type.
 */

// Public reviews sheet (Karel, Dec 3, 2026): a SEPARATE spreadsheet
// holding only the public fields of each review, shared view-only /
// published so reviews.html can read it via the gviz JSON feed and
// display reviews immediately, unvetted. Set its ID at launch wiring;
// while empty, reviews are queued privately only and the site's
// review list simply stays empty.
var REVIEWS_PUBLIC_ID = '';
var REVIEWS_SHEET_NAME = 'Sheet1';
var SPREADSHEET_ID = '1dXjTEAojBkeGNXJotmhzhsZ1Pq39BsiBBn7I80smoLM';
var SHEET_NAME = 'Sheet1';
var NOTIFY_EMAIL = 'kbaloun@gmail.com';
var TYPES = ['correction', 'story', 'achievement', 'idea', 'template', 'recipe', 'review', 'waitlist'];

// Formula-injection guard for every string written to a sheet
// (appendRow/setValue): Sheets/Excel (and CSV exports opened in
// them) parse a cell starting with =, +, - or @ as a formula, and
// a leading tab/CR can smuggle one past naive checks, so prefix
// such values with an apostrophe. Sheets treats that apostrophe
// as a text marker: it is not displayed and getValues() returns
// the original text, so stored fields read back unchanged.
// Leading whitespace before a trigger is guarded too. Non-strings
// (dates, numbers) pass through unchanged.
function sheetCell_(v) {
  return (typeof v === 'string' &&
    (/^[=+\-@\t\r]/.test(v) || /^\s+[=+\-@]/.test(v))) ? "'" + v : v;
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    // Honeypot: the form carries a hidden "website" field humans never
    // fill. If it has content, accept-and-drop (report success, store
    // nothing) so the bot learns nothing.
    if (data.website) return json_({ ok: true });

    var clean = validate_(data);
    if (!clean) return json_({ ok: false, error: 'invalid submission' });

    var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    sheet.appendRow([
      new Date(),
      sheetCell_(clean.type),
      sheetCell_(clean.name),
      sheetCell_(clean.email),
      sheetCell_(clean.title),
      sheetCell_(clean.description),
      sheetCell_(clean.proof),
      sheetCell_(clean.permission ? 'yes' : 'no'),
      sheetCell_(clean.source),
      sheetCell_('new')
    ]);

    // Reviews publish immediately (Karel, Dec 3, 2026): mirror the
    // public fields into the public reviews sheet the site displays.
    // No email, no queue fields — date, name, rating, text only.
    if (clean.type === 'review' && REVIEWS_PUBLIC_ID) {
      var pub = SpreadsheetApp.openById(REVIEWS_PUBLIC_ID).getSheetByName(REVIEWS_SHEET_NAME);
      pub.appendRow([new Date(), sheetCell_(clean.name), sheetCell_(clean.rating), sheetCell_(clean.description)]);
    }

    MailApp.sendEmail(
      NOTIFY_EMAIL,
      '[Book of Muse] New ' + clean.type + ': ' + clean.title,
      'A new submission arrived in the Book of Muse queue.\n\n' +
      'Type: ' + clean.type + '\n' +
      'From: ' + clean.name + ' <' + clean.email + '>\n' +
      'Title: ' + clean.title + '\n\n' +
      clean.description + '\n\n' +
      'Proof / book location: ' + (clean.proof || '—') + '\n\n' +
      'Queue: https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit'
    );

    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: 'receiver error' });
  }
}

function validate_(d) {
  if (!d) return null;
  var type = String(d.type || '');
  if (TYPES.indexOf(type) === -1) return null;
  var name = String(d.name || '').trim();
  var email = String(d.email || '').trim();
  var title = String(d.title || '').trim();
  var description = String(d.description || '').trim();
  if (type === 'review') {
    // Review contract (reviews.html / thanks.html, Dec 3, 2026): the
    // review text rides in description; the title is derived from the
    // rating when the caller didn't supply one; email is OPTIONAL for
    // reviews (a thank-you-page reader may not want to give one) but
    // must look like an email when present.
    var rating = parseInt(d.rating, 10);
    if (!name || !description) return null;
    if (!(rating >= 1 && rating <= 5)) return null;
    if (email && email.indexOf('@') === -1) return null;
    if (d.permission !== true) return null;
    if (!title) title = 'Review — ' + rating + ' of 5';
    return {
      type: type,
      name: name.slice(0, 200),
      email: email.slice(0, 200),
      title: title.slice(0, 300),
      description: description.slice(0, 10000),
      proof: ('rating ' + rating + '/5; ' + String(d.proof || '')).slice(0, 1000),
      permission: true,
      rating: rating,
      source: String(d.submitted_from || 'direct').slice(0, 100)
    };
  }
  if (type === 'waitlist') {
    // Waitlist contract (index.html form; migrated onto this receiver
    // Dec 3, 2026): the form collects name + email only, and the name
    // field is OPTIONAL there — so email is the one required field.
    // Title/description/proof don't apply and stay empty, except the
    // title, which is derived (as for reviews) so the queue row and
    // the email alert read cleanly. Permission: joining the waitlist
    // IS permission to be emailed news about the book (the form copy
    // says exactly that), and waitlist.js asserts permission:true
    // like every other caller — the same gate, recorded 'yes' in the
    // row like every other type. Same cleaned field set, same
    // 10-column row as every other type.
    if (!email || email.indexOf('@') === -1) return null;
    if (d.permission !== true) return null;
    return {
      type: type,
      name: name.slice(0, 200),
      email: email.slice(0, 200),
      title: (title || 'Waitlist signup').slice(0, 300),
      description: description.slice(0, 10000),
      proof: String(d.proof || '').trim().slice(0, 1000),
      permission: true,
      source: String(d.submitted_from || 'direct').slice(0, 100)
    };
  }
  if (!name || !email || !title || !description) return null;
  if (email.indexOf('@') === -1) return null;
  if (d.permission !== true) return null;
  return {
    type: type,
    name: name.slice(0, 200),
    email: email.slice(0, 200),
    title: title.slice(0, 300),
    description: description.slice(0, 10000),
    proof: String(d.proof || '').trim().slice(0, 1000),
    permission: true,
    source: String(d.submitted_from || 'direct').slice(0, 100)
  };
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
