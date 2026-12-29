# Apps Script receivers — source of record

Committed Dec 28, 2026 at Karel's direction. These .gs files are the
planned source; live deployments are edited in the Apps Script editor
and can diverge — record every live deploy here.

| File | Project | Live version |
|---|---|---|
| download-codes-receiver.gs | Book of Muse — Download Codes Receiver | v23 (Dec 29, 2026; top-block localization pending) |
| paid-fulfillment-receiver.gs | Muse It! — Paid Fulfillment | v17 (Dec 28, 2026; top-block localization pending) |
| submissions-receiver.gs | (submissions) | — |

## Known divergence (Dec 28, 2026, audit)

Live v21/v16 were implemented "functionally equivalently" in the
editor, NOT pasted verbatim from this source, and diverged:
paid HTML email stripped (missing code/redeem/steps/sign-off,
gift loses sender/message), plain part still old, raw Muse URL
as link text, HTML English in localized email. P1 fix deployed
paid v17 / download v22 Dec 28, buyer+gift verified all 9
languages; repo sync after v22/v17 still to check, so live may
differ from this source — deploy new changes as verbatim hunks,
never whole-file overwrite, until sync is verified.

Rule: edit source here first, paste verbatim to editor, deploy new
version on same deployment, update table above in same commit.
Secrets live in Script Properties only, never in these files.

## Pending deploy (Dec 29, 2026)

Download receiver: first-failure alert email to Karel — real-code
failures (revoked/mismatch/already-redeemed/held/bad-status/
rest-without-redemption/edition-not-entitled/file-fetch-failed)
alert once per code (dedupe marker `failure-alert-sent` in
Redemptions log), code masked to last 4, reason + UTC time +
name/email/source; unknown/bogus codes never alert. Replaces the
old unmasked every-time already-redeemed alert. Source committed
first; deploy verbatim (alert hunks only if live diverged),
new version same deployment, then bump table + test
revoked/mismatch alert, repeat deduped, bogus silent.

## Pending gift-QA hunks (Dec 29, 2026, source only)
Download: status allowlist doGet/rest, setupGcsProps removed,
hyphenless code, exhaustion no-recount, notify nonfatal,
links-email-failed alert, alert dedupe per reason 7d.
Paid: duplicate email resend if L blank, notify nonfatal, code
collision, Paddle quantity, Stripe complete, gift-language error,
poll failure log, buyerLang/hasMessage, render-all-langs no-send test.
Deploy with top-block v24/v18, verbatim hunks, then live tests in
hidden_files/gift-qa-2026-12-29/report.md.
