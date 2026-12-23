/* Book of Muse — buy-route configuration (Dec 20, 2026).
   Single source for the streamlined buy links:
     /buy, /<lang>/buy            -> Stripe checkout (redirect)
     /p/buy, /p/<lang>/buy        -> Paddle checkout (auto-open overlay)
     /buy5, /<lang>/buy5, /p/.../buy5 -> same rails, $5 waitlist tier
     (data-tier="waitlist-5" on the stub; ?tier= still overrides)
   Both domains (bookofmuse.com, justmuse.it) serve this same tree.
   LIVE SWITCH: replace the two TEST Stripe links with the live ones
   here AND in the buy/buy5 stub fallback links (same moment the
   homepage links swap). Paddle switch-on lives in
   paddle-config.js (ENABLED + client token). */
window.BOM_BUY = {
  STRIPE_PUBLIC_8: 'https://buy.stripe.com/00w6oG2DD1fVaR47pnaEE01',
  STRIPE_WAITLIST_5: 'https://buy.stripe.com/4gMbJ0ced8IncZcbFDaEE02',
  /* Translated-edition add-on for existing customers (Karel, Dec 22, 2026):
     $3, one add-on per purchase in v1.0 (multi-item cart is Edition 1.1
     topic 26). PENDING: the live add-on payment link goes here the moment
     it is created; the /<lang>/add stubs are staged, not yet pushed. */
  /* $5 gift (Dec 23, 2026): its own payment link, distinct from the
     $5 waitlist link — recipient fields are collected at checkout. */
  STRIPE_GIFT_5: 'https://buy.stripe.com/dRmdR87XXf6L6AOaBzaEE04',
  STRIPE_ADDON_3: 'https://buy.stripe.com/28E8wO2DD2jZ5wK7pnaEE03',
  /* Session door (Dec 20, 2026): the paid-fulfillment receiver's /exec
     URL. A buyer landing on thanks.html with ?cs= (Stripe) or ?txn=
     (Paddle) presents that proof to this endpoint; the receiver
     verifies the payment with the processor and releases the
     downloads right on the page (thanks-session.js). Empty until
     Karel deploys paid-fulfillment-receiver.gs and the URL is pasted
     here — while empty, the emailed download code is the only path
     and the page behaves exactly as before. */
  FULFILLMENT_ENDPOINT: 'https://script.google.com/macros/s/AKfycbwWYGDAub7sWH24RmdBsLKO2X7SQ4q1wtrq6bf18lJf4UO8hFiqyIWsmNGEsJbJJ1qo1g/exec',
  /* localStorage key the buy stubs set so thanks.html knows which
     language edition was purchased. */
  EDITION_KEY: 'bom-edition',
  /* Edition code -> display label for the thank-you download block. */
  EDITIONS: {
    en: 'English edition',
    ja: '日本語版 (Japanese edition)',
    es: 'Edición en español (Spanish edition)',
    pt: 'Edição em português (Portuguese edition)',
    cs: 'České vydání (Czech edition)',
    fr: 'Édition française (French edition)',
    de: 'Deutsche Ausgabe (German edition)',
    ko: '한국어판 (Korean edition)',
    hi: 'हिन्दी संस्करण (Hindi edition)',
    muse: 'For your Muse — the Muse edition (a small text file)'
  }
};
