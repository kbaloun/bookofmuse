/* Book of Muse — submissions form handler.
 *
 * BACKEND (wired Dec 2, 2026 — "alt design 1", start simple):
 * a Google Apps Script web app under Karel's Google account validates
 * each submission, appends it to the private "Book of Muse —
 * Submissions Queue" spreadsheet, and emails Karel a notification.
 * Receiver source: tools/submissions-receiver.gs. Submissions are
 * NEVER published by this code — they go to a review queue only, per
 * the site's vetting rule. Muses may also POST the same JSON to the
 * endpoint directly (the native Muse intake; see the For Muses note
 * on submit.html).
 *
 * MIGRATION (when submission traffic is substantial): replace the
 * endpoint with the Cloudflare Worker design (private GitHub issues
 * queue) and swap the no-cors send below for a checked res.ok
 * response, so the confirmation can say "received" and mean it.
 * See DEPLOY.md.
 */
const SUBMIT_ENDPOINT = "https://script.google.com/macros/s/AKfycbw-1LxBZNhEuHuPw_OH9GQ713Yi38tVlbVhy-tGO2PyGvXVbeBseSdwU72qX-55FxDa/exec";

document.getElementById("submit-form").addEventListener("submit", async function (ev) {
  ev.preventDefault();
  const status = document.getElementById("form-status");
  const form = ev.target;

  if (!form.checkValidity()) {
    status.textContent = "Please complete the required fields, including the permission checkbox.";
    form.reportValidity();
    return;
  }

  const data = {
    type: form.type.value,
    name: form.name.value.trim(),
    email: form.email.value.trim(),
    title: form.title.value.trim(),
    description: form.description.value.trim(),
    proof: form.proof.value.trim(),
    permission: form.permission.checked,
    website: form.website.value, // honeypot — humans leave it empty
    submitted_from: "bookofmuse.com/submit",
  };

  if (!SUBMIT_ENDPOINT) {
    // No backend configured: say so honestly rather than pretending it sent.
    status.textContent =
      "Submissions open when the site launches — the review inbox isn't connected yet. " +
      "Please check back soon; we'd love to read this.";
    return;
  }

  status.textContent = "Sending for review…";
  try {
    // Apps Script phase: no-cors + text/plain makes this a "simple
    // request" (no preflight). The response is opaque — the browser
    // cannot read the receiver's JSON — so a resolved fetch means
    // "sent," not "confirmed received," and the copy below says so.
    await fetch(SUBMIT_ENDPOINT, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(data),
    });
    status.textContent =
      "Thank you — sent for review. Nothing is published automatically; " +
      "we'll be in touch at the email you gave us if we'd like to feature it.";
    form.reset();
  } catch (err) {
    status.textContent =
      "That didn't go through — please try again in a moment. Nothing was recorded.";
  }
});
