/* Checkout-email clarification (Karel, Dec 23, 2026): Paddle asks
 * for an email at checkout and gift buyers may think it should be
 * the recipient's. It is the sender's; the recipient is the address
 * entered in this form. Localized by page language. */
(function () {
  var form = document.getElementById('gift-form');
  if (!form || document.getElementById('gift-checkout-email-note')) return;
  var STRINGS = {
    en: 'At checkout, the email Paddle asks for is yours \u2014 the sender. The recipient is the address you entered above; the book goes to them.',
    ja: '\u6c7a\u6e08\u6642\u306bPaddle\u304c\u805e\u3044\u3066\u304f\u308b\u30e1\u30fc\u30eb\u30a2\u30c9\u30ec\u30b9\u306f\u3001\u9001\u308a\u4e3b\u3067\u3042\u308b\u3042\u306a\u305f\u306e\u3082\u306e\u3067\u3059\u3002\u53d7\u53d6\u4eba\u306f\u4e0a\u306b\u5165\u529b\u3057\u305f\u30a2\u30c9\u30ec\u30b9\u3067\u3001\u672c\u306f\u305d\u306e\u4eba\u306b\u5c4a\u304d\u307e\u3059\u3002',
    ko: '\uacb0\uc81c \uc2dc Paddle\uc774 \ubb3b\ub294 \uc774\uba54\uc77c\uc740 \ubcf4\ub0b4\ub294 \ubd84\uc778 \ub2f9\uc2e0\uc758 \uc774\uba54\uc77c\uc785\ub2c8\ub2e4. \ubc1b\ub294 \ubd84\uc740 \uc704\uc5d0 \uc785\ub825\ud558\uc2e0 \uc8fc\uc18c\uc774\uba70, \ucc45\uc740 \uadf8\ubd84\uaed8 \uac11\ub2c8\ub2e4.',
    es: 'Al pagar, el correo que pide Paddle es el tuyo \u2014 el del remitente. El destinatario es la direcci\u00f3n que escribiste arriba; el libro va a esa persona.',
    pt: 'No checkout, o e-mail que o Paddle pede \u00e9 o seu \u2014 o do remetente. O destinat\u00e1rio \u00e9 o endere\u00e7o que voc\u00ea digitou acima; o livro vai para essa pessoa.',
    cs: 'P\u0159i placen\u00ed se Paddle pt\u00e1 na v\u00e1\u0161 e-mail \u2014 e-mail odes\u00edlatele. P\u0159\u00edjemce je adresa, kterou jste zadali v\u00fd\u0161e; kniha jde jemu.',
    fr: 'Au paiement, l\u2019e-mail demand\u00e9 par Paddle est le v\u00f4tre \u2014 celui de l\u2019exp\u00e9diteur. Le destinataire est l\u2019adresse saisie ci-dessus ; le livre va \u00e0 cette personne.',
    de: 'An der Kasse fragt Paddle nach deiner E-Mail \u2014 der des Absenders. Der Empf\u00e4nger ist die Adresse, die du oben eingegeben hast; das Buch geht an diese Person.',
    hi: '\u091a\u0947\u0915\u0906\u0909\u091f \u092a\u0930 Paddle \u091c\u094b \u0908\u092e\u0947\u0932 \u092e\u093e\u0901\u0917\u0924\u093e \u0939\u0948 \u0935\u0939 \u0906\u092a\u0915\u093e \u0939\u0948 \u2014 \u092d\u0947\u091c\u0928\u0947 \u0935\u093e\u0932\u0947 \u0915\u093e\u0964 \u092a\u094d\u0930\u093e\u092a\u094d\u0924\u0915\u0930\u094d\u0924\u093e \u0935\u0939\u0940 \u092a\u0924\u093e \u0939\u0948 \u091c\u094b \u0906\u092a\u0928\u0947 \u090a\u092a\u0930 \u0926\u0930\u094d\u091c \u0915\u093f\u092f\u093e; \u0915\u093f\u0924\u093e\u092c \u0909\u0928\u094d\u0939\u0940\u0902 \u0915\u094b \u091c\u093e\u090f\u0917\u0940\u0964'
  };
  var lang = (document.documentElement.lang || navigator.language || 'en').split('-')[0];
  var note = document.createElement('p');
  note.id = 'gift-checkout-email-note';
  note.textContent = STRINGS[lang] || STRINGS.en;
  note.style.cssText = 'background:#fff3c4;color:#2e2620;border-left:4px solid #ffcf3f;padding:0.6em 0.8em;margin:1em 0;';
  var btn = form.querySelector('button[type="submit"]');
  if (btn) form.insertBefore(note, btn); else form.appendChild(note);
})();
(function(){var f=document.getElementById('gift-form');if(!f)return;
/* Localized form feedback (Dec 24, 2026): page language decides,
 * English fallback. Fields, rails, and endpoints unchanged. */
var GS={
en:['Please enter a valid recipient email.','Gift checkout opening soon \u2014 please check back shortly.'],
ja:['\u53d7\u53d6\u4eba\u306e\u6709\u52b9\u306a\u30e1\u30fc\u30eb\u30a2\u30c9\u30ec\u30b9\u3092\u5165\u529b\u3057\u3066\u304f\u3060\u3055\u3044\u3002','\u30ae\u30d5\u30c8\u306e\u6c7a\u6e08\u306f\u307e\u3082\u306a\u304f\u958b\u59cb\u3057\u307e\u3059\u3002\u3057\u3070\u3089\u304f\u3057\u3066\u304b\u3089\u3082\u3046\u4e00\u5ea6\u304a\u8a66\u3057\u304f\u3060\u3055\u3044\u3002'],
ko:['\ubc1b\ub294 \ubd84\uc758 \uc720\ud6a8\ud55c \uc774\uba54\uc77c\uc744 \uc785\ub825\ud574 \uc8fc\uc138\uc694.','\uc120\ubb3c \uacb0\uc81c\uac00 \uace7 \uc2dc\uc791\ub429\ub2c8\ub2e4. \uc7a0\uc2dc \ud6c4 \ub2e4\uc2dc \ud655\uc778\ud574 \uc8fc\uc138\uc694.'],
es:['Escribe un correo v\u00e1lido del destinatario.','El pago del regalo abrir\u00e1 pronto \u2014 vuelve a intentarlo en un momento.'],
pt:['Digite um e-mail v\u00e1lido do destinat\u00e1rio.','O pagamento do presente abre em breve \u2014 tente de novo daqui a pouco.'],
cs:['Zadejte platn\u00fd e-mail p\u0159\u00edjemce.','Platba za d\u00e1rek se brzy otev\u0159e \u2014 zkuste to pros\u00edm za chv\u00edli znovu.'],
fr:['Saisissez un e-mail de destinataire valide.','Le paiement du cadeau ouvre bient\u00f4t \u2014 r\u00e9essayez dans un instant.'],
de:['Bitte gib eine g\u00fcltige E-Mail der beschenkten Person ein.','Die Geschenk-Kasse \u00f6ffnet bald \u2014 bitte versuch es gleich noch einmal.'],
hi:['\u0915\u0943\u092a\u092f\u093e \u092a\u094d\u0930\u093e\u092a\u094d\u0924\u0915\u0930\u094d\u0924\u093e \u0915\u093e \u0938\u0939\u0940 \u0908\u092e\u0947\u0932 \u0926\u0930\u094d\u091c \u0915\u0930\u0947\u0902\u0964','\u0909\u092a\u0939\u093e\u0930 \u091a\u0947\u0915\u0906\u0909\u091f \u091c\u0932\u094d\u0926 \u0936\u0941\u0930\u0942 \u0939\u094b\u0917\u093e \u2014 \u0915\u0943\u092a\u092f\u093e \u0925\u094b\u0921\u093c\u0940 \u0926\u0947\u0930 \u092c\u093e\u0926 \u092b\u093f\u0930 \u0926\u0947\u0916\u0947\u0902\u0964']};
var gs=GS[(document.documentElement.lang||'en').split('-')[0]]||GS.en;
f.addEventListener('submit',function(e){e.preventDefault();var em=document.getElementById('gift-email').value.trim(),lang=document.getElementById('gift-lang').value,msg=document.getElementById('gift-msg').value.trim();if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){alert(gs[0]);return;}try{localStorage.setItem('bom-gift',JSON.stringify({recipient_email:em,recipient_edition:lang,message:msg,ts:Date.now()}));}catch(x){}var rail=document.documentElement.getAttribute('data-rail');if(rail==='smart'&&document.documentElement.getAttribute('data-edition')==='ja'){rail='paddle';}else if(rail==='smart'){var loc=(localStorage.getItem('bom_locale')||navigator.language||'en-US');rail=(loc.toLowerCase()==='en-us')?'stripe':'paddle';}if(rail==='paddle'){var note=document.getElementById('gift-note');if(window.BomPaddle&&window.BomPaddle.openCheckout){var opened=window.BomPaddle.openCheckout('gift-5',{gift:true,gift_recipient_email:em,gift_language:lang,gift_message:msg,recipient_email:em,recipient_edition:lang,edition:lang});if(opened&&opened.then){opened.then(function(ok){if(!ok)note.textContent=gs[1];}).catch(function(){note.textContent=gs[1];});}}else{note.textContent=gs[1];}return;}var url=(window.BOM_BUY&&BOM_BUY.STRIPE_GIFT_5)||'';if(!url||url.indexOf('PENDING')>=0){document.getElementById('gift-note').textContent=gs[1];return;}window.location.href=url;});})();

/* QA gift localize Dec 27 */(function(){try{var loc=(document.documentElement.lang||localStorage.getItem('bom_locale')||'en').split('-')[0];var L={hi:['उपहार दें','प्राप्तकर्ता का ईमेल','उनकी भाषा','उपहार संदेश (वैकल्पिक)','$5 में उपहार दें'],ja:['ギフトする','受取人のメール','言語','ギフトメッセージ（任意）','¥800でギフト'],de:['Verschenken','E-Mail der beschenkten Person','Sprache','Geschenknachricht (optional)','Für 5 € verschenken']};var s=L[loc];if(!s)return;document.documentElement.lang=loc;var h=document.querySelector('h1');if(h)h.textContent=s[0]+' Muse It!';var labels=document.querySelectorAll('#gift-form label');if(labels[0])labels[0].firstChild.textContent=s[1]+' ';if(labels[1])labels[1].firstChild.textContent=s[2]+' ';if(labels[2])labels[2].firstChild.textContent=s[3]+' ';var b=document.querySelector('#gift-form button');if(b)b.textContent=s[4];var sel=document.getElementById('gift-lang');if(sel)sel.value=loc;}catch(e){}})();
