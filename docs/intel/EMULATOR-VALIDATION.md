# LeadWise Intel — synthetic emulator validation

Date: December 30, 2026 (Central Time). Base source: GitHub commit 7add47defff8df2386069806857da49b701e11da. This is an isolated candidate, not a deployed release. The source archive lacks Git history; the consolidated patch applies to an actual development checkout of the base commit. No production project, data, domain settings, rules release, environment values, real invitations or notifications were changed.

## Added in this revision

- Restored month and income filters in both report and private ledger. The month means **original request month in UTC**, not completion or employment date. Missing/unknown dates are included in unfiltered results, not assigned an invented month. Income is the immutable baseline band. Filters apply server-side before pagination. Clear filters returns all available rows.
- Canonical records now retain a derived requestMonth; the report projection has internal-only _requestMonth. The API independently allowlists exactly seven public fields; neither date field appears in the report. Any future historical migration must derive this metadata from a corroborated original request date, not today. No migration/backfill is run here.
- Private dashboard supports exact verified email lookup and selected enrollment identity resolution, via authenticated admin POST body (not email in query string). An identity must resolve to a verified, enabled Auth account and a matching learner_accounts UID/email. A legacy name is used only with the linked participant path, matching exact email and consent; otherwise use the verified account display name. Unmatched identities are flagged rather than guessed. Names and emails never enter the LMI report. Private UI is excluded from print; refreshed detail after a write is read from the server.
- Existing private and legacy reports remain separate. Candidate remains emulator-only. No production rules modifications. Composite index requirements for filtered/paginated queries must be checked before staging/production, because the emulator does not enforce all production index requirements.

## Actual test environment

Firebase CLI 14.27.0, Cloud Firestore emulator 1.19.8, local Auth emulator, Java 21, local Next.js 16.2.6, Node 24. Explicit project demo-intel; hosts 127.0.0.1:8080 and 127.0.0.1:9099. No service account, Coursera, Resend or real learner credentials. All Auth identities generated synthetically with the emulator's mock Google sign-in. The real application API was called over localhost HTTP. Firestore writes went only to the emulator. The candidate Firestore rules were loaded locally, not published. The emulator shut down after testing; no export was retained.

Reproduce in the isolated checkout with installed locked project dependencies and Firebase CLI compatible with installed Java:
```sh
firebase emulators:exec --project demo-intel --only auth,firestore \
  --config firebase.intel-emulator.json 'bash tests/run-intel-emulator-local.sh'
```
The runner refuses .env files, sets the explicit demo project, unsets production credentials and disables notifications. Do not run it in an existing emulator containing important data; use a fresh isolated local emulator.

## Test findings
- Real Auth and HTTP: missing/invalid token 401; learner/non-admin 403; verified owner authorized; editor claim authorizes Intel, but cannot verify outcomes.
- Real transactions: concurrent retry returns one stable report ID; multiple distinct programs create independent IDs with distinct baseline income; explicit separately evidenced historical attempt tested through repository; old intake preserved; no duplicate outbox event. Current learner UI still allows one request per UID/course; separate same-course re-enrollment workflow remains future work.
- Filters: request month, baseline income, combined month/income, invalid month validation, exact-email lookup filtered to one learner, lookup by canonical enrollment, nonexistent email, rejection of report ID as private enrollment key and mismatched legacy email/name.
- Private history: note author derived server-side, replay idempotent, non-admin denied, spoofed author rejected, verification-only role enforced, append-only verification, stale revision rejected, refreshed private selected record.
- Status independence: accepted invitation does not confirm enrollment; completed status requires confirmed enrollment and program-level evidence. Verified employment outcome never changes baseline employment.
- Privacy: exactly seven report fields; no names, email, UID, private keys, note/evidence/author, request dates. Real Firestore rules deny direct client access to new Intel paths and learner_intakes even with owner token; legacy owner path allowed own read/create, denied other user reads and deletes.
- No real sends: synthetic outbox remains Pending. No provider calls.
- TypeScript application check passed; 11/11 Intel unit tests pass; full regression 56/58 (two existing lab failures reproduced on pristine baseline). Browser interaction and print rendering were not independently tested. Local dev emitted a socket listener warning during concurrent requests; no failed Intel assertions.

## Before production approval

Verify active Firebase rules and actual domain restrictions, backup and restore rehearsal, historical dry-run reconciliation and count validation, provider/outbox reconciliation, complete UI/browser and print review, staging index/role/IAM and security review, then request separate approval of any deployment, writes or sends. Do not assume pseudonymized ZIP/income/other demographic combinations are anonymous for unrestricted publication.
