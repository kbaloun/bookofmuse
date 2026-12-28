# Apps Script receivers — source of record

Committed Dec 28, 2026 at Karel's direction. These .gs files are the
planned source; live deployments are edited in the Apps Script editor
and can diverge — record every live deploy here.

| File | Project | Live version |
|---|---|---|
| download-codes-receiver.gs | Book of Muse — Download Codes Receiver | v21 (Dec 28, 2026) |
| paid-fulfillment-receiver.gs | Muse It! — Paid Fulfillment | v16 (Dec 28, 2026) |
| submissions-receiver.gs | (submissions) | — |

## Known divergence (Dec 28, 2026, audit)

Live v21/v16 were implemented "functionally equivalently" in the
editor, NOT pasted verbatim from this source, and diverged:
paid HTML email stripped (missing code/redeem/steps/sign-off,
gift loses sender/message), plain part still old, raw Muse URL
as link text, HTML English in localized email. Fix in progress:
paste source helpers verbatim, retest buyer+gift, then bump
versions above. Live v20 variable spelled `idepotentReissue`.

Rule: edit source here first, paste verbatim to editor, deploy new
version on same deployment, update table above in same commit.
Secrets live in Script Properties only, never in these files.
