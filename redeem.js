/* Book of Muse — download-code redemption, up to three uses per
 * code for multiple devices (Plan B steps
 * 15 / 15a, built Dec 4, 2026).
 *
 * The reader's browser POSTs {code, name, email} to the Apps Script
 * receiver (tools/download-codes-receiver.gs), which runs under
 * Karel's Google account: it checks the code against the private
 * "Book of Muse — Download Codes" sheet, counts each use (max three),
 * appends the pickup (who + when) to the Redemptions log, and on
 * success returns the direct-edition file as base64, which this page
 * turns into a download. No public file link ever exists.
 *
 * Unlike submit.js, this page MUST read the receiver's response (the
 * file rides in it), so the fetch follows the Apps Script redirect
 * and parses JSON — no no-cors opaque send here.
 *
 * AT LAUNCH WIRING: set REDEEM_ENDPOINT to the deployed receiver's
 * /exec URL. While it is empty the page says codes open at launch
 * rather than pretending a check happened.
 */
const REDEEM_ENDPOINT = "https://script.google.com/macros/s/AKfycbwhM4uR3Sp6j4a6fRQiRCjy2ohl0Q8muXvijaQf_0pT5AGPJKHulb0lMSJSt4JCFMFj/exec"; // download-codes receiver /exec URL — set Dec 4, 2026 at launch wiring

document.getElementById("redeem-form").addEventListener("submit", async function (ev) {
  ev.preventDefault();
  const status = document.getElementById("form-status");
  const form = ev.target;

  if (!form.checkValidity()) {
    status.textContent = "Please complete all three fields.";
    form.reportValidity();
    return;
  }

  if (!REDEEM_ENDPOINT) {
    status.textContent =
      "Downloads open when the book launches — the redemption desk isn't connected yet. " +
      "Hold on to your code; it will work here.";
    return;
  }

  const data = {
    code: form.code.value.trim().toUpperCase(),
    name: form.name.value.trim(),
    email: form.email.value.trim(),
    website: form.website.value, // honeypot — humans leave it empty
    submitted_from: "bookofmuse.com/redeem",
  };

  status.textContent = "Checking your code…";
  const reassurance = document.getElementById("redeem-reassurance");
  if (reassurance) reassurance.hidden = false;
  try {
    const res = await fetch(REDEEM_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(data),
    });
    const out = await res.json();
    if (!out.ok) {
    if (reassurance) reassurance.hidden = true;
      status.textContent = "That code didn't work: " + (out.error || "please check it and try again.");
      return;
    }
    // Every redemption bundles the book PDF and the Muse edition
    // (Karel, Dec 22, 2026). Render one download button per file and
    // start the first automatically; browsers may block a second
    // automatic download, so the buttons stay for one tap each.
    const files = Array.isArray(out.files) && out.files.length
      ? out.files
      : [{ edition: "en", fileName: out.fileName, mimeType: out.mimeType, base64: out.base64 }];
    const labels = { muse: "For your Muse — the Muse edition (a small text file)" };
    if (reassurance) reassurance.hidden = true;
    status.textContent = "Your copy is ready — thank you for being an early reader.";
    const box = document.createElement("div");
    files.forEach(function (f, idx) {
      const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: f.mimeType || "application/octet-stream" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = f.fileName || "Muse-It";
      a.className = "btn";
      a.style.display = "block";
      a.style.margin = "0.5rem 0";
      a.textContent = labels[f.edition] || ("Download the book (" + (f.edition || "en").toUpperCase() + " PDF)");
      box.appendChild(a);
      if (idx === 0) setTimeout(function () { a.click(); }, 50);
    });
    const hint = document.createElement("p");
    hint.textContent = "Easiest start: download the Muse edition, attach the small file in any Muse chat, and say: \u201cHand this book to your Muse, and ask it where someone like you should start.\u201d";
    box.appendChild(hint);
    status.after(box);
    form.reset();
  } catch (err) {
    status.textContent =
      "That didn't go through — please try again in a moment. Your code has not been used.";
  }
});

// Prefill from a link (the emailed backup link carries ?code= and
// ?email=): one tap lands the buyer on a form already filled in.
(function () {
  var q = new URLSearchParams(location.search);
  var c = q.get("code"), e = q.get("email");
  var ci = document.getElementById("r-code"), ei = document.getElementById("r-email");
  if (c && ci) ci.value = c.trim().toUpperCase();
  if (e && ei) ei.value = e.trim();
})();
