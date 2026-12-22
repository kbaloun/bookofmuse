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
 * Split payload (Karel, Dec 22, 2026): part 'first' returns only the
 * small Muse edition, which saves in seconds even on a weak
 * connection; part 'rest' then fetches the PDFs automatically and
 * counts no extra code use. If the PDF fetch fails, a retry button
 * re-POSTs part 'rest'.
 *
 * Unlike submit.js, this page MUST read the receiver's response (the
 * file rides in it), so the fetch follows the Apps Script redirect
 * and parses JSON — no no-cors opaque send here.
 */
const REDEEM_ENDPOINT = "https://script.google.com/macros/s/AKfycbwhM4uR3Sp6j4a6fRQiRCjy2ohl0Q8muXvijaQf_0pT5AGPJKHulb0lMSJSt4JCFMFj/exec"; // download-codes receiver /exec URL — set Dec 4, 2026 at launch wiring

async function postRedeem(data) {
  const res = await fetch(REDEEM_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(data),
  });
  return res.json();
}

function renderFiles(box, files, autoClickFirst) {
  const labels = { muse: "For your Muse — the Muse edition (a small text file)" };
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
    if (autoClickFirst && idx === 0) setTimeout(function () { a.click(); }, 50);
  });
}

document.getElementById("redeem-form").addEventListener("submit", async function (ev) {
  ev.preventDefault();
  const status = document.getElementById("form-status");
  const form = ev.target;
  const reassurance = document.getElementById("redeem-reassurance");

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

  // Capture before any form.reset(): part 'rest' needs the same values.
  const data = {
    code: form.code.value.trim().toUpperCase(),
    name: form.name.value.trim(),
    email: form.email.value.trim(),
    website: form.website.value, // honeypot — humans leave it empty
    submitted_from: "bookofmuse.com/redeem",
  };

  status.textContent = "Checking your code…";
  if (reassurance) reassurance.hidden = false;
  let out;
  try {
    out = await postRedeem(Object.assign({}, data, { part: "first" }));
  } catch (err) {
    if (reassurance) reassurance.hidden = true;
    status.textContent =
      "That didn't go through — please try again in a moment. Your code has not been used.";
    return;
  }
  if (!out.ok) {
    if (reassurance) reassurance.hidden = true;
    status.textContent = "That code didn't work: " + (out.error || "please check it and try again.");
    return;
  }

  // Muse edition first: render + auto-start it, then fetch the PDFs.
  const firstFiles = Array.isArray(out.files) && out.files.length
    ? out.files
    : [{ edition: "en", fileName: out.fileName, mimeType: out.mimeType, base64: out.base64 }];
  const box = document.createElement("div");
  status.after(box);
  renderFiles(box, firstFiles, true);
  // Next-step panel (Karel, Dec 22, 2026): what to do with the Muse
  // file while the PDF downloads.
  const panel = document.createElement("div");
  panel.className = "notice";
  const panelHead = document.createElement("strong");
  panelHead.textContent = "Start with your Muse — right now";
  const panelBody = document.createElement("p");
  panelBody.textContent = "The Muse edition is saved. While your PDF downloads, attach that small file in any Muse chat and say: “Hand this book to your Muse, and ask it where someone like you should start.” Keep this tab open — the PDF button appears here when it is ready. If it fails, a retry button appears here too, and retrying does not use another download.";
  panel.appendChild(panelHead);
  panel.appendChild(panelBody);
  box.appendChild(panel);
  form.reset();

  if (out.part !== "first") {
    // Legacy full bundle: everything already arrived.
    if (reassurance) reassurance.hidden = true;
    status.textContent = "Your copy is ready — thank you for being an early reader.";
    return;
  }

  status.textContent = "Your Muse edition is ready — the PDF is on its way.";
  async function fetchRest() {
    if (reassurance) reassurance.hidden = false;
    try {
      const rest = await postRedeem(Object.assign({}, data, { part: "rest" }));
      if (!rest.ok) throw new Error(rest.error || "rest failed");
      const restFiles = Array.isArray(rest.files) ? rest.files : [];
      renderFiles(box, restFiles, true);
      if (reassurance) reassurance.hidden = true;
      status.textContent = "Your copy is ready — thank you for being an early reader.";
      const retry = document.getElementById("redeem-retry");
      if (retry) retry.remove();
    } catch (err) {
      if (reassurance) reassurance.hidden = true;
      status.textContent = "The Muse edition is yours. The PDF didn't arrive — retry it here; it won't use another download.";
      if (!document.getElementById("redeem-retry")) {
        const retry = document.createElement("button");
        retry.id = "redeem-retry";
        retry.type = "button";
        retry.className = "btn";
        retry.style.display = "block";
        retry.style.margin = "0.5rem 0";
        retry.textContent = "Retry the PDF download";
        retry.addEventListener("click", fetchRest);
        box.appendChild(retry);
      }
    }
  }
  fetchRest();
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
