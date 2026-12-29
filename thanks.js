/* Book of Muse — thank-you page handler (Plan B step 15c, Dec 3, 2026).
 *
 * ONE REVIEW, TWO HOMES. The reader writes a single review here. It is
 * POSTed to the same Apps Script submissions queue as submit.js, with
 * type "review". POLICY (Karel, Dec 3, 2026): reviews are NOT vetted —
 * the receiver mirrors them to the public reviews sheet and they post
 * to the Reviews page immediately. On success this page reveals the Goodreads step: the
 * reader's exact text in a copyable box plus the Goodreads door, so
 * they can paste the identical review onto the book's Goodreads page.
 * Goodreads offers no write-API for reviews — the paste is the reader's
 * own action, which is also why it counts as their review there.
 *
 * AT LAUNCH WIRING: set GOODREADS_URL to the live Goodreads book page.
 * While it is empty the Goodreads button stays hidden and the step
 * says the page is on its way, rather than linking nowhere.
 */
const REVIEW_ENDPOINT = "https://script.google.com/macros/s/AKfycbw-1LxBZNhEuHuPw_OH9GQ713Yi38tVlbVhy-tGO2PyGvXVbeBseSdwU72qX-55FxDa/exec";
const GOODREADS_URL = ""; // <-- set at launch wiring to the Goodreads book page URL

const form = document.getElementById("thanks-form");
const status = document.getElementById("form-status");

let reviewInFlight = false;
form.addEventListener("submit", async function (ev) {
  ev.preventDefault();
  if (reviewInFlight) return;

  if (!form.checkValidity()) {
    status.textContent = "Please complete the required fields, including the permission checkbox.";
    form.reportValidity();
    return;
  }

  const rating = form.rating.value;
  const reviewText = form.review.value.trim();

  const data = {
    type: "review",
    name: form.name.value.trim(),
    email: form.email.value.trim(),
    rating: rating,
    title: "Review — " + rating + " of 5",
    description: reviewText,
    proof: "via thank-you page; reader offered the Goodreads copy step",
    permission: form.permission.checked,
    website: form.website.value, // honeypot — humans leave it empty
    submitted_from: "bookofmuse.com/thanks",
  };

  const submitBtn = form.querySelector('button[type="submit"]');
  reviewInFlight = true;
  if (submitBtn) submitBtn.disabled = true;
  status.textContent = "Sending…";
  try {
    // Same Apps Script pattern as submit.js: no-cors + text/plain makes
    // this a "simple request" (no preflight). The response is opaque —
    // a resolved fetch means "sent," not "confirmed received," and the
    // copy below is honest about that.
    const ctrl = ("AbortController" in window) ? new AbortController() : null;
    const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 20000) : null;
    try {
      await fetch(REVIEW_ENDPOINT, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        signal: ctrl ? ctrl.signal : undefined,
        body: JSON.stringify(data),
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
    /* Opaque no-cors response: "sent from this page" is all we can
       honestly claim — not that it is posted and visible. */
    status.textContent =
      "Thank you — your review was sent. It should appear on the Reviews page shortly, exactly as you wrote it; if it doesn't, email karel@safertogether.us and we will sort it out.";

    // Reveal the Goodreads step with the reader's own words.
    const step = document.getElementById("goodreads-step");
    document.getElementById("gr-text").value = reviewText;
    const link = document.getElementById("gr-link");
    if (GOODREADS_URL) {
      link.href = GOODREADS_URL;
    } else {
      link.hidden = true;
      document.getElementById("gr-status").textContent =
        "Hold on to your words above — you can paste them wherever you review books.";
    }
    step.hidden = false;
    step.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    status.textContent = (err && err.name === "AbortError")
      ? "That took too long and timed out — please try again in a moment. If your review then appears twice, email karel@safertogether.us and we will remove the duplicate."
      : "That didn't go through — please try again in a moment.";
  } finally {
    reviewInFlight = false;
    if (submitBtn) submitBtn.disabled = false;
  }
});

document.getElementById("gr-copy").addEventListener("click", async function () {
  const box = document.getElementById("gr-text");
  const grStatus = document.getElementById("gr-status");
  try {
    await navigator.clipboard.writeText(box.value);
    grStatus.textContent = "Copied. Paste it on the Goodreads page and you're done — thank you.";
  } catch (err) {
    box.select();
    grStatus.textContent = "Your review is selected — copy it with Ctrl/Cmd+C, then use the Goodreads button.";
  }
});
