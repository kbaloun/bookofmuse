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

async function postRedeem(data, timeoutMs) {
  /* Per-leg timeout (QA 16-21): a hung Apps Script leg used to
     leave the form busy forever with no retry. Abort and surface
     it; callers decide retry (edition legs auto-retry once —
     they count no extra code use; the first leg does not
     auto-retry, because a lost response may already have
     counted a use, so that retry stays a deliberate tap). */
  const ctrl = ("AbortController" in window) ? new AbortController() : null;
  const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 45000) : null;
  try {
    const res = await fetch(REDEEM_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      signal: ctrl ? ctrl.signal : undefined,
      body: JSON.stringify(data),
    });
    return await res.json();
  } catch (err) {
    if (err && err.name === "AbortError") {
      const timeoutErr = new Error("redeem leg timed out");
      timeoutErr.name = "TimeoutError";
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}


/* Instagram/Meta in-app browsers append ?fbclid= to outbound
 * links; on a GCS signed URL that breaks the signature
 * (Saurabh, Dec 23, 2026). Route PDF downloads through our own
 * dl.html with the signed URL encoded, so tracking params land
 * on dl.html (ignored) and never touch the signed URL. */
function wrapDownloadUrl(url) {
  try {
    var u = new URL(url);
    /* Fail closed: non-HTTPS (http:, javascript:, data:) never
       becomes a tappable download href. */
    if (u.protocol !== "https:") return "#";
    var b64 = btoa(unescape(encodeURIComponent(url)))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return "dl.html?t=" + b64;
  } catch (e) { return "#"; }
}

// Download-click beacon (Dec 24, 2026): fire-and-forget tap log;
// identity read from the form fields the reader already filled in.
function clickBeacon(edition) {
  try {
    var v = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; };
    var payload = JSON.stringify({ action: 'download-click', edition: edition,
      path: 'redeem', code: v('r-code').toUpperCase(), name: v('r-name'), email: v('r-email') });
    if (navigator.sendBeacon) navigator.sendBeacon(REDEEM_ENDPOINT, new Blob([payload], { type: 'text/plain;charset=utf-8' }));
    else fetch(REDEEM_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: payload, keepalive: true }).catch(function () {});
  } catch (e) {}
}

/* Signed (GCS) PDF buttons expire in 1 hour (QA pass 22-24): say so
   at the button, with the cure — tap the email link again, which
   mints a fresh one. Same 9-language strings the receiver's stable
   download page uses; Drive-fallback URLs have no expiry and get
   no note. Language: ?lang=, saved locale, then the page itself. */
