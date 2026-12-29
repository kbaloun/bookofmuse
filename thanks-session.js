/* Book of Muse — thank-you page session door (Dec 20, 2026).
 *
 * A direct buyer lands here from checkout carrying a proof in the
 * URL: ?cs=<Stripe Checkout Session id> (the payment link's success
 * URL carries {CHECKOUT_SESSION_ID}) or ?txn=<Paddle transaction id>
 * (paddle-checkout.js appends it). This script presents the proof to
 * the paid-fulfillment receiver (BOM_BUY.FULFILLMENT_ENDPOINT), which
 * verifies the payment with the processor server-side — the ID alone
 * proves nothing — and, on a verified answer, returns the buyer's
 * edition files (base64, the same payload shape redeem.js handles).
 * The direct-download buttons render ABOVE the download-code buttons
 * that thanks-downloads.js put in the same block, in the same
 * edition order: purchased language, then English, then Muse.
 *
 * The emailed download code stays the backup path and is never
 * burned by this flow; gifts and KDP claims keep the code path.
 *
 * While FULFILLMENT_ENDPOINT is empty (receiver not deployed yet),
 * or when the page carries no proof, this script does nothing at
 * all. On any failure it leaves the existing buttons in place and
 * shows one gentle line pointing at the emailed code. Direct
 * buttons are rendered ONLY from a verified receiver response.
 */
