/* Book of Muse — showcase entry actions (Like / Share / Copy link).
 *
 * Wired for every published showcase entry card on community.html.
 * Each card carries data-showcase-entry, an id (which is also its
 * #anchor, so the card's URL is community.html#<id>), and a data-title.
 * The controls inside the card are wired from those attributes, so a
 * new entry only needs its own card markup — no new code.
 *
 * LIKES ARE LOCAL, ON PURPOSE: the site is static and has no showcase
 * backend, so a "like" is stored only in the visitor's own browser
 * (localStorage), and the count shown is that visitor's own like: 1.
 * There is no global counter, no count is ever invented, and nothing
 * is sent anywhere. If a backend arrives later, this is the file to
 * rewire.
 */
(function () {
  var STORE_KEY = "bookofmuse-liked-entries";

  function loadLikes() {
    try {
      var list = JSON.parse(window.localStorage.getItem(STORE_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch (err) {
      return [];
    }
  }

  function saveLikes(list) {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(list));
    } catch (err) {
      /* Private mode and friends: the like still shows for this visit. */
    }
  }

  function wireCard(card) {
    var id = card.id;
    var title = card.getAttribute("data-title") || document.title;
    var url = new URL("#" + id, window.location.href).href;

    /* Like — per-visitor toggle; see the note at the top of this file. */
    var likeBtn = card.querySelector("[data-like]");
    if (likeBtn) {
      var count = likeBtn.querySelector("[data-like-count]");
      var renderLike = function () {
        var liked = loadLikes().indexOf(id) !== -1;
        likeBtn.classList.toggle("liked", liked);
        likeBtn.setAttribute("aria-pressed", liked ? "true" : "false");
        if (count) {
          count.textContent = liked ? "1" : "";
          count.hidden = !liked;
        }
      };
      likeBtn.addEventListener("click", function () {
        var likes = loadLikes();
        var i = likes.indexOf(id);
        if (i === -1) likes.push(id); else likes.splice(i, 1);
        saveLikes(likes);
        renderLike();
      });
      renderLike();
    }

    /* Share — the native share sheet where the browser offers one.
       The plain Facebook / Threads / email links in the markup are
       always present as the fallback. */
    var shareBtn = card.querySelector("[data-share]");
    if (shareBtn && navigator.share) {
      shareBtn.hidden = false;
      shareBtn.addEventListener("click", function () {
        navigator.share({ title: title, text: title + " — Book of Muse", url: url })
          .catch(function () { /* Visitor closed the share sheet — fine. */ });
      });
    }

    /* Copy link — Clipboard API, with a pre-clipboard fallback. */
    var copyBtn = card.querySelector("[data-copy-link]");
    if (copyBtn) {
      var status = card.querySelector("[data-copy-status]");
      var timer = null;
      var done = function () {
        if (!status) return;
        status.textContent = "Link copied";
        window.clearTimeout(timer);
        timer = window.setTimeout(function () { status.textContent = ""; }, 2500);
      };
      var fallbackCopy = function () {
        var ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "");
        ta.style.position = "absolute";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); done(); } catch (err) { /* Nothing more to try. */ }
        document.body.removeChild(ta);
      };
      copyBtn.addEventListener("click", function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(done, fallbackCopy);
        } else {
          fallbackCopy();
        }
      });
    }
  }

  document.querySelectorAll("[data-showcase-entry]").forEach(wireCard);
})();
