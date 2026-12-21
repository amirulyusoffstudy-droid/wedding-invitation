# Controlled RSVP verification and rollout

Status: prepared locally; no test or production Google deployment was created or invoked.

## Approval boundary

Do not run HTTP submission tests against `erni-amirul.vercel.app`, its production Apps Script deployment, or the real response Sheet. The existing readiness report's visitor loads remain a separate proposal, not authorization to execute them. No paid service is required by these changes.

The prepared adapter uses Timestamp cell **notes** for retry receipts. It does not add/reorder columns, alter historical values, remove rows, or repair existing duplicate guests. Notes are new metadata and require approval together with any Apps Script rollout. Never strip these notes or sort only part of a response row after adoption: doing so can break receipt-to-row association.

## Isolate the test target first

1. With explicit approval, create a private synthetic Sheet with the existing headers: Timestamp, Nama, Ucapan, Hubungan dengan pengantin, Kehadiran, Bilangan Tetamu. Do not copy real guest responses into test fixtures.
2. Create a separate Apps Script deployment, preferably under a test Google account. Using the production owner still shares that owner's execution quotas even with a different Sheet.
3. Copy `google-apps-script-wishes.js`, replace `SPREADSHEET_ID_OR_URL` with the TEST Sheet ID, verify the bound spreadsheet if applicable, and set a separate `WISHES_WRITE_SECRET` Script Property. Never paste secrets into reports, commits or terminal logs.
4. `setup()` in the NEW source is validation-only. Do not run the previous destructive setup. Check all six headers and that no old guest rows are being accessed.
5. Deploy a test-only Apps Script web app with the intended execute-as/access settings. Its `?capabilities=1` response must advertise `idempotency: timestamp-note-v1`; this response alone does not verify the underlying Sheet ID. Verify the deployment source and Sheet ID privately as a separate check.
6. With approval, point a nonproduction local/test Vercel environment at that TEST deployment using a TEST write secret. Set `WISHES_ADAPTER_PROTOCOL=timestamp-note-v1` only after verifying the adapter. Production always uses Google storage; mock storage is reserved for local/preview environments.
7. Record and independently confirm the exact test website origin, `/exec` target, Sheet ID and owner before allowing submissions. Never rely on a URL merely containing the word "preview" as proof of isolation.

## Fixtures and request budget

Run `node scripts/prepare-rsvp-scenarios.mjs` to print synthetic fixtures. It performs no HTTP or Sheet operations. The plan generates 18 unique IDs in waves of 1, 2, 5 and 10, plus four exact retry payloads. Executing the complete fixture set would issue 22 POSTs, with exactly 18 new response rows expected if all valid submissions complete. Repeating the same fixture IDs must create zero further rows. Regenerating fixtures creates NEW IDs, so save the reviewed run fixture before execution using your test tooling.

Execute one wave at a time, allowing all requests and Apps Script executions to settle before inspecting the next. Repeat only after reviewing errors and the remaining request budget. More than ten concurrent submissions, 20-write stress tests, visitor load tests and deliberate quota exhaustion require a separate approval. Hundreds of website viewers are not hundreds of simultaneous RSVP writers.

Stop on unexpected host/Sheet identity, a real guest appearing in fixtures, duplicate/overwritten acknowledged records, Google quota errors, repeated lock failures, or the approved budget being exceeded. Do not use the write guard's 120/minute ceiling as a throughput guarantee or a test target.

## Required checks

- Match every accepted ID to a Timestamp note and exactly one row. Inspect values, not just HTTP status: name, optional wish, attendance and 0/1–3 count.
- Replay the SAME body/ID concurrently and after reload. Expect the same receipt/row; private attendance must never appear in public wishes.
- Deliberately lose the HTTP response AFTER a test write. Retry the identical ID/body; the row count must not increase.
- Inject a pre-write failure after reserving a note. Retry must complete that row without overwriting another response.
- Reuse one ID with different data. Expect a conflict, no overwrite and no success message.
- Exercise both attendance states, counts 1–3, blank wish, Unicode text, formula-like text, invalid UUID, oversized body and honeypot.
- Verify missing `rsvpSaved`, wrong echoed ID, or missing protocol never produces frontend success. Preserve entered data after errors; retry with identical data.
- Validate busy/rate-limit responses with mocked faults first. Do not exhaust production quotas to simulate failure.
- Verify the public GET returns at most 50 nonempty wishes; older legitimate entries remain visible behind new RSVP-only rows. Account for the cache TTLs rather than expecting instant cross-visitor freshness.
- Record p50/p95/p99 submission latency, error/unknown-outcome rate, lock failures, Apps Script execution count and reconciled row count. Healthy-path provisional p95 <5 seconds and p99 <8 seconds are targets, not achieved results.

Local VM tests cover note reservation/recovery, lost acknowledgement, conflict and flush order, but do NOT exercise real Google locks, flush persistence, quotas, or distributed execution. The staging reconciliation above is mandatory before a real-data reliability claim.

## Production handoff (requires a later approval)

1. Back up existing response values AND notes privately; keep sharing restricted. Review the prepared source and approve receipt metadata. No schema addition is required; absent required headers cause a safe failure rather than automatic modification.
2. Preserve the existing deployed adapter until test verification is complete. Prefer a separately versioned adapter deployment and coordinate the website/API rollout in a quiet window. This work did not update any deployed script.
3. Configure the approved adapter URL/secret server-side and the `WISHES_ADAPTER_PROTOCOL` gate on the intended Vercel environment. Without the gate or matching adapter capability, the new API refuses writes before sending an RSVP to Google.
4. Check Vercel supports the configured 30-second function duration; upstream read/write deadlines are 5/20 seconds, lock acquisition is 3 seconds, browser deadline is 35 seconds. A timeout still does not cancel a Google execution; safe retry depends on the durable ID/notes.
5. Reload stale client tabs during rollout: older bundles do not send IDs and are rejected safely rather than silently creating unprotected writes. Do not set `WISHES_STORAGE_MODE=mock` on production; the code ignores it there.
6. After deployment is explicitly approved, perform a separately authorized smoke check and inspect cache HIT/MISS, CORS variants, headers, logs and real-device behavior. Do not claim local preview results validate Vercel's CDN.
7. Configure available Vercel firewall/rate rules if needed after reviewing shared-family Wi-Fi/mobile NAT behavior. The built-in shared Apps Script cache counter is a best-effort global write guard, not durable per-IP authentication or DDoS protection. No new paid bot service is integrated.
8. Keep the previous code/deployment available for a coordinated rollback. Do not remove receipt notes or revert to an adapter that blindly appends while retry traffic is active. Disabling the protocol gate provides maintenance mode rather than false success.
9. Inventory other writers, including the original Google Form, separate Apps Script projects and manual row edits. A script lock cannot serialize unrelated writers. Keep them out of this response-writing path or perform edits in a coordinated quiet window; do not claim database-like isolation across arbitrary Sheet writers.
10. Receipt digests use the write secret as an HMAC key. Rotating that secret invalidates verification of older receipts and causes a safe conflict rather than an overwrite. Plan key-version support or an approved receipt migration before routine rotation; if a secret is compromised, security rotation still takes priority and affected guests need an operator-assisted confirmation path.
