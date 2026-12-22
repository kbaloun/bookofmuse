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
 * connection; part 'edition' then fetches each PDF separately —
 * purchased language first, then English — counting no extra code
 * use. The edition response carries a direct Drive download URL,
 * not base64: Apps Script ContentService truncates large JSON
 * (even one 17.9 MB ja PDF read incomplete). The reader taps a
 * prominent anchor to that URL. If the URL fetch fails, its own
 * retry button re-POSTs that edition only.
 *
 * Unlike submit.js, this page MUST read the receiver's response (the
 * file rides in it), so the fetch follows the Apps Script redirect
 * and parses JSON — no no-cors opaque send here.
 */
const REDEEM_ENDPOINT = "https://script.google.com/macros/s/AKfycbwhM4uR3Sp6j4a6fRQiRCjy2ohl0Q8muXvijaQf_0pT5AGPJKHulb0lMSJSt4JCFMFj/exec"; // download-codes receiver /exec URL — set Dec 4, 2026 at launch wiring

// iOS Safari (Karel's ja test, Dec 22, 2026): a programmatic
// a.click() on a blob download, fired after an async fetch outside
// the tap gesture, is blocked or silently dropped — and decoding a
// ~44 MB base64 PDF in one atob() + Uint8Array.from() pass spikes
// memory hard enough to fail the leg entirely (retry state shown).
// On iOS we therefore never auto-click: the reader taps a prominent
// button, which is a real gesture Safari honors. iPadOS in desktop
// mode reports as MacIntel, hence the touch check.
const IS_IOS_SAFARI = (function () {
  const ua = navigator.userAgent || "";
  const ios = /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return ios && safari;
})();

// Chunked base64 decode straight into Blob parts: atob() on the
// whole ~44 MB string builds a second giant binary string, and
// Uint8Array.from(..., callback) walks it char by char through a
// closure — on iOS Safari that memory spike can kill the leg (and
// retry then fails the same way every time). Decoding in slices,
// one small Uint8Array per Blob part, never materializes the whole
// binary string or a second full-size copy.
function base64ToBlob(b64, mimeType) {
  const parts = [];
  const CHUNK = 131072; // chars; multiple of 4, so no padding mid-stream
  for (let i = 0; i < b64.length; i += CHUNK) {
    const bin = atob(b64.slice(i, Math.min(i + CHUNK, b64.length)));
    const bytes = new Uint8Array(bin.length);
    for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
    parts.push(bytes);
  }
  return new Blob(parts, { type: mimeType || "application/octet-stream" });
}

async function postRedeem(data) {
  const res = await fetch(REDEEM_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(data),
  });
  return res.json();
}