(function () {
  var cfg = window.BOM_BUY;
  if (!cfg) return;

  var params = new URLSearchParams(window.location.search);
  var cs = params.get('cs');
  var txn = params.get('txn');
  var rail = cs ? 'stripe' : (txn ? 'paddle' : null);
  var proof = cs || txn;
  var tierParam = (params.get('tier') || '').toLowerCase();
  var isGift = params.get('gift') === '1' || tierParam === 'gift-5' || tierParam === 'gift';

  var host = document.getElementById('downloads');
  if (!host) return;

  /* Gift sender: their own download/add-on/share/review sections
     are wrong here. thanks.html pre-hides them before paint when
     the URL says gift; hide again here so the failure paths below
     (no proof, receiver down) cannot resurrect them. */
  function hideGiftSections() {
    document.documentElement.classList.add('bom-gift');
    ['your-downloads','addon-offer','share-purchase','review-notice','thanks-form','goodreads-step'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
  }
  if (isGift) hideGiftSections();

  // No proof (e.g. Paddle's plain successUrl won the redirect race
  // before Dec 23, 2026): static buttons stay disabled and the
  // buyer is pointed at the emailed prefilled link instead of an
  // empty redeem form. A gift sender gets gift wording instead —
  // they have no download code of their own to look for, and this
  // page must not claim the gift was sent before verification.
  var GIFT_FALLBACK = {
    en: 'We could not confirm your gift on this page yet, so we cannot say it was sent. Please check your inbox (and spam folder) for your receipt, and ask your recipient whether Muse It! arrived. If nothing arrives, reply to that email or write to karel@safertogether.us and we will sort it out. Please do not buy the gift again.',
    ja: 'このページではまだギフトを確認できていないため、送信されたとは言えません。受信箱（迷惑メールフォルダも）で領収書をご確認のうえ、受取人に Muse It! が届いたかお尋ねください。何も届いていない場合は、そのメールに返信するか karel@safertogether.us へご連絡ください。対応します。ギフトをもう一度購入しないでください。',
    ko: '이 페이지에서는 아직 선물을 확인하지 못해 보냈다고 말할 수 없습니다. 받은편지함(스팸함도)에서 영수증을 확인하고, 받는 분께 Muse It!이 도착했는지 물어봐 주세요. 아무것도 도착하지 않으면 그 이메일에 답장하거나 karel@safertogether.us로 연락 주세요. 해결해 드릴게요. 선물을 다시 구매하지 마세요.',
    es: 'Aún no pudimos confirmar tu regalo en esta página, así que no podemos decir que se envió. Revisa tu bandeja de entrada (y la carpeta de spam) para ver tu recibo y pregunta a tu destinatario si Muse It! llegó. Si no llega nada, responde a ese correo o escribe a karel@safertogether.us y lo resolvemos. No vuelvas a comprar el regalo.',
    pt: 'Ainda não conseguimos confirmar seu presente nesta página, então não podemos dizer que foi enviado. Verifique sua caixa de entrada (e a pasta de spam) para ver seu recibo e pergunte ao destinatário se o Muse It! chegou. Se nada chegar, responda a esse e-mail ou escreva para karel@safertogether.us e resolvemos. Não compre o presente de novo.',
    cs: 'Váš dárek se na této stránce zatím nepodařilo potvrdit, takže nemůžeme říct, že byl odeslán. Zkontrolujte prosím svou schránku (i složku se spamem), zda tam je vaše potvrzení, a zeptejte se příjemce, zda Muse It! dorazil. Pokud nic nepřijde, odpovězte na ten e-mail nebo napište na karel@safertogether.us a vyřešíme to. Prosím nekupujte dárek znovu.',
    fr: "Nous n'avons pas encore pu confirmer votre cadeau sur cette page, nous ne pouvons donc pas dire qu'il a été envoyé. Vérifiez votre boîte de réception (et le dossier spam) pour votre reçu et demandez à votre destinataire si Muse It! est arrivé. Si rien n'arrive, répondez à cet e-mail ou écrivez à karel@safertogether.us et nous réglerons cela. N'achetez pas le cadeau à nouveau.",
    de: 'Wir konnten dein Geschenk auf dieser Seite noch nicht bestätigen, also können wir nicht sagen, dass es gesendet wurde. Bitte prüfe deinen Posteingang (und den Spam-Ordner) auf deine Bestätigung und frag die beschenkte Person, ob Muse It! angekommen ist. Wenn nichts ankommt, antworte auf diese E-Mail oder schreib an karel@safertogether.us, dann klären wir es. Bitte kaufe das Geschenk nicht noch einmal.',
    hi: 'इस पेज पर हम अभी आपका उपहार पक्का नहीं कर सके, इसलिए यह नहीं कह सकते कि वह भेजा गया। कृपया अपने इनबॉक्स (और स्पैम फ़ोल्डर) में अपनी रसीद देखें और प्राप्तकर्ता से पूछें कि Muse It! पहुँचा या नहीं। अगर कुछ न आए, तो उस ईमेल का जवाब दें या karel@safertogether.us पर लिखें, हम ठीक कर देंगे। कृपया उपहार दोबारा न खरीदें।'
  };
  /* Non-gift failure (QA Dec 29): never a bare "check email" — the
     buyer needs the spam check, a support address, and an explicit
     do-not-rebuy, in their language where we have it. */
  var DOWNLOAD_FALLBACK = {
    en: 'We could not confirm your download on this page yet. Please check your inbox (and spam folder) for your download code and prefilled download link, and use the link there. If nothing arrives, email karel@safertogether.us and we will sort it out. Please do not buy again.',
    ja: '\u3053\u306e\u30da\u30fc\u30b8\u3067\u306f\u307e\u3060\u30c0\u30a6\u30f3\u30ed\u30fc\u30c9\u3092\u78ba\u8a8d\u3067\u304d\u307e\u305b\u3093\u3067\u3057\u305f\u3002\u53d7\u4fe1\u7bb1\uff08\u8ff7\u60d1\u30e1\u30fc\u30eb\u30d5\u30a9\u30eb\u30c0\u3082\uff09\u3067\u30c0\u30a6\u30f3\u30ed\u30fc\u30c9\u30b3\u30fc\u30c9\u3068\u5165\u529b\u6e08\u307f\u30ea\u30f3\u30af\u3092\u3054\u78ba\u8a8d\u306e\u3046\u3048\u3001\u305d\u306e\u30ea\u30f3\u30af\u3092\u3054\u5229\u7528\u304f\u3060\u3055\u3044\u3002\u5c4a\u3044\u3066\u3044\u306a\u3044\u5834\u5408\u306f karel@safertogether.us \u307e\u3067\u30e1\u30fc\u30eb\u3057\u3066\u304f\u3060\u3055\u3044\u3002\u5bfe\u5fdc\u3057\u307e\u3059\u3002\u3082\u3046\u4e00\u5ea6\u8cfc\u5165\u3057\u306a\u3044\u3067\u304f\u3060\u3055\u3044\u3002',
    ko: '\uc774 \ud398\uc774\uc9c0\uc5d0\uc11c\ub294 \uc544\uc9c1 \ub2e4\uc6b4\ub85c\ub4dc\ub97c \ud655\uc778\ud558\uc9c0 \ubabb\ud588\uc2b5\ub2c8\ub2e4. \ubc1b\uc740\ud3b8\uc9c0\ud568(\uc2a4\ud338\ud568\ub3c4)\uc5d0\uc11c \ub2e4\uc6b4\ub85c\ub4dc \ucf54\ub4dc\uc640 \ub9c1\ud06c\ub97c \ud655\uc778\ud574 \uadf8 \ub9c1\ud06c\ub97c \uc0ac\uc6a9\ud574 \uc8fc\uc138\uc694. \ub3c4\ucc29\ud558\uc9c0 \uc54a\uc73c\uba74 karel@safertogether.us\ub85c \uc774\uba54\uc77c \uc8fc\uc138\uc694. \ud574\uacb0\ud574 \ub4dc\ub9b4\uac8c\uc694. \ub2e4\uc2dc \uad6c\ub9e4\ud558\uc9c0 \ub9c8\uc138\uc694.',
    es: 'A\u00fan no pudimos confirmar tu descarga en esta p\u00e1gina. Revisa tu bandeja de entrada (y la carpeta de spam) para ver tu c\u00f3digo de descarga y tu enlace ya completado, y usa ese enlace. Si no llega nada, escribe a karel@safertogether.us y lo resolvemos. No vuelvas a comprar.',
    pt: 'Ainda n\u00e3o conseguimos confirmar seu download nesta p\u00e1gina. Verifique sua caixa de entrada (e a pasta de spam) para ver seu c\u00f3digo de download e seu link j\u00e1 preenchido, e use esse link. Se nada chegar, envie um e-mail para karel@safertogether.us e resolvemos. N\u00e3o compre de novo.',
    cs: 'Va\u0161e sta\u017een\u00ed se na t\u00e9to str\u00e1nce zat\u00edm nepoda\u0159ilo potvrdit. Zkontrolujte pros\u00edm svou schr\u00e1nku (i slo\u017eku se spamem), zda tam je v\u00e1\u0161 k\u00f3d ke sta\u017een\u00ed a p\u0159edvypln\u011bn\u00fd odkaz, a pou\u017eijte ten odkaz. Pokud nic nep\u0159ijde, napi\u0161te na karel@safertogether.us a vy\u0159e\u0161\u00edme to. Pros\u00edm nekupujte znovu.',
    fr: "Nous n'avons pas encore pu confirmer votre t\u00e9l\u00e9chargement sur cette page. V\u00e9rifiez votre bo\u00eete de r\u00e9ception (et le dossier spam) pour votre code de t\u00e9l\u00e9chargement et votre lien d\u00e9j\u00e0 rempli, et utilisez ce lien. Si rien n'arrive, \u00e9crivez \u00e0 karel@safertogether.us et nous r\u00e9glerons cela. N'achetez pas \u00e0 nouveau.",
    de: 'Wir konnten deinen Download auf dieser Seite noch nicht best\u00e4tigen. Bitte pr\u00fcfe deinen Posteingang (und den Spam-Ordner) auf deinen Downloadcode und deinen vorausgef\u00fcllten Download-Link und nutze den Link dort. Wenn nichts ankommt, schreib an karel@safertogether.us, dann kl\u00e4ren wir es. Bitte kaufe nicht noch einmal.',
    hi: '\u0907\u0938 \u092a\u0947\u091c \u092a\u0930 \u0939\u092e \u0905\u092d\u0940 \u0906\u092a\u0915\u093e \u0921\u093e\u0909\u0928\u0932\u094b\u0921 \u092a\u0915\u094d\u0915\u093e \u0928\u0939\u0940\u0902 \u0915\u0930 \u0938\u0915\u0947\u0964 \u0915\u0943\u092a\u092f\u093e \u0905\u092a\u0928\u0947 \u0907\u0928\u092c\u0949\u0915\u094d\u0938 (\u0914\u0930 \u0938\u094d\u092a\u0948\u092e \u092b\u094b\u0932\u094d\u0921\u0930) \u092e\u0947\u0902 \u0905\u092a\u0928\u093e \u0921\u093e\u0909\u0928\u0932\u094b\u0921 \u0915\u094b\u0921 \u0914\u0930 \u092a\u0939\u0932\u0947 \u0938\u0947 \u092d\u0930\u093e \u0932\u093f\u0902\u0915 \u0926\u0947\u0916\u0947\u0902, \u0914\u0930 \u0935\u0939\u0940 \u0932\u093f\u0902\u0915 \u0907\u0938\u094d\u0924\u0947\u092e\u093e\u0932 \u0915\u0930\u0947\u0902\u0964 \u0905\u0917\u0930 \u0915\u0941\u091b \u0928 \u0906\u090f, \u0924\u094b karel@safertogether.us \u092a\u0930 \u0908\u092e\u0947\u0932 \u0915\u0930\u0947\u0902, \u0939\u092e \u0920\u0940\u0915 \u0915\u0930 \u0926\u0947\u0902\u0917\u0947\u0964 \u0915\u0943\u092a\u092f\u093e \u0926\u094b\u092c\u093e\u0930\u093e \u0928 \u0916\u0930\u0940\u0926\u0947\u0902\u0964'
  };
  function fallbackText() {
    if (isGift) return GIFT_FALLBACK[pickLang()] || GIFT_FALLBACK.en;
    return DOWNLOAD_FALLBACK[pickLang()] || DOWNLOAD_FALLBACK.en;
  }
  function fallback(text) {
    if (isGift) {
      hideGiftSections();
      var main = document.querySelector('main');
      var note = document.getElementById('gift-fallback-note');
      if (!note && main) {
        note = document.createElement('p');
        note.id = 'gift-fallback-note';
        note.setAttribute('role', 'status');
        var h1 = main.querySelector('h1');
        if (h1 && h1.parentNode) h1.parentNode.insertBefore(note, h1.nextSibling);
        else main.insertBefore(note, main.firstChild);
      }
      if (note) note.textContent = text || fallbackText();
      return;
    }
    /* Terminal failure: the disabled static Step buttons carry no
       code and can never work here — hide the dead controls. */
    var dead = host.querySelectorAll('a[data-static-download], :scope > .muse-hint');
    for (var di = 0; di < dead.length; di++) dead[di].style.display = 'none';
    var loading = document.getElementById('downloads-loading');
    if (loading) loading.textContent = text || fallbackText();
  }

  /* Page language for the strings below: receiver's buyerLang first,
     then ?lang=, saved locale, then the page itself. */
  function pickLang(preferred) {
    var langs = [preferred, params.get('lang')];
    try { langs.push(localStorage.getItem('bom_locale')); } catch (e) {}
    langs.push(document.documentElement.lang, navigator.language, 'en');
    for (var i = 0; i < langs.length; i++) {
      var l = String(langs[i] || '').split('-')[0].toLowerCase();
      if (l === 'jp') l = 'ja';
      if (['en','ja','ko','es','pt','cs','fr','de','hi'].indexOf(l) !== -1) return l;
    }
    return 'en';
  }
  /* Gift email failed (QA pass 22-24): payment verified, recipient
     got NOTHING. Never the yellow "Sent!" banner here. */
  var GIFT_EMAIL_FAILED = {
    en: 'Your payment is confirmed, but the gift email to {email} could not be sent \u2014 your recipient has not received Muse It! yet. Please email karel@safertogether.us and we will resend it. Please do not buy the gift again.',
    ja: '\u304a\u652f\u6255\u3044\u306f\u78ba\u8a8d\u3067\u304d\u307e\u3057\u305f\u304c\u3001{email} \u3078\u306e\u30ae\u30d5\u30c8\u30e1\u30fc\u30eb\u3092\u9001\u4fe1\u3067\u304d\u307e\u305b\u3093\u3067\u3057\u305f\u3002\u53d7\u53d6\u4eba\u306f\u307e\u3060\u300eMuse It!\u300f\u3092\u53d7\u3051\u53d6\u3063\u3066\u3044\u307e\u305b\u3093\u3002karel@safertogether.us \u307e\u3067\u30e1\u30fc\u30eb\u3057\u3066\u304f\u3060\u3055\u3044\u3002\u518d\u9001\u3057\u307e\u3059\u3002\u3082\u3046\u4e00\u5ea6\u8cfc\u5165\u3057\u306a\u3044\u3067\u304f\u3060\u3055\u3044\u3002',
    ko: '\uacb0\uc81c\ub294 \ud655\uc778\ub410\uc9c0\ub9cc {email}\ub85c \ubcf4\ub0b4\ub294 \uc120\ubb3c \uc774\uba54\uc77c\uc744 \ubc1c\uc1a1\ud558\uc9c0 \ubabb\ud588\uc2b5\ub2c8\ub2e4. \ubc1b\ub294 \ubd84\uc740 \uc544\uc9c1 Muse It!\uc744 \ubc1b\uc9c0 \ubabb\ud588\uc5b4\uc694. karel@safertogether.us\ub85c \uc774\uba54\uc77c \uc8fc\uc2dc\uba74 \ub2e4\uc2dc \ubcf4\ub0b4\ub4dc\ub9b4\uac8c\uc694. \ub2e4\uc2dc \uad6c\ub9e4\ud558\uc9c0 \ub9c8\uc138\uc694.',
    es: 'Tu pago est\u00e1 confirmado, pero no se pudo enviar el correo del regalo a {email}: tu destinatario a\u00fan no ha recibido Muse It!. Escribe a karel@safertogether.us y lo reenviaremos. No vuelvas a comprar el regalo.',
    pt: 'Seu pagamento est\u00e1 confirmado, mas n\u00e3o foi poss\u00edvel enviar o e-mail do presente para {email} \u2014 seu destinat\u00e1rio ainda n\u00e3o recebeu o Muse It!. Envie um e-mail para karel@safertogether.us e reenviaremos. N\u00e3o compre o presente de novo.',
    cs: 'Platba je potvrzen\u00e1, ale e-mail s d\u00e1rkem na adresu {email} se nepoda\u0159ilo odeslat \u2014 v\u00e1\u0161 p\u0159\u00edjemce Muse It! zat\u00edm nedostal. Napi\u0161te na karel@safertogether.us a po\u0161leme ho znovu. D\u00e1rek pros\u00edm nekupujte znovu.',
    fr: "Votre paiement est confirm\u00e9, mais l'e-mail du cadeau \u00e0 {email} n'a pas pu \u00eatre envoy\u00e9 \u2014 votre destinataire n'a pas encore re\u00e7u Muse It ! \u00c9crivez \u00e0 karel@safertogether.us et nous le renverrons. N'achetez pas le cadeau \u00e0 nouveau.",
    de: 'Deine Zahlung ist best\u00e4tigt, aber die Geschenk-E-Mail an {email} konnte nicht gesendet werden \u2014 dein Empf\u00e4nger hat Muse It! noch nicht erhalten. Schreib an karel@safertogether.us, dann senden wir sie erneut. Bitte kaufe das Geschenk nicht noch einmal.',
    hi: '\u0906\u092a\u0915\u093e \u092d\u0941\u0917\u0924\u093e\u0928 \u092a\u0915\u094d\u0915\u093e \u0939\u094b \u0917\u092f\u093e \u0939\u0948, \u0932\u0947\u0915\u093f\u0928 {email} \u092a\u0930 \u0909\u092a\u0939\u093e\u0930 \u0935\u093e\u0932\u093e \u0908\u092e\u0947\u0932 \u0928\u0939\u0940\u0902 \u092d\u0947\u091c\u093e \u091c\u093e \u0938\u0915\u093e \u2014 \u0906\u092a\u0915\u0947 \u092a\u094d\u0930\u093e\u092a\u094d\u0924\u0915\u0930\u094d\u0924\u093e \u0915\u094b Muse It! \u0905\u092d\u0940 \u0928\u0939\u0940\u0902 \u092e\u093f\u0932\u093e \u0939\u0948\u0964 \u0915\u0943\u092a\u092f\u093e karel@safertogether.us \u092a\u0930 \u0908\u092e\u0947\u0932 \u0915\u0930\u0947\u0902, \u0939\u092e \u092b\u093f\u0930 \u092d\u0947\u091c \u0926\u0947\u0902\u0917\u0947\u0964 \u0909\u092a\u0939\u093e\u0930 \u0926\u094b\u092c\u093e\u0930\u093e \u0928 \u0916\u0930\u0940\u0926\u0947\u0902\u0964'
  };
  /* Gift not confirmed sent (giftConfirmed === false, no definite
     email failure): say exactly that, no more. */
  var GIFT_UNCONFIRMED = {
    en: 'Your payment is confirmed, but we could not confirm that the gift email to {email} was sent. Please ask your recipient whether it arrived; if not, email karel@safertogether.us and we will resend it. Please do not buy the gift again.',
    ja: '\u304a\u652f\u6255\u3044\u306f\u78ba\u8a8d\u3067\u304d\u307e\u3057\u305f\u304c\u3001{email} \u3078\u306e\u30ae\u30d5\u30c8\u30e1\u30fc\u30eb\u304c\u9001\u4fe1\u3055\u308c\u305f\u304b\u78ba\u8a8d\u3067\u304d\u307e\u305b\u3093\u3067\u3057\u305f\u3002\u53d7\u53d6\u4eba\u306b\u5c4a\u3044\u3066\u3044\u308b\u304b\u3054\u78ba\u8a8d\u304f\u3060\u3055\u3044\u3002\u5c4a\u3044\u3066\u3044\u306a\u3051\u308c\u3070 karel@safertogether.us \u307e\u3067\u30e1\u30fc\u30eb\u3057\u3066\u304f\u3060\u3055\u3044\u3002\u518d\u9001\u3057\u307e\u3059\u3002\u3082\u3046\u4e00\u5ea6\u8cfc\u5165\u3057\u306a\u3044\u3067\u304f\u3060\u3055\u3044\u3002',
    ko: '\uacb0\uc81c\ub294 \ud655\uc778\ub410\uc9c0\ub9cc {email}\ub85c \uc120\ubb3c \uc774\uba54\uc77c\uc774 \ubc1c\uc1a1\ub410\ub294\uc9c0 \ud655\uc778\ud558\uc9c0 \ubabb\ud588\uc2b5\ub2c8\ub2e4. \ubc1b\ub294 \ubd84\uaed8 \ub3c4\ucc29\ud588\ub294\uc9c0 \ud655\uc778\ud574 \uc8fc\uc138\uc694. \ub3c4\ucc29\ud558\uc9c0 \uc54a\uc558\ub2e4\uba74 karel@safertogether.us\ub85c \uc774\uba54\uc77c \uc8fc\uc2dc\uba74 \ub2e4\uc2dc \ubcf4\ub0b4\ub4dc\ub9b4\uac8c\uc694. \ub2e4\uc2dc \uad6c\ub9e4\ud558\uc9c0 \ub9c8\uc138\uc694.',
    es: 'Tu pago est\u00e1 confirmado, pero no pudimos confirmar que el correo del regalo a {email} se haya enviado. Pregunta a tu destinatario si lleg\u00f3; si no, escribe a karel@safertogether.us y lo reenviaremos. No vuelvas a comprar el regalo.',
    pt: 'Seu pagamento est\u00e1 confirmado, mas n\u00e3o conseguimos confirmar que o e-mail do presente para {email} foi enviado. Pergunte ao seu destinat\u00e1rio se chegou; se n\u00e3o, envie um e-mail para karel@safertogether.us e reenviaremos. N\u00e3o compre o presente de novo.',
    cs: 'Platba je potvrzen\u00e1, ale nepoda\u0159ilo se potvrdit, \u017ee e-mail s d\u00e1rkem na adresu {email} byl odesl\u00e1n. Zeptejte se pros\u00edm p\u0159\u00edjemce, zda dorazil; pokud ne, napi\u0161te na karel@safertogether.us a po\u0161leme ho znovu. D\u00e1rek pros\u00edm nekupujte znovu.',
    fr: "Votre paiement est confirm\u00e9, mais nous n'avons pas pu confirmer que l'e-mail du cadeau \u00e0 {email} a \u00e9t\u00e9 envoy\u00e9. Demandez \u00e0 votre destinataire s'il est arriv\u00e9 ; sinon, \u00e9crivez \u00e0 karel@safertogether.us et nous le renverrons. N'achetez pas le cadeau \u00e0 nouveau.",
    de: 'Deine Zahlung ist best\u00e4tigt, aber wir konnten nicht best\u00e4tigen, dass die Geschenk-E-Mail an {email} gesendet wurde. Frag bitte deinen Empf\u00e4nger, ob sie angekommen ist; wenn nicht, schreib an karel@safertogether.us, dann senden wir sie erneut. Bitte kaufe das Geschenk nicht noch einmal.',
    hi: '\u0906\u092a\u0915\u093e \u092d\u0941\u0917\u0924\u093e\u0928 \u092a\u0915\u094d\u0915\u093e \u0939\u094b \u0917\u092f\u093e \u0939\u0948, \u0932\u0947\u0915\u093f\u0928 \u0939\u092e \u092a\u0915\u094d\u0915\u093e \u0928\u0939\u0940\u0902 \u0915\u0930 \u0938\u0915\u0947 \u0915\u093f {email} \u092a\u0930 \u0909\u092a\u0939\u093e\u0930 \u0935\u093e\u0932\u093e \u0908\u092e\u0947\u0932 \u092d\u0947\u091c\u093e \u0917\u092f\u093e\u0964 \u0915\u0943\u092a\u092f\u093e \u0905\u092a\u0928\u0947 \u092a\u094d\u0930\u093e\u092a\u094d\u0924\u0915\u0930\u094d\u0924\u093e \u0938\u0947 \u092a\u0942\u091b\u0947\u0902 \u0915\u093f \u0935\u0939 \u092a\u0939\u0941\u0901\u091a\u093e \u092f\u093e \u0928\u0939\u0940\u0902; \u0905\u0917\u0930 \u0928\u0939\u0940\u0902, \u0924\u094b karel@safertogether.us \u092a\u0930 \u0908\u092e\u0947\u0932 \u0915\u0930\u0947\u0902, \u0939\u092e \u092b\u093f\u0930 \u092d\u0947\u091c \u0926\u0947\u0902\u0917\u0947\u0964 \u0909\u092a\u0939\u093e\u0930 \u0926\u094b\u092c\u093e\u0930\u093e \u0928 \u0916\u0930\u0940\u0926\u0947\u0902\u0964'
  };
  /* Buyer's own backup-code email failed: downloads/code above are
     real, the email is not \u2014 never "was sent to". */
  var EMAIL_FAILED = {
    en: 'Your purchase is confirmed, but we could not send the download-code email to {email}. Please email karel@safertogether.us and we will resend it. Please do not buy again.',
    ja: '\u3054\u8cfc\u5165\u306f\u78ba\u8a8d\u3067\u304d\u307e\u3057\u305f\u304c\u3001{email} \u3078\u306e\u30c0\u30a6\u30f3\u30ed\u30fc\u30c9\u30b3\u30fc\u30c9\u306e\u30e1\u30fc\u30eb\u3092\u9001\u4fe1\u3067\u304d\u307e\u305b\u3093\u3067\u3057\u305f\u3002karel@safertogether.us \u307e\u3067\u30e1\u30fc\u30eb\u3057\u3066\u304f\u3060\u3055\u3044\u3002\u518d\u9001\u3057\u307e\u3059\u3002\u3082\u3046\u4e00\u5ea6\u8cfc\u5165\u3057\u306a\u3044\u3067\u304f\u3060\u3055\u3044\u3002',
    ko: '\uad6c\ub9e4\ub294 \ud655\uc778\ub410\uc9c0\ub9cc {email}\ub85c \ub2e4\uc6b4\ub85c\ub4dc \ucf54\ub4dc \uc774\uba54\uc77c\uc744 \ubc1c\uc1a1\ud558\uc9c0 \ubabb\ud588\uc2b5\ub2c8\ub2e4. karel@safertogether.us\ub85c \uc774\uba54\uc77c \uc8fc\uc2dc\uba74 \ub2e4\uc2dc \ubcf4\ub0b4\ub4dc\ub9b4\uac8c\uc694. \ub2e4\uc2dc \uad6c\ub9e4\ud558\uc9c0 \ub9c8\uc138\uc694.',
    es: 'Tu compra est\u00e1 confirmada, pero no pudimos enviar el correo con el c\u00f3digo de descarga a {email}. Escribe a karel@safertogether.us y lo reenviaremos. No vuelvas a comprar.',
    pt: 'Sua compra est\u00e1 confirmada, mas n\u00e3o conseguimos enviar o e-mail com o c\u00f3digo de download para {email}. Envie um e-mail para karel@safertogether.us e reenviaremos. N\u00e3o compre de novo.',
    cs: 'N\u00e1kup je potvrzen\u00fd, ale e-mail s k\u00f3dem ke sta\u017een\u00ed na adresu {email} se nepoda\u0159ilo odeslat. Napi\u0161te na karel@safertogether.us a po\u0161leme ho znovu. Pros\u00edm nekupujte znovu.',
    fr: "Votre achat est confirm\u00e9, mais nous n'avons pas pu envoyer l'e-mail avec le code de t\u00e9l\u00e9chargement \u00e0 {email}. \u00c9crivez \u00e0 karel@safertogether.us et nous le renverrons. N'achetez pas \u00e0 nouveau.",
    de: 'Dein Kauf ist best\u00e4tigt, aber die E-Mail mit dem Downloadcode an {email} konnte nicht gesendet werden. Schreib an karel@safertogether.us, dann senden wir sie erneut. Bitte kaufe nicht noch einmal.',
    hi: '\u0906\u092a\u0915\u0940 \u0916\u0930\u0940\u0926 \u092a\u0915\u094d\u0915\u0940 \u0939\u094b \u0917\u0908 \u0939\u0948, \u0932\u0947\u0915\u093f\u0928 {email} \u092a\u0930 \u0921\u093e\u0909\u0928\u0932\u094b\u0921-\u0915\u094b\u0921 \u0935\u093e\u0932\u093e \u0908\u092e\u0947\u0932 \u0928\u0939\u0940\u0902 \u092d\u0947\u091c\u093e \u091c\u093e \u0938\u0915\u093e\u0964 \u0915\u0943\u092a\u092f\u093e karel@safertogether.us \u092a\u0930 \u0908\u092e\u0947\u0932 \u0915\u0930\u0947\u0902, \u0939\u092e \u092b\u093f\u0930 \u092d\u0947\u091c \u0926\u0947\u0902\u0917\u0947\u0964 \u0926\u094b\u092c\u093e\u0930\u093e \u0928 \u0916\u0930\u0940\u0926\u0947\u0902\u0964'
  };
  /* Signed (GCS) download buttons expire in 1 hour; say so at the
     buttons, with the cure. Reload re-verifies the session and
     mints fresh buttons; the email link does the same. When the
     email itself failed, reload is the only honest cure. */
  var EXPIRY = {
    en: 'These download buttons expire in 1 hour. If a button stops working, reload this page or tap the link in your email again to make fresh buttons.',
    ja: '\u3053\u306e\u30c0\u30a6\u30f3\u30ed\u30fc\u30c9\u30dc\u30bf\u30f3\u306f1\u6642\u9593\u3067\u671f\u9650\u5207\u308c\u306b\u306a\u308a\u307e\u3059\u3002\u4f7f\u3048\u306a\u304f\u306a\u3063\u305f\u3089\u3001\u3053\u306e\u30da\u30fc\u30b8\u3092\u518d\u8aad\u307f\u8fbc\u307f\u3059\u308b\u304b\u3001\u30e1\u30fc\u30eb\u306b\u3042\u308b\u30ea\u30f3\u30af\u3092\u3082\u3046\u4e00\u5ea6\u30bf\u30c3\u30d7\u3057\u3066\u65b0\u3057\u3044\u30dc\u30bf\u30f3\u3092\u4f5c\u3063\u3066\u304f\u3060\u3055\u3044\u3002',
    ko: '\uc774 \ub2e4\uc6b4\ub85c\ub4dc \ubc84\ud2bc\uc740 1\uc2dc\uac04 \ub4a4 \ub9cc\ub8cc\ub3fc\uc694. \uc791\ub3d9\ud558\uc9c0 \uc54a\uc73c\uba74 \uc774 \ud398\uc774\uc9c0\ub97c \uc0c8\ub85c\uace0\uce68\ud558\uac70\ub098 \uc774\uba54\uc77c\uc758 \ub9c1\ud06c\ub97c \ub2e4\uc2dc \ub20c\ub7ec \uc0c8 \ubc84\ud2bc\uc744 \ub9cc\ub4dc\uc138\uc694.',
    es: 'Estos botones de descarga caducan en 1 hora. Si un bot\u00f3n deja de funcionar, recarga esta p\u00e1gina o toca de nuevo el enlace de tu correo para crear botones nuevos.',
    pt: 'Estes bot\u00f5es de download expiram em 1 hora. Se um bot\u00e3o parar de funcionar, recarregue esta p\u00e1gina ou toque de novo no link do seu e-mail para criar bot\u00f5es novos.',
    cs: 'Tato stahovac\u00ed tla\u010d\u00edtka vypr\u0161\u00ed za 1 hodinu. Kdy\u017e tla\u010d\u00edtko p\u0159estane fungovat, obnov tuto str\u00e1nku nebo klepni znovu na odkaz ve sv\u00e9m e-mailu a vytvo\u0159\u00ed se nov\u00e1 tla\u010d\u00edtka.',
    fr: "Ces boutons de t\u00e9l\u00e9chargement expirent dans 1 heure. Si un bouton ne fonctionne plus, rechargez cette page ou touchez de nouveau le lien de votre e-mail pour cr\u00e9er de nouveaux boutons.",
    de: 'Diese Download-Buttons laufen in 1 Stunde ab. Wenn ein Button nicht mehr funktioniert, lade diese Seite neu oder tippe den Link in deiner E-Mail erneut an, um frische Buttons zu erstellen.',
    hi: '\u092f\u0947 \u0921\u093e\u0909\u0928\u0932\u094b\u0921 \u092c\u091f\u0928 1 \u0918\u0902\u091f\u0947 \u092e\u0947\u0902 \u0938\u092e\u093e\u092a\u094d\u0924 \u0939\u094b \u091c\u093e\u0924\u0947 \u0939\u0948\u0902\u0964 \u0905\u0917\u0930 \u0915\u094b\u0908 \u092c\u091f\u0928 \u0915\u093e\u092e \u0915\u0930\u0928\u093e \u092c\u0902\u0926 \u0915\u0930 \u0926\u0947, \u0924\u094b \u0907\u0938 \u092a\u0947\u091c \u0915\u094b \u092b\u093f\u0930 \u0938\u0947 \u0932\u094b\u0921 \u0915\u0930\u0947\u0902 \u092f\u093e \u0905\u092a\u0928\u0947 \u0908\u092e\u0947\u0932 \u0915\u0947 \u0932\u093f\u0902\u0915 \u0915\u094b \u092b\u093f\u0930 \u0938\u0947 \u091f\u0948\u092a \u0915\u0930\u0915\u0947 \u0928\u090f \u092c\u091f\u0928 \u092c\u0928\u093e\u090f\u0902\u0964'
  };
  var EXPIRY_RELOAD_ONLY = {
    en: 'These download buttons expire in 1 hour. If a button stops working, reload this page to make fresh buttons.',
    ja: '\u3053\u306e\u30c0\u30a6\u30f3\u30ed\u30fc\u30c9\u30dc\u30bf\u30f3\u306f1\u6642\u9593\u3067\u671f\u9650\u5207\u308c\u306b\u306a\u308a\u307e\u3059\u3002\u4f7f\u3048\u306a\u304f\u306a\u3063\u305f\u3089\u3001\u3053\u306e\u30da\u30fc\u30b8\u3092\u518d\u8aad\u307f\u8fbc\u307f\u3057\u3066\u65b0\u3057\u3044\u30dc\u30bf\u30f3\u3092\u4f5c\u3063\u3066\u304f\u3060\u3055\u3044\u3002',
    ko: '\uc774 \ub2e4\uc6b4\ub85c\ub4dc \ubc84\ud2bc\uc740 1\uc2dc\uac04 \ub4a4 \ub9cc\ub8cc\ub3fc\uc694. \uc791\ub3d9\ud558\uc9c0 \uc54a\uc73c\uba74 \uc774 \ud398\uc774\uc9c0\ub97c \uc0c8\ub85c\uace0\uce68\ud574 \uc0c8 \ubc84\ud2bc\uc744 \ub9cc\ub4dc\uc138\uc694.',
    es: 'Estos botones de descarga caducan en 1 hora. Si un bot\u00f3n deja de funcionar, recarga esta p\u00e1gina para crear botones nuevos.',
    pt: 'Estes bot\u00f5es de download expiram em 1 hora. Se um bot\u00e3o parar de funcionar, recarregue esta p\u00e1gina para criar bot\u00f5es novos.',
    cs: 'Tato stahovac\u00ed tla\u010d\u00edtka vypr\u0161\u00ed za 1 hodinu. Kdy\u017e tla\u010d\u00edtko p\u0159estane fungovat, obnov tuto str\u00e1nku a vytvo\u0159\u00ed se nov\u00e1 tla\u010d\u00edtka.',
    fr: "Ces boutons de t\u00e9l\u00e9chargement expirent dans 1 heure. Si un bouton ne fonctionne plus, rechargez cette page pour cr\u00e9er de nouveaux boutons.",
    de: 'Diese Download-Buttons laufen in 1 Stunde ab. Wenn ein Button nicht mehr funktioniert, lade diese Seite neu, um frische Buttons zu erstellen.',
    hi: '\u092f\u0947 \u0921\u093e\u0909\u0928\u0932\u094b\u0921 \u092c\u091f\u0928 1 \u0918\u0902\u091f\u0947 \u092e\u0947\u0902 \u0938\u092e\u093e\u092a\u094d\u0924 \u0939\u094b \u091c\u093e\u0924\u0947 \u0939\u0948\u0902\u0964 \u0905\u0917\u0930 \u0915\u094b\u0908 \u092c\u091f\u0928 \u0915\u093e\u092e \u0915\u0930\u0928\u093e \u092c\u0902\u0926 \u0915\u0930 \u0926\u0947, \u0924\u094b \u0907\u0938 \u092a\u0947\u091c \u0915\u094b \u092b\u093f\u0930 \u0938\u0947 \u0932\u094b\u0921 \u0915\u0930\u0915\u0947 \u0928\u090f \u092c\u091f\u0928 \u092c\u0928\u093e\u090f\u0902\u0964'
  };
  function isSignedUrl(url) {
    return typeof url === 'string' &&
      url.indexOf('storage.googleapis.com') !== -1 &&
      /X-Goog-(Expires|Signature)=/.test(url);
  }
  /* Gift not-sent banner: warning styling, recipient address from
     the verified receiver response only. Draft stays saved. */
  function showGiftNotSent(out) {
    hideGiftSections();
    var table = out.emailFailed ? GIFT_EMAIL_FAILED : GIFT_UNCONFIRMED;
    var text = (table[pickLang(out.buyerLang)] || table.en)
      .replace('{email}', out.recipientEmail || out.email || '');
    var banner = document.createElement('p');
    banner.id = 'gift-not-sent-banner';
    banner.setAttribute('role', 'alert');
    banner.textContent = text;
    banner.style.cssText = 'background:#fde8e8;color:#7a1f1f;font-weight:700;font-size:1.1em;line-height:1.4;padding:0.8em 1em;border-radius:10px;margin:1em 0;overflow-wrap:anywhere;';
    var main = document.querySelector('main');
    var h1 = main ? main.querySelector('h1') : null;
    if (h1 && h1.parentNode) h1.parentNode.insertBefore(banner, h1.nextSibling);
    else if (main) main.insertBefore(banner, main.firstChild);
    alertWhenReady(false);
  }

  if (!rail || !proof) { fallback(); return; }

  var endpoint = cfg.FULFILLMENT_ENDPOINT;
  if (!endpoint) { fallback(); return; }

  var box = document.createElement('div');
  box.id = 'session-downloads';
  host.insertBefore(box, host.firstChild);

  var note = document.createElement('p');
  note.className = 'session-note';
  note.setAttribute('role', 'status');
  note.setAttribute('aria-live', 'polite');
  note.textContent = isGift ? 'Confirming your gift…' : 'Confirming your payment…';
  if (isGift) {
    /* #downloads sits inside the pre-hidden #your-downloads, so a
       gift sender would otherwise stare at a blank confirmation. */
    var mainEl = document.querySelector('main');
    var h1El = mainEl ? mainEl.querySelector('h1') : null;
    if (h1El && h1El.parentNode) h1El.parentNode.insertBefore(note, h1El.nextSibling);
    else box.appendChild(note);
  } else {
    box.appendChild(note);
  }


  /* Saurabh's notification idea (Dec 23, 2026), thanks-page half:
   * payment confirmation takes a few seconds; if the buyer tabbed
   * away, flash the tab title and buzz when copies land. No
   * permission prompt here — there was no tap on this page to hang
   * it on, and the wait is short; a notification fires only if
   * permission was already granted elsewhere. Elapsed seconds on
   * the confirming note so the wait never looks stuck. */
  var _origTitle = document.title;
  function alertWhenReady(ok) {
    try { if (navigator.vibrate) navigator.vibrate(200); } catch (e) {}
    if (!document.hidden) return;
    document.title = ok ? '\u2713 Muse It! — ready' : '! Muse It!';
    var restore = function () {
      if (!document.hidden) {
        document.title = _origTitle;
        document.removeEventListener('visibilitychange', restore);
        window.removeEventListener('focus', restore);
      }
    };
    document.addEventListener('visibilitychange', restore);
    window.addEventListener('focus', restore);
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        var n = new Notification('Muse It!', {
          body: ok ? 'Payment confirmed — your copies are ready.' : 'Check your email for your download link.',
          tag: 'muse-it-thanks'
        });
        n.onclick = function () { window.focus(); n.close(); };
      }
    } catch (e) {}
  }
  var _t0 = Date.now();
  var _elapsed = document.createElement('span');
  /* Inside the aria-live note, a per-second tick would be announced
     every second — keep the elapsed counter visual only. */
  _elapsed.setAttribute('aria-hidden', 'true');
  _elapsed.textContent = ' \u00b7 0s';
  note.appendChild(_elapsed);
  var _tick = setInterval(function () {
    if (!_elapsed.isConnected) {
      clearInterval(_tick); return;
    }
    _elapsed.textContent = ' \u00b7 ' + Math.round((Date.now() - _t0) / 1000) + 's';
  }, 1000);


  /* Same fbclid guard as redeem.js (Dec 23, 2026): route signed
   * PDF URLs through dl.html so Meta tracking params appended by
   * in-app browsers cannot break the GCS signature. */
  function wrapDownloadUrl(url) {
    try {
      var u = new URL(url);
      /* Fail closed: a non-HTTPS receiver URL (http:, javascript:,
         data:) is never handed to window.open as-is. */
      if (u.protocol !== 'https:') return '#';
      var b64 = btoa(unescape(encodeURIComponent(url)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return 'dl.html?t=' + b64;
    } catch (e) { return '#'; }
  }

  // Download-click beacon (Dec 24, 2026): fire-and-forget tap log
  // to the download receiver; failure never blocks the download.
  function clickBeacon(edition, code, email) {
    try {
      var payload = JSON.stringify({ action: 'download-click', edition: edition,
        path: 'thanks', code: code || '', email: email || '' });
      var url = 'https://script.google.com/macros/s/AKfycbwhM4uR3Sp6j4a6fRQiRCjy2ohl0Q8muXvijaQf_0pT5AGPJKHulb0lMSJSt4JCFMFj/exec';
      if (navigator.sendBeacon) navigator.sendBeacon(url, new Blob([payload], { type: 'text/plain;charset=utf-8' }));
      else fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: payload, keepalive: true }).catch(function () {});
    } catch (e) {}
  }

  function fail() {
    alertWhenReady(false);
    if (isGift) { note.remove(); fallback(); return; }
    note.textContent = fallbackText();
    fallback();
    var loadingEl = document.getElementById('downloads-loading');
    if (loadingEl) loadingEl.remove();
  }

  // Same base64 -> Blob -> download hand-off as redeem.js.
  function download(file) {
    var bytes = Uint8Array.from(atob(file.base64), function (c) { return c.charCodeAt(0); });
    var blob = new Blob([bytes], { type: file.mimeType || 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.fileName || 'Muse-It';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Same fetch shape as redeem.js: a simple text/plain POST (no
  // preflight) whose JSON response this page MUST read.
  function verifyOnce() {
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 15000) : null;
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      signal: ctrl ? ctrl.signal : undefined,
      body: JSON.stringify({ action: 'verifySession', rail: rail, proof: proof,
        edition: (params.get('edition') || (function () { try { return localStorage.getItem(cfg.EDITION_KEY) || ''; } catch (e) { return ''; } })()),
        lang: params.get('lang') || '', gift: params.get('gift') === '1' })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (out) {
        /* A definitive HTTP answer (bad/unknown/expired proof) will
           not change on retry; transient statuses still retry. */
        if (!res.ok && [400, 401, 403, 404, 410, 422].indexOf(res.status) !== -1) {
          out = (out && typeof out === 'object') ? out : {};
          out.ok = false;
          out.definitive = true;
        }
        return out;
      });
    })
      .then(function (out) { if (timer) clearTimeout(timer); return out; },
            function (err) { if (timer) clearTimeout(timer); throw err; });
  }
  function verifyWithRetry(attempt) {
    return verifyOnce().then(function (out) {
      if (out && out.ok) return out;
      if (out && out.emailFailed) return out;
      /* Definitive verified errors: the receiver has already
         verified what it can verify — retrying only delays the
         fallback the buyer needs to see. */
      if (out && (out.definitive === true || out.retryable === false ||
                  out.verified === true || out.giftConfirmed === false)) return out;
      if (attempt >= 4) return out;
      return new Promise(function (resolve) {
        setTimeout(function () { resolve(verifyWithRetry(attempt + 1)); },
          1500 * Math.pow(2, attempt));
      });
    }, function (err) {
      if (attempt >= 4) throw err;
      return new Promise(function (resolve) {
        setTimeout(function () { resolve(verifyWithRetry(attempt + 1)); },
          1500 * Math.pow(2, attempt));
      });
    });
  }
  verifyWithRetry(0)
    .then(function (out) {
      if (out && (out.gift || isGift) &&
          (out.emailFailed || out.giftConfirmed === false)) {
        note.remove();
        showGiftNotSent(out);
        return;
      }
      if (!out || !out.ok) { fail(); return; }

      /* Meta Pixel Purchase (Dec 24, 2026): fires ONLY on a verified
       * receiver response (out.ok), never on a bare thanks visit.
       * Once per payment proof: localStorage guard + a hashed
       * eventID for Meta-side dedupe. The raw proof (a bearer
       * session/transaction id) is never persisted in storage or
       * sent to Meta — only its hash. Value is the actual charged amount +
       * currency from the receiver (Dec 24, 2026); the USD list price
       * is only the fallback when the actual amount is absent:
       * $3 translated-edition add-on, $5 gift / waitlist, else $8.
       * Tier detection (Dec 24, 2026) reads whatever the receiver
       * sends — out.tier / out.addon / out.amountCents, nested
       * metadata — then a ?tier= on this page's URL; an add-on must
       * never fall back to the $8 book price. */
      try {
        var _ph = 5381;
        for (var _pi = 0; _pi < proof.length; _pi++) {
          _ph = ((_ph << 5) + _ph + proof.charCodeAt(_pi)) >>> 0;
        }
        var _proofHash = _ph.toString(36) + '-' + proof.length;
        var _pk = 'bom-purchase-' + rail + '-' + _proofHash;
        if (window.fbq && !localStorage.getItem(_pk)) {
          var _meta = out.metadata || out.meta || {};
          var _tier = String(out.tier || out.priceTier || _meta.tier ||
            params.get('tier') || '').toLowerCase();
          var _isAddon = out.addon === true || out.isAddon === true ||
            _meta.addon === true || _tier === 'addon-3' ||
            _tier === 'addon' || _tier === 'add-on' ||
            out.amountCents === 300 || _meta.amountCents === 300;
          var _actual = (typeof out.amount === 'number' && out.amount > 0)
            ? out.amount
            : ((typeof out.amountCents === 'number' && out.amountCents > 0)
              ? out.amountCents / 100 : null);
          fbq('track', 'Purchase',
            { content_name: 'Muse It!', content_type: 'product',
              value: _actual !== null ? _actual
                : (_isAddon ? 3
                  : ((out.gift || _tier === 'gift-5' || _tier === 'waitlist-5')
                    ? 5 : 8)),
              currency: _actual !== null ? (out.currency || _meta.currency || 'USD') : 'USD' },
            { eventID: 'bom-' + rail + '-' + _proofHash });
          localStorage.setItem(_pk, '1');
        }
      } catch (e) {}
      if (out.gift && !out.emailFailed && out.giftConfirmed !== false) {
        // Gift confirmation (Karel, Dec 23, 2026): bright banner high
        // on the page, above the steps/code, in the buyer's language.
        var GIFT_STRINGS = {
          en: ['Sent! {email} has Muse It! in their inbox, with your message.', 'Your recipient'],
          ja: ['\u9001\u4fe1\u3057\u307e\u3057\u305f\uff01{email} \u306e\u53d7\u4fe1\u7bb1\u306b\u3001\u3042\u306a\u305f\u306e\u30e1\u30c3\u30bb\u30fc\u30b8\u3068\u4e00\u7dd2\u306b\u300eMuse It!\u300f\u304c\u5c4a\u3044\u3066\u3044\u307e\u3059\u3002', '\u53d7\u53d6\u4eba'],
          ko: ['\ubcf4\ub0c8\uc2b5\ub2c8\ub2e4! {email}\uc758 \ubc1b\uc740\ud3b8\uc9c0\ud568\uc5d0 \ub2f9\uc2e0\uc758 \uba54\uc2dc\uc9c0\uc640 \ud568\uaed8 \u300eMuse It!\u300f\uc774 \ub3c4\ucc29\ud588\uc2b5\ub2c8\ub2e4.', '\ubc1b\ub294 \ubd84'],
          es: ['\u00a1Enviado! {email} tiene Muse It! en su bandeja de entrada, con tu mensaje.', 'Tu destinatario'],
          pt: ['Enviado! {email} tem o Muse It! na caixa de entrada, com a sua mensagem.', 'Seu destinat\u00e1rio'],
          cs: ['Odesl\u00e1no! {email} m\u00e1 Muse It! ve sv\u00e9 schr\u00e1nce i s va\u0161\u00ed zpr\u00e1vou.', 'V\u00e1\u0161 p\u0159\u00edjemce'],
          fr: ['Envoy\u00e9 ! {email} a Muse It! dans sa bo\u00eete de r\u00e9ception, avec votre message.', 'Votre destinataire'],
          de: ['Gesendet! {email} hat Muse It! im Posteingang, zusammen mit deiner Nachricht.', 'Dein Empf\u00e4nger'],
          hi: ['\u092d\u0947\u091c \u0926\u093f\u092f\u093e! {email} \u0915\u0947 \u0907\u0928\u092c\u0949\u0915\u094d\u0938 \u092e\u0947\u0902 \u0906\u092a\u0915\u0947 \u0938\u0902\u0926\u0947\u0936 \u0938\u0939\u093f\u0924 Muse It! \u092a\u0939\u0941\u0901\u091a \u0917\u092f\u093e \u0939\u0948\u0964', '\u0906\u092a\u0915\u0947 \u092a\u094d\u0930\u093e\u092a\u094d\u0924\u0915\u0930\u094d\u0924\u093e']
        };
        var glang = (out.buyerLang || params.get('lang') || '').split('-')[0];
        if (!GIFT_STRINGS[glang]) { try { glang = (localStorage.getItem('bom_locale') || '').split('-')[0]; } catch (e) {} }
        if (!GIFT_STRINGS[glang]) glang = (document.documentElement.lang || navigator.language || 'en').split('-')[0];
        var gs = GIFT_STRINGS[glang] || GIFT_STRINGS.en;
        var banner = document.createElement('p');
        banner.id = 'gift-sent-banner';
        banner.setAttribute('role', 'status');
        banner.textContent = gs[0].replace('{email}', out.recipientEmail || gs[1]);
        if (out.hasMessage === false) banner.textContent = banner.textContent.replace(/, with your message|、あなたのメッセージと一緒に|와 함께|con tu mensaje|com a sua mensagem|i s vaší zprávou|avec votre message|zusammen mit deiner Nachricht|संदेश सहित/, '');
        banner.style.cssText = 'background:#ffcf3f;color:#1a1a1a;font-weight:700;font-size:1.15em;line-height:1.4;padding:0.8em 1em;border-radius:10px;margin:1em 0;overflow-wrap:anywhere;';
        var main = document.querySelector('main');
        var h1 = main ? main.querySelector('h1') : null;
        if (h1 && h1.parentNode) h1.parentNode.insertBefore(banner, h1.nextSibling);
        else if (main) main.insertBefore(banner, main.firstChild);
        note.remove();
        /* Gift confirmed: the saved draft has done its job — clear
           it so the next gift does not start prefilled with this
           recipient (Stripe path; Paddle clears on completion). */
        try { localStorage.removeItem('bom-gift'); } catch (e) {}
        hideGiftSections();
        alertWhenReady(true);
        return;
      }
      if (out.held) {
        // Legacy branch: codes are no longer held (Karel, Dec 20,
        // 2026 — downloads are available right at purchase). A code
        // created before that ruling can still surface here until
        // releaseHeldCodes() frees it.
        if (out.emailFailed) {
          var heldTable = EMAIL_FAILED;
          note.textContent = (heldTable[pickLang(out.buyerLang)] || heldTable.en)
            .replace('{email}', out.email || '');
          return;
        }
        note.textContent =
          'Your purchase is confirmed — thank you. Your download code ' +
          'arrives by email shortly.';
        if (out.email) {
          // The address gets its own element so the sentence around
          // it stays in whole text nodes the dictionary can match —
          // an address interpolated into one string never matches a
          // key (i18n.js translates whole normalized text nodes).
          note.appendChild(document.createTextNode(' It was sent to '));
          var sentTo = document.createElement('span');
          sentTo.textContent = out.email;
          note.appendChild(sentTo);
          note.appendChild(document.createTextNode('.'));
        }
        return;
      }
      var files = out.files || {};
      var present = Object.keys(files);
      if (!present.length) { fail(); return; }
      // Edition order rule: purchased language, English, Muse.
      var lang = null;
      for (var i = 0; i < present.length; i++) {
        if (present[i] !== 'en' && present[i] !== 'muse') { lang = present[i]; break; }
      }
      var ordered = (window.BuyDownloads
        ? BuyDownloads.editionsFor(lang || 'en')
        : present).filter(function (ed) { return files[ed]; });
      alertWhenReady(true);
      note.textContent = 'Payment confirmed — your copies are ready:';
      if (out.code) {
        var codeNote = document.createElement('p');
        codeNote.className = 'session-note';
        codeNote.appendChild(document.createTextNode('Your download code is '));
        var codeEl = document.createElement('strong');
        codeEl.textContent = out.code;
        codeNote.appendChild(codeEl);
        codeNote.appendChild(document.createTextNode(out.emailFailed
          ? ' — please keep it safe.'
          : ' — it is also in your email, already filled in at the link there.'));
        box.appendChild(codeNote);
      }
      ordered.forEach(function (ed, i) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'buy-button download-button';
        b.style.display = 'flex';
        b.style.alignItems = 'center';
        b.style.justifyContent = 'center';
        b.style.minHeight = '48px';
        b.style.width = '100%';
        b.style.boxSizing = 'border-box';
        b.style.margin = '0.5em 0';
        b.textContent = (window.BuyDownloads ? BuyDownloads.stepLabel(ed, i) : 'Download — ' + (cfg.EDITIONS[ed] || ed));
        b.addEventListener('click', function () { clickBeacon(ed, out.code, out.email); var safe = files[ed].driveUrl ? wrapDownloadUrl(files[ed].driveUrl) : '#'; if (safe !== '#') { window.open(safe,'_blank','noopener'); } else if (files[ed].base64) { download(files[ed]); } });
        box.appendChild(b);
        if (ed === 'muse') {
          var hint = document.createElement('p');
          hint.className = 'muse-hint';
          hint.textContent = 'Paste your private Muse link from your email into Muse, or download then attach this file in any Muse chat and say: \u201cHi Muse, where should I start!\u201d';
          box.appendChild(hint);
        }
      });
      var anySigned = ordered.some(function (ed) {
        return isSignedUrl(files[ed].driveUrl) ||
          !!files[ed].downloadUrlExpiresInSeconds;
      }) || !!out.downloadUrlExpiresInSeconds;
      if (anySigned) {
        var expiryTable = out.emailFailed ? EXPIRY_RELOAD_ONLY : EXPIRY;
        var expiryNote = document.createElement('p');
        expiryNote.className = 'session-note';
        expiryNote.setAttribute('data-expiry-note', '1');
        expiryNote.textContent =
          expiryTable[pickLang(out.buyerLang)] || expiryTable.en;
        box.appendChild(expiryNote);
      }
      // Show the buyer the address their backup code went to, while
      // they are still standing here to spot a typo (Karel, Dec 20,
      // 2026). The address comes from the verified receiver
      // response, never from the page URL.
      var loading = document.getElementById('downloads-loading');
      if (loading) loading.remove();
      // Verified direct buttons are rendered above; remove the
      // static placeholder buttons + their hint so buyers never see
      // duplicate Step buttons (Karel, Dec 23, 2026).
      var statics = host.querySelectorAll('a[data-static-download], :scope > .muse-hint');
      for (var li = 0; li < statics.length; li++) statics[li].remove();
      if (out.email && out.emailFailed) {
        var failedNote = document.createElement('p');
        failedNote.className = 'session-note';
        failedNote.setAttribute('role', 'alert');
        failedNote.textContent = (EMAIL_FAILED[pickLang(out.buyerLang)] || EMAIL_FAILED.en)
          .replace('{email}', out.email);
        box.appendChild(failedNote);
      } else if (out.email) {
        var mailNote = document.createElement('p');
        mailNote.className = 'session-note';
        // Same node split as the held note above: sentence fragment,
        // the address in its own element, then the rest — each part
        // a whole text node the dictionary can translate.
        mailNote.appendChild(document.createTextNode(
          'Your backup download code was sent to '));
        var addr = document.createElement('span');
        addr.textContent = out.email;
        mailNote.appendChild(addr);
        mailNote.appendChild(document.createTextNode(
          '. If that address looks wrong, email ' +
          'karel@safertogether.us and we will reissue your code.'));
        box.appendChild(mailNote);
      }
    })
    .catch(fail);
})();
