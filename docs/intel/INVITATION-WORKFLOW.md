# LeadWise Intel — administrator-approved invitation workflow

## Scope and isolation

Local branch `feature/intel-v2-validation`, base `7add47d`. The imported Academy backend was taken from Sarah's saved `leadwise-academy-backend.zip`; the supplied invitation preview contract and its tests are retained beside it. The original Academy catalog-sync code remains unchanged. New code is emulator-only and rejects non-demo projects and non-loopback emulator/Academy endpoints. The original intake UX and enrollment/outbox paths remain unchanged. New code has no production transport or production secret access.

### Flow

1. Learner completes the existing verified-account intake and submits a program request. The existing transaction retains historical intake, creates its own program enrollment, Intel random reporting ID and existing notification outbox event. No invitation is sent by intake.
2. An authorized Intel verifier opens the specific request in the private dashboard, checks the approval confirmation and selects **Approve & Invite**. The server validates existing verified identity, consent, source mapping, new requested enrollment, program crosswalk and optimistic revision. Historical or ambiguous enrollments are not eligible for automatic dispatch.
3. A Firestore transaction claims the enrollment, stores approval actor/time, and reserves per-program UID and normalized-email locks. The provider external ID is independently random and stable for the approval; the reporting ID remains unrelated. Duplicate clicks return the saved record. No network call takes place inside a Firestore transaction.
4. A short-lived signed request to the local Academy handler carries only the identity needed by the provider and the synthetic program/dispatch IDs. Academy verifies a matching durable approval digest, claims the dispatch in its own collection, then invokes the injected synthetic transport using the supplied OAuth/invitation contract. A replay returns the saved receipt and mismatched body is rejected. The transport does not make network calls to Coursera.
5. Academy records the response and Intel records the result. HTTP 201 = invitation **created**, not delivered, accepted, enrolled or completed. Authentication rejection = not sent; provider conflict, timeout or unknown response = review required. Notification status, enrollment, completion, demographics, employment outcome and program history are not changed by the invitation result. The private panel can recover a durable matching Academy receipt without a provider call if Intel lost the response.
6. An authorized verifier may record access provided manually, after checking for an existing invitation and verifying the access evidence. This records an append-only author/date/evidence event, never sends an invitation, never erases the provider status and never implies enrollment or completion. A recent active dispatch is fenced; stale/ambiguous dispatches must be reviewed rather than automatically retried.

### Data paths

| Path | Purpose |
| --- | --- |
| `intel_enrollments/{key}/invitation/record` | Current private approval/dispatch result, digest, timestamps, private manual access evidence |
| `intel_enrollments/{key}/invitation_events/{eventId}` | Append-only approval, provider result, receipt recovery and manual-access audit events |
| `intel_invitation_locks/{hash}` | Durable private program/identity duplicate-send reservation. Hashes are not reporting identifiers. |
| `intel_academy_invitation_dispatches/{dispatchId}` | Durable Academy idempotency claim and sanitized receipt; no name/email |
| `intel_reporting_v2/{reportingId}` | Existing seven-field report projection; no invitation identity, private notes or dispatch data |
| `learner_enrollment_outbox/{eventId}` | Existing notification outbox remains independent; no inference of enrollment from notification |

The existing canonical record gains an invitation status value `created`. Manual access is a separate record. Firestore candidate rules explicitly deny all client access to the two new root collections. Existing canonical descendants are already denied. Server-side authorization is required; the Firebase Admin SDK bypasses client rules, so production IAM review is mandatory.

### Changed sources

- `src/lib/intel/invitations.ts`, `src/app/api/admin/intel/invitations/route.ts`: role checks, strict actions, transaction claims, safe states, receipt recovery and manual records.
- `src/app/admin/intel/invitation-panel.tsx`, `src/app/admin/intel/page.tsx`, `src/app/api/admin/intel/route.ts`: private panel, permission gate and refresh.
- `src/lib/intel/domain.ts`, `flags.ts`, `src/lib/firebase-admin.ts`, `firestore.rules`: status addition, emulator gates, explicit private rules.
- `integrations/leadwise-academy/`: exact supplied backend and preview plus isolated handler and test transport. The Functions entrypoint is guarded; the test harness invokes the compiled handler through local HTTP rather than deploying a Function.
- `tests/intel-academy-invitation-server.cjs`, `tests/intel-invitations.integration.cjs`, `tests/intel-invitations-browser.py`, `tests/run-intel-emulator-local.sh`: synthetic integration/interaction regression tests.
- `tsconfig.json`: separate Academy TypeScript package from Next's compilation.

### Repeat the local tests

Install dependencies in the two packages, build Academy with `npm --prefix integrations/leadwise-academy/functions run build`, and run the existing Firebase emulator runner with project `demo-intel` and explicit local configuration. The runner generates a temporary synthetic signing secret, disables all external notification sends, unsets known live credential variables, refuses local env files, and starts the Next and Academy HTTP fixtures only on loopback.

```sh
firebase emulators:exec --project demo-intel --only auth,firestore --config firebase.intel-emulator.json 'bash tests/run-intel-emulator-local.sh'
```

Optional browser tests: set `INTEL_BROWSER_OUTPUT_DIR` and `INTEL_CHROMIUM_PATH` to a local output directory and working headless browser. No actual invitation, production data, migration, or provider credential is necessary.
