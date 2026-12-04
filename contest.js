/* Book of Muse — launch contest entry handler.
 *
 * DEPLOYMENT: set CONTEST_ENDPOINT to the live entry-queue endpoint at
 * launch (see DEPLOY.md — same pattern as submit.js / reviews.js).
 * The endpoint must accept a JSON POST and return 2xx on success.
 * Entries are stored only for running the contest (draw + winner notice).
 */
const CONTEST_ENDPOINT = ""; // <-- CONFIGURE AT LAUNCH, e.g. "https://bookofmuse.com/api/contest"

document.getElementById("contest-form").addEventListener("submit", async function (ev) {
  ev.preventDefault();
  const status = document.getElementById("form-status");
  const form = ev.target;

  if (!form.checkValidity()) {
    status.textContent = "Please complete the required fields, including the entry checkbox.";
    form.reportValidity();
    return;
  }

  const data = {
    type: "contest_entry",
    name: form.name.value.trim(),
    email: form.email.value.trim(),
    needs: form.needs.value.trim(),
    permission: form.permission.checked,
    submitted_from: "bookofmuse.com/contest",
  };

  if (!CONTEST_ENDPOINT) {
    // No backend configured yet: say so honestly rather than pretending it sent.
    status.textContent =
      "Entries open when the book launches — the entry inbox isn't connected yet. " +
      "Please check back on launch day.";
    return;
  }

  try {
    const res = await fetch(CONTEST_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error("endpoint returned " + res.status);
    status.textContent = "You're in. If your name is drawn, we'll email you — good luck, and good questions.";
    form.reset();
  } catch (err) {
    status.textContent = "Something went wrong sending that. Please try again in a moment — your entry wasn't stored.";
  }
});
