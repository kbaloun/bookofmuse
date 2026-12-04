/* Book of Muse — review hub form handler.
 *
 * WIRED Dec 3, 2026 (Plan B step 15c): reviews POST to the SAME Apps
 * Script submissions queue as submit.js, with type "review" (see
 * tools/submissions-receiver.gs; the receiver source must be
 * redeployed for the "review" type to be accepted — until then this
 * form's sends are rejected by the old receiver, which the status
 * copy does not hide: a resolved no-cors fetch only ever means
 * "sent").
 *
 * POLICY (Karel, Dec 3, 2026): reviews are NOT vetted — they post
 * immediately, exactly as given. The receiver mirrors each review
 * (public fields only: date, name, rating, text) into a public
 * reviews sheet; the list at the bottom of reviews.html reads that
 * sheet's gviz JSON feed and displays it. After a successful send
 * the new review is also prepended to the list at once, so the
 * reader sees it live without waiting for the feed to refresh.
 *
 * ONE REVIEW, TWO HOMES: after a successful send the form is NOT
 * reset, so the reader can copy their own words and paste them onto
 * the book's Goodreads page via the Goodreads door at the top of
 * reviews.html (its href is set at launch wiring).
 *
 * AT LAUNCH WIRING: set REVIEWS_SHEET_ID to the public reviews
 * sheet's ID (the same sheet the receiver's REVIEWS_PUBLIC_ID names).
 */
const REVIEW_ENDPOINT = "https://script.google.com/macros/s/AKfycbw-1LxBZNhEuHuPw_OH9GQ713Yi38tVlbVhy-tGO2PyGvXVbeBseSdwU72qX-55FxDa/exec";
const REVIEWS_SHEET_ID = ""; // <-- set at launch wiring

document.getElementById("review-form").addEventListener("submit", async function (ev) {
  ev.preventDefault();
  const status = document.getElementById("form-status");
  const form = ev.target;

  if (!form.checkValidity()) {
    status.textContent = "Please complete the required fields, including the permission checkbox.";
    form.reportValidity();
    return;
  }

  const rating = form.rating.value;
  const data = {
    type: "review",
    name: form.name.value.trim(),
    email: form.email.value.trim(),
    rating: rating,
    title: "Review — " + rating + " of 5",
    description: form.review.value.trim(),
    proof: "via reviews page; reader offered the Goodreads door",
    permission: form.permission.checked,
    website: "", // no honeypot field on this form
    submitted_from: "bookofmuse.com/reviews",
  };

  status.textContent = "Sending…";
  try {
    // Apps Script pattern (same as submit.js): no-cors + text/plain is
    // a "simple request" (no preflight); the response is opaque, so a
    // resolved fetch means "sent," not "confirmed received."
    await fetch(REVIEW_ENDPOINT, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(data),
    });
    status.textContent =
      "Thank you — your review is posted below, exactly as you wrote it. Want it on Goodreads " +
      "too? Your words are still in the box above — copy them, then use the Goodreads button at " +
      "the top of this page.";
    // Deliberately no form.reset(): the reader's text stays put for the
    // Goodreads copy step. And show the review live at once:
    prependReview({
      name: data.name,
      rating: data.rating,
      text: data.description,
      when: "just now",
    });
  } catch (err) {
    status.textContent =
      "That didn't go through — please try again in a moment. Nothing was recorded.";
  }
});

/* ---- Public review list (unvetted, immediate — see header) ---- */

function stars(rating) {
  const n = Math.max(1, Math.min(5, parseInt(rating, 10) || 0));
  return "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
}

function reviewCard(r) {
  const card = document.createElement("div");
  card.className = "card";
  const head = document.createElement("h3");
  head.textContent = stars(r.rating) + " — " + r.name;
  const body = document.createElement("p");
  body.textContent = r.text;
  const when = document.createElement("p");
  when.className = "fineprint";
  when.textContent = r.when || "";
  card.appendChild(head);
  card.appendChild(body);
  if (r.when) card.appendChild(when);
  return card;
}

function prependReview(r) {
  const list = document.getElementById("reviews-list");
  if (!list) return;
  if (list.dataset.empty) {
    list.textContent = "";
    delete list.dataset.empty;
  }
  list.insertBefore(reviewCard(r), list.firstChild);
}

async function loadReviews() {
  const list = document.getElementById("reviews-list");
  if (!list) return;
  if (!REVIEWS_SHEET_ID) {
    list.dataset.empty = "1";
    list.textContent = "No reviews yet — be the first.";
    return;
  }
  try {
    const url =
      "https://docs.google.com/spreadsheets/d/" + REVIEWS_SHEET_ID +
      "/gviz/tq?tqx=out:json";
    const res = await fetch(url);
    if (!res.ok) throw new Error("feed returned " + res.status);
    const raw = await res.text();
    // gviz wraps JSON in a google.visualization.Query.setResponse(...)
    const json = JSON.parse(raw.substring(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    const rows = (json.table && json.table.rows) || [];
    list.textContent = "";
    if (!rows.length) {
      list.dataset.empty = "1";
      list.textContent = "No reviews yet — be the first.";
      return;
    }
    // Sheet columns: date | name | rating | text. Newest first.
    rows
      .slice()
      .reverse()
      .forEach(function (row) {
        const c = row.c || [];
        const cell = function (i) {
          return c[i] && c[i].f != null ? String(c[i].f) : c[i] && c[i].v != null ? String(c[i].v) : "";
        };
        list.appendChild(
          reviewCard({ when: cell(0), name: cell(1) || "A reader", rating: cell(2), text: cell(3) })
        );
      });
  } catch (err) {
    list.dataset.empty = "1";
    list.textContent = "Reviews couldn't load just now — please check back in a moment.";
  }
}

loadReviews();