function renderFiles(box, files, autoClickFirst, tag, step) {
  // Step-numbered buttons (Karel, Dec 22, 2026): readers stopped
  // after the Muse file, not realizing PDFs followed. Every file
  // is labeled with its step; exact strings are i18n dictionary keys.
  const labels = {
    muse: "Step 1 — Download the Muse edition (small file for your Muse)",
  };
  ["en","ja","es","pt","cs","fr","de","ko","hi"].forEach(function (ed) {
    labels[ed] = "Step " + (step || 2) + " — Download the book (" + ed.toUpperCase() + " PDF)";
  });
  files.forEach(function (f, idx) {
    const a = document.createElement("a");
    if (f.downloadUrl) {
      // PDF leg: direct Drive URL, tapped by the reader. No base64.
      a.href = f.downloadUrl;
      a.target = "_self";
      a.rel = "noopener";
    } else {
      // Muse edition only (small text file): base64 blob as before.
      const blob = base64ToBlob(f.base64, f.mimeType);
      f.base64 = null;
      a.href = URL.createObjectURL(blob);
      a.download = f.fileName || "Muse-It";
    }
    a.className = "btn";
    a.style.display = "block";
    a.style.margin = "0.5rem 0";
    if (tag) a.setAttribute("data-" + tag, "1");
    if (tag === "pdf-file" || tag === "rest-file" || (IS_IOS_SAFARI && f.edition !== "muse")) {
      // The tap IS the download mechanism for the PDF leg — make it
      // unmissable, on every platform.
      a.style.fontSize = "1.15rem";
      a.style.fontWeight = "700";
      a.style.padding = "0.9rem 1rem";
      a.style.textAlign = "center";
    }
    a.textContent = labels[f.edition] || ("Download the book (" + (f.edition || "en").toUpperCase() + " PDF)");
    box.appendChild(a);
    // Desktop keeps the convenience auto-start; iOS Safari blocks
    // gesture-less blob downloads, so there the button waits for a tap.
    if (autoClickFirst && idx === 0 && !IS_IOS_SAFARI) {
      setTimeout(function () { a.click(); }, 50);
    }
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

  // Capture now: the PDF legs need the same values after the form hides.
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
    // Prefix and reason as separate exact-key text nodes, so the
    // i18n dictionary translates each (a composite string matches
    // no key and stayed English on localized pages). Receiver
    // error reasons are dictionary keys verbatim.
    status.textContent = "";
    const errHead = document.createElement("span");
    errHead.textContent = "That code didn't work:";
    const errReason = document.createElement("span");
    errReason.textContent = out.error || "please check it and try again.";
    status.appendChild(errHead);
    status.appendChild(document.createTextNode(" "));
    status.appendChild(errReason);
    return;
  }

  // Muse edition first: render + auto-start it, then fetch the PDFs.
  const firstFiles = Array.isArray(out.files) && out.files.length
    ? out.files
    : [{ edition: "en", fileName: out.fileName, mimeType: out.mimeType, base64: out.base64 }];
  const box = document.createElement("div");
  // Done state (Karel, Dec 22, 2026): the old form.reset() left
  // empty fields and no sign anything had happened. Move the status
  // line and reassurance out of the form, hide the form itself, and
  // lead with an explicit redeemed panel. Retry buttons live in the
  // box, so they stay visible whatever the PDF leg does.
  form.after(box);
  box.before(status);
  if (reassurance) status.after(reassurance);
  const done = document.createElement("div");
  done.className = "notice";
  const doneHead = document.createElement("strong");
  doneHead.textContent = "✓ Code redeemed";
  const doneBody = document.createElement("p");
  doneBody.textContent = "Don't stop after Step 1 — Step 2 (and Step 3, for translated editions) appear below. Tap each button to save that file.";
  done.appendChild(doneHead);
  done.appendChild(doneBody);
  box.appendChild(done);
  renderFiles(box, firstFiles, true, null, 1);
  // The PDF anchor/retry land here, right under the Muse button —
  // not below the next-step panel where a phone reader never sees it.
  const restSlot = document.createElement("div");
  box.appendChild(restSlot);
  // Next-step panel (Karel, Dec 22, 2026): what to do with the Muse
  // file while the PDF downloads.
  const panel = document.createElement("div");
  panel.className = "notice";
  const panelHead = document.createElement("strong");
  panelHead.textContent = "Start with your Muse — right now";
  const panelBody = document.createElement("p");
  panelBody.textContent = "The Muse edition is saved. While your PDF downloads, attach that small file in any Muse chat and say: “Hi Muse, where should I start!” Keep this tab open — the PDF button appears here when it is ready. If it fails, a retry button appears here too, and retrying does not use another download.";
  panel.appendChild(panelHead);
  panel.appendChild(panelBody);
  box.appendChild(panel);
  form.hidden = true;

  if (out.part !== "first") {
    // Legacy full bundle: everything already arrived.
    if (reassurance) reassurance.hidden = true;
    status.textContent = IS_IOS_SAFARI
      ? "Your PDF is ready — tap the button to save it."
      : "Your copy is ready — thank you for being an early reader.";
    return;
  }

  status.textContent = "Your Muse edition is ready — the PDF is on its way.";
  // One PDF per response, sequentially: purchased language first,
  // then English (receiver's pdfEditions order). Each anchor renders
  // as its file arrives; a failed edition gets its own retry and
  // does not block the next edition.
  let pdfEditions = Array.isArray(out.pdfEditions) && out.pdfEditions.length
    ? out.pdfEditions.slice()
    : (function () {
        const lang = String(out.edition || "en").split("-")[0].toLowerCase();
        const list = lang && lang !== "muse" ? [lang] : [];
        if (list.indexOf("en") === -1) list.push("en");
        return list;
      })();
  const pdfState = {}; // edition -> "ready" | "failed"
  function updatePdfStatus() {
    const states = pdfEditions.map(function (ed) { return pdfState[ed]; });
    if (states.every(function (st) { return st === "ready"; })) {
      if (reassurance) reassurance.hidden = true;
      status.textContent = pdfEditions.length > 1
        ? "All your PDFs are ready — tap each button to save it."
        : "Your PDF is ready — tap the button to save it.";
    } else if (states.indexOf("failed") !== -1 &&
               states.every(function (st) { return st === "ready" || st === "failed"; })) {
      if (reassurance) reassurance.hidden = true;
      status.textContent = "One PDF didn't arrive — retry it below; it won't use another download.";
    }
  }
  async function fetchEdition(ed, slot, step) {
    if (reassurance) reassurance.hidden = false;
    try {
      const res = await postRedeem(Object.assign({}, data, { part: "edition", edition: ed }));
      if (!res.ok) throw new Error(res.error || "edition failed");
      if (!res.downloadUrl) throw new Error("edition failed");
      slot.querySelectorAll("[data-pdf-waiting]").forEach(function (el) { el.remove(); });
      slot.querySelectorAll("[data-pdf-retry]").forEach(function (el) { el.remove(); });
      slot.querySelectorAll("[data-pdf-file]").forEach(function (el) { el.remove(); });
      // Real visible anchor to the Drive download URL, tapped by the
      // reader directly. NO programmatic .click() on this leg, on any
      // platform: it fires after an async fetch, outside the gesture
      // chain, and iOS Safari drops it silently.
      renderFiles(slot, [{ edition: res.edition || ed, fileName: res.fileName, downloadUrl: res.downloadUrl }], false, "pdf-file", step);
      pdfState[ed] = "ready";
      const anchor = slot.querySelector("[data-pdf-file]");
      if (anchor) anchor.scrollIntoView({ block: "center" });
    } catch (err) {
      pdfState[ed] = "failed";
      slot.querySelectorAll("[data-pdf-waiting]").forEach(function (el) { el.remove(); });
      if (!slot.querySelector("[data-pdf-retry]")) {
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "btn";
        retry.style.display = "block";
        retry.style.margin = "0.5rem 0";
        retry.setAttribute("data-pdf-retry", ed);
        const retryLabel = document.createElement("span");
        retryLabel.textContent = "Retry the PDF download";
        retry.appendChild(retryLabel);
        retry.appendChild(document.createTextNode(" (" + ed.toUpperCase() + ")"));
        retry.addEventListener("click", async function () {
          retry.disabled = true;
          await fetchEdition(ed, slot, step);
          retry.disabled = false;
          updatePdfStatus();
        });
        slot.appendChild(retry);
      }
    }
    updatePdfStatus();
  }
  // All step slots up front, with waiting placeholders: Step 2/3
  // are visible from the first second, so nobody leaves after
  // Step 1 thinking that was the whole book.
  const pdfSlots = pdfEditions.map(function (ed, i) {
    const slot = document.createElement("div");
    const waiting = document.createElement("p");
    waiting.className = "notice";
    waiting.setAttribute("data-pdf-waiting", ed);
    const wLabel = document.createElement("strong");
    wLabel.textContent = "Step " + (i + 2) + " \u2014 preparing your PDF\u2026";
    waiting.appendChild(wLabel);
    waiting.appendChild(document.createTextNode(" (" + ed.toUpperCase() + ")"));
    slot.appendChild(waiting);
    restSlot.appendChild(slot);
    return slot;
  });
  (async function fetchPdfs() {
    for (let i = 0; i < pdfEditions.length; i++) {
      const ed = pdfEditions[i];
      await fetchEdition(ed, pdfSlots[i], i + 2);
      if (pdfEditions.length > 1 && pdfState[ed] === "ready" &&
          pdfEditions.some(function (e) { return !pdfState[e]; })) {
        status.textContent = "Fetching the next PDF…";
      }
    }
    updatePdfStatus();
  })();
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