const EXPIRY_STRINGS = {
  en: "This download button expires in 1 hour. If it stops working, tap the link in your email again to make a fresh one.",
  ja: "このダウンロードボタンは1時間で期限切れになります。使えなくなったら、メールにあるリンクをもう一度タップして新しいものを作ってください。",
  ko: "이 다운로드 버튼은 1시간 뒤 만료돼요. 작동하지 않으면 이메일의 링크를 다시 눌러 새로 만드세요.",
  es: "Este botón de descarga caduca en 1 hora. Si deja de funcionar, toca de nuevo el enlace de tu correo para crear uno nuevo.",
  pt: "Este botão de download expira em 1 hora. Se parar de funcionar, toque de novo no link do seu e-mail para criar um novo.",
  cs: "Toto stahovací tlačítko vyprší za 1 hodinu. Když přestane fungovat, klepni znovu na odkaz ve svém e-mailu a vytvoří se nové.",
  de: "Dieser Download-Button läuft in 1 Stunde ab. Wenn er nicht mehr funktioniert, tippe den Link in deiner E-Mail erneut an, um einen frischen zu erstellen.",
  fr: "Ce bouton de téléchargement expire dans 1 heure. S’il ne fonctionne plus, touchez de nouveau le lien de votre e-mail pour en créer un nouveau.",
  hi: "यह डाउनलोड बटन 1 घंटे में समाप्त हो जाता है। अगर यह काम करना बंद कर दे, तो अपने ईमेल के लिंक को फिर से टैप करके नया बनाएँ।",
};
function expiryText() {
  let lang = "";
  try { lang = new URLSearchParams(location.search).get("lang") || ""; } catch (e) {}
  if (!lang) { try { lang = localStorage.getItem("bom_locale") || ""; } catch (e) {} }
  if (!lang) lang = document.documentElement.lang || "en";
  lang = String(lang).split("-")[0].toLowerCase();
  if (lang === "jp") lang = "ja";
  return EXPIRY_STRINGS[lang] || EXPIRY_STRINGS.en;
}
function isSignedDownload(f) {
  if (!f || typeof f.downloadUrl !== "string" || !f.downloadUrl) return false;
  if (f.downloadUrlExpiresInSeconds) return true;
  return f.downloadUrl.indexOf("storage.googleapis.com") !== -1 &&
    /X-Goog-(Expires|Signature)=/.test(f.downloadUrl);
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
  /* Render guard: a malformed receiver payload (non-array, null
     entries, non-string URLs/editions, missing base64) must not
     throw and strand the reader with no buttons at all. */
  if (!Array.isArray(files)) return;
  files = files.filter(function (f) {
    return f && typeof f === "object" &&
      ((typeof f.downloadUrl === "string" && f.downloadUrl) ||
       (typeof f.base64 === "string" && f.base64));
  });
  files.forEach(function (f, idx) {
    const a = document.createElement("a");
    if (typeof f.downloadUrl === "string" && f.downloadUrl) {
      // PDF leg: direct Drive URL, tapped by the reader. No base64.
      a.href = wrapDownloadUrl(f.downloadUrl);
      a.target = "_blank"; a.rel="noopener"; a.download=f.fileName||"muse-it.pdf";
      a.rel = "noreferrer noopener";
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
    a.addEventListener("click", function () { clickBeacon(f.edition || "en"); });
    a.textContent = labels[f.edition] || ("Download the book (" + String(f.edition || "en").toUpperCase() + " PDF)");
    box.appendChild(a);
    // Desktop keeps the convenience auto-start; iOS Safari blocks
    // gesture-less blob downloads, so there the button waits for a tap.
    if (autoClickFirst && idx === 0 && !IS_IOS_SAFARI) {
      setTimeout(function () { a.click(); }, 50);
    }
  });
  if (files.some(isSignedDownload) && !box.querySelector("[data-expiry-note]")) {
    const expiryNote = document.createElement("p");
    expiryNote.className = "fineprint";
    expiryNote.setAttribute("data-expiry-note", "1");
    expiryNote.textContent = expiryText();
    box.appendChild(expiryNote);
  }
}


/* Saurabh's notification idea (Dec 23, 2026): nobody should have to
 * stare at this page waiting for the PDF button. While PDFs prepare
 * we offer an opt-in "notify me" button — permission is requested
 * only on that tap, never unprompted — and when they land we fire a
 * browser notification (if granted), flash the tab title, and buzz
 * phones that support it. iOS Safari tabs have no Notification API
 * (home-screen apps only), so there the button simply never appears
 * and the title/vibration fallbacks carry it. The emailed code/link
 * remains the leave-and-come-back path. No receiver change. */
const NOTIFY_STRINGS = {
  en: { button: "Notify me when it's ready", ready: "Your PDF is ready — tap the button to save it.", failed: "One PDF didn't arrive — retry it on the page." },
  ja: { button: "準備できたら通知して", ready: "PDFの準備ができました — ボタンをタップして保存してください。", failed: "PDFが届きませんでした — ページで再試行してください。" },
  ko: { button: "준비되면 알려주세요", ready: "PDF가 준비됐습니다 — 버튼을 눌러 저장하세요.", failed: "PDF 하나가 도착하지 않았습니다 — 페이지에서 다시 시도하세요." },
  es: { button: "Avísame cuando esté listo", ready: "Tu PDF está listo — toca el botón para guardarlo.", failed: "Un PDF no llegó — reinténtalo en la página." },
  pt: { button: "Avise-me quando estiver pronto", ready: "Seu PDF está pronto — toque no botão para salvar.", failed: "Um PDF não chegou — tente de novo na página." },
  cs: { button: "Upozorni mě, až to bude hotové", ready: "Vaše PDF je připravené — klepněte na tlačítko a uložte ho.", failed: "Jedno PDF nedorazilo — zkuste to na stránce znovu." },
  fr: { button: "Préviens-moi quand c'est prêt", ready: "Votre PDF est prêt — touchez le bouton pour l'enregistrer.", failed: "Un PDF n'est pas arrivé — réessayez sur la page." },
  de: { button: "Benachrichtige mich, wenn es bereit ist", ready: "Dein PDF ist bereit — tippe auf die Schaltfläche, um es zu speichern.", failed: "Ein PDF ist nicht angekommen — versuch es auf der Seite erneut." },
  hi: { button: "तैयार होने पर मुझे सूचित करें", ready: "आपकी PDF तैयार है — सहेजने के लिए बटन दबाएँ।", failed: "एक PDF नहीं पहुँची — पेज पर फिर कोशिश करें।" },
};
function notifyStrings() {
  let lang = "";
  try { lang = new URLSearchParams(location.search).get("lang") || ""; } catch (e) {}
  if (!lang) lang = (document.documentElement.lang || "en").split("-")[0];
  return NOTIFY_STRINGS[lang] || NOTIFY_STRINGS.en;
}
const _origTitle = document.title;
let _alertedKind = null;
function alertWhenReady(kind) {
  if (_alertedKind === kind) return;
  _alertedKind = kind;
  const strings = notifyStrings();
  try { if (navigator.vibrate) navigator.vibrate(200); } catch (e) {}
  if (!document.hidden) return;
  document.title = (kind === "ready" ? "\u2713 " : "! ") + strings[kind];
  const restore = function () {
    if (!document.hidden) {
      document.title = _origTitle;
      document.removeEventListener("visibilitychange", restore);
      window.removeEventListener("focus", restore);
    }
  };
  document.addEventListener("visibilitychange", restore);
  window.addEventListener("focus", restore);
  try {
    if ("Notification" in window && Notification.permission === "granted") {
      const n = new Notification("Muse It!", { body: strings[kind], tag: "muse-it-pdf" });
      n.onclick = function () { window.focus(); n.close(); };
    }
  } catch (e) {}
}
function offerNotifyButton(anchor) {
  if (!("Notification" in window) || Notification.permission !== "default") return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn";
  btn.style.display = "block";
  btn.style.margin = "0.5rem 0";
  btn.textContent = notifyStrings().button;
  btn.addEventListener("click", async function () {
    btn.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm === "granted") btn.textContent = "\u2713 " + notifyStrings().button;
      else btn.remove();
    } catch (e) { btn.remove(); }
  });
  anchor.after(btn);
}

