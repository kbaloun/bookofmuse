/* Book of Muse — waitlist form handler.
 *
 * BACKEND (migrated Dec 3, 2026, at Karel's direction): the waitlist
 * now posts to the SAME unified submissions receiver as every other
 * form on the site (tools/submissions-receiver.gs — the endpoint in
 * SUBMIT_ENDPOINT below is the same one submit.js uses). A signup is
 * appended to the private "Book of Muse — Submissions Queue" sheet
 * as a type 'waitlist' row in the identical uniform shape as every
 * other UGC record, and the same email alert goes to the author.
 * The old standalone waitlist Apps Script and its separate two-field
 * "Book of Muse — waitlist" sheet are retired in place — untouched,
 * no longer fed.
 * The waitlist is interest-only: no payment, no copies, no dates.
 *
 * MIGRATION (when traffic is substantial): same plan as submit.js —
 * see DEPLOY.md; only the endpoint string moves.
 */
const SUBMIT_ENDPOINT = "https://script.google.com/macros/s/AKfycbw-1LxBZNhEuHuPw_OH9GQ713Yi38tVlbVhy-tGO2PyGvXVbeBseSdwU72qX-55FxDa/exec";

document.getElementById("waitlist-form").addEventListener("submit", async function (ev) {
  ev.preventDefault();
  const status = document.getElementById("waitlist-status");
  const form = ev.target;
  const email = form.email.value.trim();

  if (!email || !form.checkValidity()) {
    status.textContent = "Please enter a valid email address.";
    form.reportValidity();
    return;
  }
  if (form.botcheck.checked) return; // honeypot

  const data = {
    type: "waitlist",
    name: form.name.value.trim(),
    email: email,
    title: "",
    description: "",
    proof: "",
    // Joining the waitlist IS permission to be emailed news about
    // this book — the form copy says exactly that — so the signup
    // asserts permission like every other caller of the receiver,
    // and the queue row records 'yes' like every other type.
    permission: true,
    // The receiver's honeypot is a hidden "website" text field; this
    // form's honeypot is the botcheck checkbox handled above, so
    // there is never anything to send here.
    website: "",
    submitted_from: window.location.href,
  };

  status.textContent = "Joining…";
  try {
    // Same transport as submit.js: no-cors + text/plain makes this a
    // "simple request" (no preflight). The response is opaque — the
    // browser cannot read the receiver's JSON — so a resolved fetch
    // means "sent," the known Apps Script limitation.
    await fetch(SUBMIT_ENDPOINT, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(data),
    });
    status.textContent =
      "You're on the list — thank you. We'll write when there's news about the book.";
    form.reset();
  } catch (err) {
    status.textContent =
      "That didn't go through — please try again in a moment. Nothing was recorded.";
  }
});
