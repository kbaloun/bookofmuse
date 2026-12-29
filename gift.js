/* Gift checkout (Dec 29, 2026 QA): one rail decision, double-submit
 * guard, inline errors, sender/recipient languages kept separate.
 * Paddle carries recipient fields in customData. Stripe Payment Links
 * cannot prefill custom fields from the URL, so Stripe buyers are told
 * plainly to re-enter recipient/language/message at checkout; the
 * site form values are kept only as a local reminder, never trusted
 * for fulfillment (receiver reads Stripe custom_fields). */
(function () {
  var form = document.getElementById('gift-form');
  if (!form) return;
  var pageLang = (document.documentElement.lang || 'en').split('-')[0].toLowerCase();
  var VALID_LANGS = ['en','ja','ko','es','pt','cs','de','fr','hi'];
  function validLang(x) {
    var l = String(x || '').toLowerCase().split('-')[0];
    if (l === 'jp') l = 'ja';
    return VALID_LANGS.indexOf(l) !== -1 ? l : null;
  }
  /* Root /gift/?lang=ja: the recipient-language default (the
     sender page itself stays in its own language). Invalid
     values are ignored. */
  var queryLang = null;
  if (/^\/gift\/?$/.test(location.pathname)) {
    try { queryLang = validLang(new URLSearchParams(location.search).get('lang')); } catch (e) {}
  }
  var recipientDefault = queryLang || pageLang;
  var STRINGS = {
    en: { note: 'At checkout, the email asked for is yours — the sender. The recipient is the address entered above; the book goes to them.', stripe: 'Stripe will ask again for the recipient email, their language, and your message — please enter the same details there. That checkout entry is what sends the gift.', bad: 'Please enter a valid recipient email.', soon: 'Gift checkout could not open — please try again in a moment.', long: 'For Stripe checkout, please shorten the gift message to 255 characters or less.', confirm: 'Please check before paying: the book will be sent to {email}.', typo: 'Did you mean {suggestion}? Fix it above, or press the gift button again to send to {email} exactly as typed.', opening: 'Opening secure checkout…' },
    ja: { note: '決済時に聞かれるメールアドレスは、送り主であるあなたのものです。受取人は上に入力したアドレスで、本はその人に届きます。', stripe: 'Stripeでも受取人のメールアドレス、言語、メッセージを聞かれます。同じ内容を入力してください。ギフトはその入力で送られます。', bad: '受取人の有効なメールアドレスを入力してください。', soon: 'ギフトの決済を開けませんでした。しばらくしてからもう一度お試しください。', long: 'Stripe決済では、ギフトメッセージを255文字以内に短くしてください。', confirm: 'お支払いの前にご確認ください。本は {email} に送られます。', typo: '{suggestion} の間違いではありませんか？上で直すか、もう一度ボタンを押すと {email} にそのまま送られます。', opening: '安全な決済を開いています…' },
    ko: { note: '결제 시 묻는 이메일은 보내는 분인 당신의 이메일입니다. 받는 분은 위에 입력하신 주소이며, 책은 그분께 갑니다.', stripe: 'Stripe에서도 받는 분의 이메일, 언어, 메시지를 묻습니다. 같은 내용을 입력해 주세요. 선물은 그 입력으로 보내집니다.', bad: '받는 분의 유효한 이메일을 입력해 주세요.', soon: '선물 결제를 열 수 없었습니다. 잠시 후 다시 확인해 주세요.', long: 'Stripe 결제에서는 선물 메시지를 255자 이하로 줄여 주세요.', confirm: '결제 전에 확인해 주세요: 책은 {email}로 보내집니다.', typo: '{suggestion}를 뜻하신 건가요? 위에서 고치거나, 선물 버튼을 다시 누르면 {email}로 그대로 보내집니다.', opening: '안전한 결제를 여는 중…' },
    es: { note: 'Al pagar, el correo que se pide es el tuyo — el del remitente. El destinatario es la dirección que escribiste arriba; el libro va a esa persona.', stripe: 'Stripe volverá a pedir el correo del destinatario, su idioma y tu mensaje: escribe los mismos datos allí. Esa entrada es la que envía el regalo.', bad: 'Escribe un correo válido del destinatario.', soon: 'No se pudo abrir el pago del regalo; vuelve a intentarlo en un momento.', long: 'Para pagar con Stripe, acorta el mensaje de regalo a 255 caracteres o menos.', confirm: 'Comprueba antes de pagar: el libro se enviará a {email}.', typo: '¿Querías decir {suggestion}? Corrígelo arriba o pulsa de nuevo el botón para enviarlo a {email} tal como está escrito.', opening: 'Abriendo el pago seguro…' },
    pt: { note: 'No checkout, o e-mail pedido é o seu — o do remetente. O destinatário é o endereço que você digitou acima; o livro vai para essa pessoa.', stripe: 'O Stripe pedirá de novo o e-mail do destinatário, o idioma e sua mensagem: digite os mesmos dados lá. É essa entrada que envia o presente.', bad: 'Digite um e-mail válido do destinatário.', soon: 'Não foi possível abrir o pagamento do presente; tente de novo daqui a pouco.', long: 'Para o checkout do Stripe, encurte a mensagem do presente para 255 caracteres ou menos.', confirm: 'Confira antes de pagar: o livro será enviado para {email}.', typo: 'Você quis dizer {suggestion}? Corrija acima ou toque de novo no botão para enviar para {email} exatamente como digitado.', opening: 'Abrindo o pagamento seguro…' },
    cs: { note: 'Při placení se ptáme na váš e-mail — e-mail odesílatele. Příjemce je adresa, kterou jste zadali výše; kniha jde jemu.', stripe: 'Stripe se znovu zeptá na e-mail příjemce, jeho jazyk a váš vzkaz — zadejte tam stejné údaje. Dárek odešle právě tento záznam.', bad: 'Zadejte platný e-mail příjemce.', soon: 'Platbu za dárek se nepodařilo otevřít — zkuste to prosím za chvíli znovu.', long: 'Pro platbu přes Stripe prosím zkraťte vzkaz na 255 znaků nebo méně.', confirm: 'Před platbou prosím zkontrolujte: kniha bude odeslána na {email}.', typo: 'Mysleli jste {suggestion}? Opravte to výše, nebo stiskněte tlačítko znovu a odešle se na {email} přesně tak, jak je napsáno.', opening: 'Otevírám bezpečnou platbu…' },
    fr: { note: 'Au paiement, l’e-mail demandé est le vôtre — celui de l’expéditeur. Le destinataire est l’adresse saisie ci-dessus ; le livre va à cette personne.', stripe: 'Stripe demandera à nouveau l’e-mail du destinataire, sa langue et votre message : saisissez les mêmes informations. C’est cette saisie qui envoie le cadeau.', bad: 'Saisissez un e-mail de destinataire valide.', soon: 'Le paiement du cadeau n’a pas pu s’ouvrir — réessayez dans un instant.', long: 'Pour le paiement Stripe, raccourcissez le message à 255 caractères ou moins.', confirm: 'Vérifiez avant de payer : le livre sera envoyé à {email}.', typo: 'Vouliez-vous dire {suggestion} ? Corrigez ci-dessus, ou appuyez à nouveau sur le bouton pour envoyer à {email} tel quel.', opening: 'Ouverture du paiement sécurisé…' },
    de: { note: 'An der Kasse wird nach deiner E-Mail gefragt — der des Absenders. Der Empfänger ist die Adresse, die du oben eingegeben hast; das Buch geht an diese Person.', stripe: 'Stripe fragt noch einmal nach E-Mail, Sprache und Nachricht für die beschenkte Person — gib dort dieselben Angaben ein. Dieser Eintrag sendet das Geschenk.', bad: 'Bitte gib eine gültige E-Mail der beschenkten Person ein.', soon: 'Die Geschenk-Kasse konnte nicht geöffnet werden — bitte versuch es gleich noch einmal.', long: 'Bitte kürze die Geschenknachricht für Stripe auf höchstens 255 Zeichen.', confirm: 'Bitte vor dem Bezahlen prüfen: Das Buch wird an {email} gesendet.', typo: 'Meintest du {suggestion}? Korrigiere es oben, oder drücke die Schaltfläche erneut, um genau an {email} zu senden.', opening: 'Sichere Kasse wird geöffnet…' },
    hi: { note: 'चेकआउट पर जो ईमेल माँगा जाता है वह आपका है — भेजने वाले का। प्राप्तकर्ता वही पता है जो आपने ऊपर दर्ज किया; किताब उन्हीं को जाएगी।', stripe: 'Stripe फिर से प्राप्तकर्ता का ईमेल, उनकी भाषा और आपका संदेश पूछेगा — वही जानकारी वहाँ दर्ज करें। उपहार उसी प्रविष्टि से भेजा जाता है।', bad: 'कृपया प्राप्तकर्ता का सही ईमेल दर्ज करें।', soon: 'उपहार चेकआउट नहीं खुल सका — कृपया थोड़ी देर बाद फिर कोशिश करें।', long: 'Stripe चेकआउट के लिए कृपया उपहार संदेश 255 अक्षरों या उससे कम करें।', confirm: 'भुगतान से पहले जाँच लें: किताब {email} पर भेजी जाएगी।', typo: 'क्या आपका मतलब {suggestion} था? ऊपर ठीक करें, या उपहार बटन फिर दबाएँ तो {email} पर ठीक वैसा ही भेजा जाएगा।', opening: 'सुरक्षित चेकआउट खुल रहा है…' }
  };
  var t = STRINGS[pageLang] || STRINGS.en;
  function storageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  /* One rail decision, identical to buy-smart.js /
     paddle-checkout.js: forced family (data-rail) first, then
     ?rail= pin, Japanese edition, remembered pin, then region
     from the same effectiveLocale() logic. */
  function effectiveLocale() {
    var saved = null;
    try { saved = localStorage.getItem('bom_locale'); } catch (e) {}
    if (saved) return saved;
    var nav = (navigator.language || '').toLowerCase();
    if (nav) {
      if (nav === 'en-us') return 'en-US';
      var lang = nav.split('-')[0];
      var byLang = { ja: 'ja-JP', ko: 'ko-KR', es: 'es-MX', pt: 'pt-BR', cs: 'cs-CZ', fr: 'fr-FR', de: 'de-DE', hi: 'hi-IN' };
      if (byLang[lang]) return byLang[lang];
      if (lang !== 'en') return 'en-GB'; /* unknown non-English locale: Paddle MoR, not Stripe */
      var region = nav.split('-')[1];
      if (region === 'gb') return 'en-GB';
      if (region === 'ca') return 'en-CA';
      if (region === 'au') return 'en-AU';
      if (region === 'sg') return 'en-SG';
      if (region && region !== 'us') return 'en-GB';
      return 'en-US';
    }
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    var TZ = {
      'Asia/Tokyo': 'ja-JP', 'Asia/Seoul': 'ko-KR', 'Europe/Berlin': 'de-DE', 'Europe/Vienna': 'de-DE',
      'Europe/Zurich': 'de-DE', 'Europe/Paris': 'fr-FR', 'Europe/Prague': 'cs-CZ',
      'Europe/Madrid': 'es-MX', 'America/Mexico_City': 'es-MX', 'America/Sao_Paulo': 'pt-BR',
      'Asia/Singapore': 'en-SG', 'Asia/Kolkata': 'hi-IN', 'Asia/Calcutta': 'hi-IN',
      'Europe/London': 'en-GB'
    };
    if (TZ[tz]) return TZ[tz];
    if (/^Australia\//.test(tz)) return 'en-AU';
    if (/^America\/(Toronto|Vancouver|Winnipeg|Halifax|St_Johns|Edmonton|Regina|Whitehorse|Yellowknife)$/.test(tz)) return 'en-CA';
    return 'en-US';
  }
  function decideRail() {
    var forced = document.documentElement.getAttribute('data-rail');
    if (forced === 'stripe' || forced === 'paddle') return forced;
    var pin = null;
    try { pin = new URLSearchParams(location.search).get('rail'); } catch (e) {}
    if (pin === 'stripe' || pin === 'paddle') { storageSet('bom-rail', pin); return pin; }
    if (document.documentElement.getAttribute('data-edition') === 'ja') return 'paddle';
    pin = storageGet('bom-rail');
    if (pin === 'stripe' || pin === 'paddle') return pin;
    return effectiveLocale() === 'en-US' ? 'stripe' : 'paddle';
  }
  var rail = decideRail();
  var note = document.getElementById('gift-checkout-email-note');
  if (!note) {
    note = document.createElement('p');
    note.id = 'gift-checkout-email-note';
    note.style.cssText = 'background:#fff3c4;color:#2e2620;border-left:4px solid #ffcf3f;padding:0.6em 0.8em;margin:1em 0;overflow-wrap:anywhere;';
    var btn0 = form.querySelector('button[type="submit"]');
    if (btn0) form.insertBefore(note, btn0); else form.appendChild(note);
  }
  note.textContent = t.note + (rail === 'stripe' ? ' ' + t.stripe : '');
  var emailInput = document.getElementById('gift-email');
  var langInput = document.getElementById('gift-lang');
  var msgInput = document.getElementById('gift-msg');
  /* Recipient is someone else: never autofill the sender's own
     address into it (QA 16-21). HTML carries this too; set it here
     so a stale cached page variant cannot reintroduce it. */
  if (emailInput) {
    emailInput.setAttribute('autocomplete', 'off');
    emailInput.setAttribute('autocorrect', 'off');
    emailInput.setAttribute('autocapitalize', 'off');
    emailInput.setAttribute('spellcheck', 'false');
  }
  /* Pre-pay confirmation line: the one irreversible fact on this
     page is where the book goes, so say it back before payment,
     and nudge on common domain typos (gmial.com, .con, ...). */
  var confirmLine = document.getElementById('gift-confirm');
  if (!confirmLine) {
    confirmLine = document.createElement('p');
    confirmLine.id = 'gift-confirm';
    /* No aria-live here: it updates on every keystroke, which a
       screen reader would announce character by character. */
    confirmLine.removeAttribute('aria-live');
    confirmLine.style.cssText = 'font-weight:700;margin:0.8em 0;overflow-wrap:anywhere;';
    var btn1 = form.querySelector('button[type="submit"]');
    if (btn1) form.insertBefore(confirmLine, btn1); else form.appendChild(confirmLine);
  }
  confirmLine.removeAttribute('aria-live');
  var typoConfirmedFor = '';
  function typoSuggestion(em) {
    var parts = String(em || '').split('@');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return '';
    var fixes = {
      'gmial.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmali.com': 'gmail.com',
      'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.co': 'gmail.com',
      'gmail.cm': 'gmail.com', 'googlemail.con': 'googlemail.com',
      'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmail.co': 'hotmail.com',
      'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.co': 'yahoo.com',
      'icloud.co': 'icloud.com', 'outlook.co': 'outlook.com', 'live.co': 'live.com',
      'aol.co': 'aol.com', 'protonmail.co': 'protonmail.com'
    };
    if (fixes[parts[1]]) return parts[0] + '@' + fixes[parts[1]];
    var m = parts[1].match(/^(.+)\.(con|cmo|ocm|comm|nett|ogr)$/);
    if (m) return parts[0] + '@' + m[1] + '.' + (m[2] === 'nett' ? 'net' : m[2] === 'ogr' ? 'org' : 'com');
    return '';
  }
  function updateConfirm() {
    var em = emailInput ? emailInput.value.trim().toLowerCase() : '';
    if (!em) { confirmLine.textContent = ''; return; }
    var sug = typoSuggestion(em);
    confirmLine.textContent = t.confirm.replace('{email}', em) +
      (sug ? ' ' + t.typo.replace('{suggestion}', sug).replace('{email}', em) : '');
  }
  var userEdited = {};
  [emailInput, langInput, msgInput].forEach(function (el) {
    if (!el) return;
    el.addEventListener('input', function () {
      typoConfirmedFor = ''; userEdited[el.id] = true; saveDraft(); updateConfirm();
    });
    el.addEventListener('change', function () {
      userEdited[el.id] = true; saveDraft(); updateConfirm();
    });
  });
  /* Draft restore: a buyer bounced back from Stripe/Paddle (or a
     reload mid-checkout) should not retype the recipient. Only
     into an untouched form, only for a day — a stale draft naming
     last week's recipient is worse than an empty form. Cleared
     on completion (paddle event here; thanks-session.js clears
     the Stripe path when the gift is confirmed). */
  function clearDraft() { try { localStorage.removeItem('bom-gift'); } catch (e) {} }
  /* Persist as they type, not only on submit: a Paddle open failure,
     reload, or back-navigation before submit must not lose the
     recipient/language/message prefill (ja gift, Dec 29). */
  function saveDraft() {
    storageSet('bom-gift', JSON.stringify({
      recipient_email: emailInput ? emailInput.value.trim().toLowerCase() : '',
      recipient_edition: langInput ? langInput.value : pageLang,
      message: msgInput ? msgInput.value : '',
      page_lang: pageLang,
      ts: Date.now()
    }));
  }
  function restoreDraft() {
    /* Page language is the default, always: a draft left on the
       Japanese gift page must not make the German gift page default
       to Japanese (Dec 29). Reset to the page default first; only
       a draft saved on this same page language may override it
       (that was the buyer's own recipient-language choice here). */
    if (langInput && !userEdited['gift-lang'] && validLang(recipientDefault)) {
      langInput.value = recipientDefault;
    }
    var d = null;
    try { d = JSON.parse(storageGet('bom-gift') || 'null'); } catch (e) {}
    /* A poisoned/corrupt draft (hand-edited localStorage, another
       tool) must never break the form: only a plain object with
       string fields and a known recipient edition is restored.
       In particular recipient_edition is checked against the
       language list, never interpolated into a selector. */
    if (!d || typeof d !== 'object' || Array.isArray(d)) return;
    if (typeof d.ts === 'number' && Date.now() - d.ts > 24 * 60 * 60 * 1000) { clearDraft(); return; }
    /* A draft from a different page language is a different gift
       context: restore nothing from it here. It stays stored, so
       returning to that page within the day still restores it. */
    if (d.page_lang && d.page_lang !== pageLang) return;
    /* Each field independently, never over a field the buyer has
       touched this visit — browser autofill of the email used to
       block language/message restore entirely. Legacy drafts (no
       page_lang, saved before scoping) restore email/message but
       never the language — page language wins. */
    if (emailInput && !emailInput.value && !userEdited['gift-email'] &&
        typeof d.recipient_email === 'string' && d.recipient_email) {
      emailInput.value = d.recipient_email;
    }
    if (!queryLang && d.page_lang === pageLang && langInput && !userEdited['gift-lang'] &&
        validLang(d.recipient_edition)) {
      langInput.value = validLang(d.recipient_edition);
    }
    if (msgInput && !msgInput.value && !userEdited['gift-msg'] &&
        typeof d.message === 'string' && d.message) {
      msgInput.value = d.message;
    }
    updateConfirm();
  }
  restoreDraft();
  /* Price display must match what checkout will charge. The static
     HTML price ($5, or ¥800 on the Japanese pages) is only one
     country's price: Paddle charges by the buyer's country, so a
     German gift page opened from Japan showed $5 and charged ¥800
     (Dec 29). On the Paddle rail, replace the static token with a
     placeholder immediately, then with Paddle's own IP-localized
     PricePreview total for the gift price. If the preview fails,
     show no price rather than a wrong one. Stripe rail keeps the
     static $5 — that Payment Link really charges $5. */
  (function localizePrice() {
    if (rail !== 'paddle') return;
    /* Placeholder is ellipsis + a private-use marker, and only
       that exact sequence is a token: a bare ellipsis in the copy
       must never be eaten. */
    var TOKEN = /\$5(?:\.00)?|¥800|800\s*円|…\uE003/g;
    var targets = [];
    var h1 = document.querySelector('h1');
    if (h1) targets.push(h1);
    var btn = form.querySelector('button[type="submit"]');
    if (btn) targets.push(btn);
    function swapText(el, replacement) {
      var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (TOKEN.test(node.nodeValue)) {
          TOKEN.lastIndex = 0;
          node.nodeValue = node.nodeValue.replace(TOKEN, replacement)
            .replace(/\s{2,}/g, ' ').replace(/\s*—\s*$/, '');
        }
        TOKEN.lastIndex = 0;
      }
    }
    function swapAll(replacement) {
      targets.forEach(function (el) { swapText(el, replacement); });
      if (TOKEN.test(document.title)) {
        TOKEN.lastIndex = 0;
        document.title = document.title.replace(TOKEN, replacement)
          .replace(/\s{2,}/g, ' ').replace(/\s*—\s*$/, '');
      }
      TOKEN.lastIndex = 0;
    }
    /* Placeholder first: never leave a possibly-wrong price up
       while the preview loads. */
    swapAll('…\uE003');
    var tries = 0;
    (function attempt() {
      /* paddle-checkout.js is deferred, so BomPaddle may not exist
         yet when this script runs; wait for it briefly. */
      if (window.BomPaddle && window.BomPaddle.previewPrice) {
        window.BomPaddle.previewPrice('gift-5').then(function (formatted) {
          if (formatted) {
            /* Site style: $5 not $5.00; keep real cents otherwise. */
            swapAll(formatted.replace(/\.00$/, ''));
          } else {
            swapAll('');
          }
        });
        return;
      }
      if (++tries > 50) { swapAll(''); return; }
      setTimeout(attempt, 100);
    })();
  })();
  var inFlight = false;
  function setBusy(busy) {
    inFlight = busy;
    var btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = busy;
    form.setAttribute('aria-busy', busy ? 'true' : 'false');
  }
  function clearOpening() {
    var st = document.getElementById('gift-note');
    if (st && (st.textContent === t.opening ||
               st.textContent === 'Opening secure checkout…')) {
      st.textContent = '';
    }
  }
  window.addEventListener('bom-paddle-closed', function () { setBusy(false); clearOpening(); restoreDraft(); });
  window.addEventListener('bom-paddle-error', function () {
    setBusy(false); clearOpening(); restoreDraft();
    var st = document.getElementById('gift-note');
    if (st) { st.setAttribute('role', 'alert'); st.textContent = t.soon; }
  });
  window.addEventListener('bom-paddle-completed', function () { clearDraft(); setBusy(false); });
  window.addEventListener('bom-paddle-status', function () {
    var st = document.getElementById('gift-note');
    if (st && inFlight) st.textContent = t.opening;
  });
  /* bfcache: Back from checkout restores this page with the submit
     button still disabled and inFlight still true — a dead form.
     pageshow fires on that restore (and on first load, harmlessly). */
  window.addEventListener('pageshow', function () {
    setBusy(false);
    clearOpening();
    restoreDraft();
    updateConfirm();
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (inFlight) return;
    var em = document.getElementById('gift-email').value.trim().toLowerCase();
    var lang = document.getElementById('gift-lang').value;
    var msg = document.getElementById('gift-msg').value.trim();
    var status = document.getElementById('gift-note');
    if (status) { status.setAttribute('role', 'alert'); status.textContent = ''; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) {
      if (status) status.textContent = t.bad;
      document.getElementById('gift-email').focus();
      return;
    }
    if (rail === 'stripe' && msg.length > 255) {
      if (status) status.textContent = t.long;
      document.getElementById('gift-msg').focus();
      return;
    }
    /* Typo gate: a suspected domain typo needs one deliberate
       second press — the gift goes to whatever address is typed,
       and there is no undo after payment. */
    var sug = typoSuggestion(em);
    if (sug && typoConfirmedFor !== em) {
      typoConfirmedFor = em;
      updateConfirm();
      if (status) status.textContent = t.typo.replace('{suggestion}', sug).replace('{email}', em);
      document.getElementById('gift-email').focus();
      return;
    }
    updateConfirm();
    setBusy(true);
    if (status) status.textContent = t.opening;
    storageSet('bom-gift', JSON.stringify({ recipient_email: em, recipient_edition: lang, message: msg, page_lang: pageLang, ts: Date.now() }));
    storageSet('bom-edition', lang);
    if (rail === 'paddle') {
      if (window.BomPaddle && window.BomPaddle.openCheckout) {
        window.BomPaddle.openCheckout('gift-5', {
          gift: true, gift_recipient_email: em, gift_language: lang,
          gift_message: msg, recipient_email: em, recipient_edition: lang,
          edition: lang, buyer_language: pageLang, sender_lang: pageLang
        }).then(function (ok) {
          if (!ok) { setBusy(false); if (status) status.textContent = t.soon; }
        }).catch(function () {
          setBusy(false); if (status) status.textContent = t.soon;
        });
      } else {
        setBusy(false); if (status) status.textContent = t.soon;
      }
      return;
    }
    var url = (window.BOM_BUY && BOM_BUY.STRIPE_GIFT_5) || '';
    if (!url || url.indexOf('PENDING') >= 0) {
      setBusy(false); if (status) status.textContent = t.soon; return;
    }
    try {
      var u = new URL(url);
      u.searchParams.set('locale', pageLang);
      var q = new URLSearchParams(location.search);
      q.forEach(function (v, k) { if (/^utm_/.test(k) || k === 'ref') u.searchParams.set(k, v); });
      url = u.toString();
    } catch (err) {}
    window.location.href = url;
  });
})();
