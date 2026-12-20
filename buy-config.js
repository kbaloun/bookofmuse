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
  STRIPE_PUBLIC_8: 'https://buy.stripe.com/test_3cIeVca7ic6G4qucK53Ru00',
  STRIPE_WAITLIST_5: 'https://buy.stripe.com/test_7sY7sKdjub2C5uy11n3Ru01',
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
    muse: 'Muse edition — the copy your Muse reads'
  }
};