let redeemInFlight = false;
/* bfcache restore mid-redemption: the fetch may be dead while
   the flag (and any disabled retry button) survives, leaving a
   form that ignores every tap. Reset busy state on pageshow. */
window.addEventListener("pageshow", function () {
  redeemInFlight = false;
  document.querySelectorAll("[data-pdf-retry]").forEach(function (el) { el.disabled = false; });
  var submitBtn = document.querySelector("#redeem-form button[type='submit']");
  if (submitBtn) submitBtn.disabled = false;
});
document.getElementById("redeem-form").addEventListener("submit", async function (ev) {
  ev.preventDefault();
  if (redeemInFlight) return; // double-click/Enter: one redemption leg only
  redeemInFlight = true;
  const status = document.getElementById("form-status");
  const form = ev.target;
  const reassurance = document.getElementById("redeem-reassurance");

  if (!form.checkValidity()) {
    redeemInFlight = false;
    status.textContent = "Please complete all three fields.";
    form.reportValidity();
    return;
  }

  if (!REDEEM_ENDPOINT) {
    redeemInFlight = false;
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
    out = await postRedeem(Object.assign({}, data, { part: "first" }), 45000);
  } catch (err) {
    redeemInFlight = false;
    if (reassurance) reassurance.hidden = true;
    /* Do not claim the code was not used: on a timeout the
       receiver may have counted it before the response was lost.
       The form is live again — retrying is one tap. */
    status.textContent = (err && err.name === "TimeoutError")
      ? "That took too long and timed out — please tap “Redeem and download” again to retry. If it keeps timing out, email us and we will sort it out."
      : "That didn't go through — please try again in a moment.";
    return;
  }
  if (!out.ok) {
    redeemInFlight = false;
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

  // Remember for return visits (Saurabh, Dec 23, 2026: reopening
  // the page should not mean re-entering everything).
  try { localStorage.setItem("bom_redeem", JSON.stringify({ code: data.code, name: data.name, email: data.email, ts: Date.now() })); } catch (err) {}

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
  /* iOS Safari gets no auto-click, so nothing is saved yet there —
     say "tap Step 1" instead of claiming the file already saved. */
  panelBody.textContent = (IS_IOS_SAFARI
    ? "Tap Step 1 above to save the Muse edition. While your PDF downloads, paste your private Muse link (shown after redeeming) into any Muse chat, or attach that small file and say: “Hi Muse, where should I start!” Keep this tab open — the PDF button appears here when it is ready. If it fails, a retry button appears here too, and retrying does not use another download."
    : "The Muse edition is saved. While your PDF downloads, paste your private Muse link (shown after redeeming) into any Muse chat, or attach that small file and say: “Hi Muse, where should I start!” Keep this tab open — the PDF button appears here when it is ready. If it fails, a retry button appears here too, and retrying does not use another download.");
  panel.appendChild(panelHead);
  panel.appendChild(panelBody);
  if (out.museLink) {
    var museRaw = document.createElement("p");
    museRaw.style.cssText = "font-family:monospace;font-size:13px;word-break:break-all;overflow-wrap:anywhere;background:#f6f1e7;color:#2e2620;padding:10px;border-radius:8px";
    museRaw.textContent = out.museLink;
    panel.appendChild(museRaw);
    var copyBtn = document.createElement("button");
    copyBtn.type = "button"; copyBtn.className = "btn";
    copyBtn.textContent = "Copy my private Muse link";
    var copyStatus = document.createElement("p");
    copyStatus.setAttribute("role", "status");
    copyStatus.setAttribute("aria-live", "polite");
    copyBtn.addEventListener("click", function () {
      function done() {
        copyBtn.textContent = "Copied ✓";
        copyStatus.textContent = "Copied ✓";
      }
      function selectRaw() {
        /* Clipboard denied (in-app browsers do this): select the
           visible link so long-press / Ctrl+C finishes the job,
           and say so instead of failing silently. */
        try {
          var range = document.createRange();
          range.selectNodeContents(museRaw);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        } catch (e) {}
        copyBtn.textContent = "Copy my private Muse link";
        copyStatus.textContent = "Copy didn't work here — the link above is selected: long-press it (or press Ctrl/Cmd+C) to copy, then paste it into Muse.";
        museRaw.scrollIntoView({ block: "center" });
      }
      function fallbackCopy() {
        var ta = document.createElement("textarea");
        ta.value = out.museLink;
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try { ok = document.execCommand("copy"); } catch (e) {}
        ta.remove();
        if (ok) done(); else selectRaw();
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(out.museLink).then(done, fallbackCopy);
      } else {
        fallbackCopy();
      }
    });
    panel.appendChild(copyBtn);
    panel.appendChild(copyStatus);
  }
  box.appendChild(panel);
  form.hidden = true;

  if (out.part !== "first") {
    // Legacy full bundle: everything already arrived.
    redeemInFlight = false;
    if (reassurance) reassurance.hidden = true;
    status.textContent = IS_IOS_SAFARI
      ? "Your PDF is ready — tap the button to save it."
      : "Your copy is ready — thank you for being an early reader.";
    return;
  }

  status.textContent = "Your Muse edition is ready — the PDF is on its way.";
  offerNotifyButton(restSlot);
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
      alertWhenReady("ready");
    } else if (states.indexOf("failed") !== -1 &&
               states.every(function (st) { return st === "ready" || st === "failed"; })) {
      if (reassurance) reassurance.hidden = true;
      status.textContent = "One PDF didn't arrive — retry it below; it won't use another download.";
      alertWhenReady("failed");
    }
  }
  async function fetchEdition(ed, slot, step) {
    if (reassurance) reassurance.hidden = false;
    try {
      let res;
      try {
        res = await postRedeem(Object.assign({}, data, { part: "edition", edition: ed }), 45000);
      } catch (firstErr) {
        /* Edition legs count no extra code use, so one automatic
           retry after a timeout/network failure is safe. */
        await new Promise(function (resolve) { setTimeout(resolve, 2000); });
        res = await postRedeem(Object.assign({}, data, { part: "edition", edition: ed }), 45000);
      }
      if (!res.ok) throw new Error(res.error || "edition failed");
      if (!res.downloadUrl || wrapDownloadUrl(res.downloadUrl) === "#") throw new Error("edition failed");
      slot.querySelectorAll("[data-pdf-waiting]").forEach(function (el) { el.remove(); });
      slot.querySelectorAll("[data-pdf-retry]").forEach(function (el) { el.remove(); });
      slot.querySelectorAll("[data-pdf-file]").forEach(function (el) { el.remove(); });
      slot.querySelectorAll("[data-expiry-note]").forEach(function (el) { el.remove(); });
      // Real visible anchor to the Drive download URL, tapped by the
      // reader directly. NO programmatic .click() on this leg, on any
      // platform: it fires after an async fetch, outside the gesture
      // chain, and iOS Safari drops it silently.
      renderFiles(slot, [{ edition: res.edition || ed, fileName: res.fileName, downloadUrl: res.downloadUrl, downloadUrlExpiresInSeconds: res.downloadUrlExpiresInSeconds }], false, "pdf-file", step);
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
    const elapsed = document.createElement("span");
    elapsed.setAttribute("aria-hidden", "true");
    const t0 = Date.now();
    elapsed.textContent = " \u00b7 0s";
    waiting.appendChild(elapsed);
    const tick = setInterval(function () {
      if (!waiting.isConnected) { clearInterval(tick); return; }
      elapsed.textContent = " \u00b7 " + Math.round((Date.now() - t0) / 1000) + "s";
    }, 1000);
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
  // Strip Meta/Google tracking params Instagram etc. appended, so a
  // copied/shared redeem link stays clean (Dec 23, 2026).
  var dirty = false;
  ["fbclid","gclid","dclid","msclkid","igshid"].forEach(function (k) {
    if (q.has(k)) { q.delete(k); dirty = true; }
  });
  if (dirty && history.replaceState) {
    var qs = q.toString();
    history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
  }
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem("bom_redeem") || "{}"); } catch (err) {}
  if (saved.ts && Date.now() - saved.ts > 30 * 24 * 60 * 60 * 1000) saved = {};
  var urlCode = (q.get("code") || "").trim().toUpperCase();
  // A fresh emailed code must not inherit another person's saved
  // name/email on a shared device (Dec 29 QA).
  if (urlCode && saved.code && urlCode !== String(saved.code).trim().toUpperCase()) {
    saved = { code: saved.code };
  }
  var c = q.get("code") || saved.code, e = q.get("email") || saved.email,
      n = q.get("name") || saved.name;
  var ci = document.getElementById("r-code"), ei = document.getElementById("r-email"),
      ni = document.getElementById("r-name");
  /* Mobile keyboards must not autocorrect a code or an email. */
  if (ci) { ci.setAttribute("autocapitalize", "characters"); ci.setAttribute("autocorrect", "off"); ci.setAttribute("spellcheck", "false"); ci.setAttribute("inputmode", "text"); }
  if (ei) { ei.setAttribute("autocapitalize", "off"); ei.setAttribute("autocorrect", "off"); ei.setAttribute("spellcheck", "false"); ei.setAttribute("inputmode", "email"); }
  if (c && ci) ci.value = c.trim().toUpperCase();
  if (e && ei) ei.value = e.trim();
  if (n && ni) ni.value = n.trim();
})();
