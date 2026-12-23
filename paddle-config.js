/* Book of Muse — Paddle checkout configuration.
   Paddle is the merchant of record for NON-US sales of "Muse It!" only.
   US buyers keep the Stripe payment links already on the homepage; this
   file and paddle-checkout.js change nothing for them.

   HOW TO SWITCH ON (see files/paddle-checkout-design-2026-12-16.md):
   1. Paste the live client-side token into CLIENT_TOKEN below.
      Copy it from the Paddle dashboard: Developer tools -> Authentication
      -> Client-side tokens (the token for the live account).
   2. Set ENABLED to true.
   Nothing else needs editing. While ENABLED is false — or the token is
   still the placeholder — paddle-checkout.js is completely inert and the
   homepage behaves exactly as it does today. */
window.BOM_PADDLE_CONFIG = {
  /* Master switch. Keep false until Karel's Paddle identity verification
     and the bookofmuse.com domain approval have both cleared, and Karel
     has approved publishing. */
  ENABLED: true,

  /* PENDING — not yet copied from the Paddle dashboard.
     Developer tools -> Authentication -> Client-side tokens. */
  CLIENT_TOKEN: 'live_166538a080115620c18ba51b3f8',

  /* 'production' — Karel's Paddle account is live-only (no sandbox was
     created), so Paddle.js runs against the live environment. */
  ENVIRONMENT: 'production',

  /* Real catalog IDs, from the Paddle registration completed Dec 16, 2026.
     Product "Muse It!": pro_01ma0xzznv05nws8v9pzc4w9s9 */
  PRICE_ID_PUBLIC_8: 'pri_01ma0y5f6nw4tvr1jvjgx711zj',   /* "Muse It! pre-purchase" — $8 USD, one-time, Active */
  PRICE_ID_WAITLIST_5: 'pri_01ma0y678s1m1fkkhs4ce6ad5x', /* "Muse It! waitlist pre-purchase" — $5 USD, one-time, Active */
  PRICE_ID_GIFT_5: 'pri_01mag9qtnfjff92dw8p11djqwa', /* $5 gift */
  PRICE_ID_ADDON_3: 'pri_01madr7pm3ff0we2n7eas67eyt', /* translated-edition add-on, $3 USD — PENDING: create the Paddle price and fill this in */

  /* Where a completed Paddle checkout lands — the same page the Stripe
     payment links redirect to after payment. */
  SUCCESS_URL: 'https://bookofmuse.com/thanks.html'
};
