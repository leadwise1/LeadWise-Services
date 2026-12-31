# LeadWise Intel — official Coursera contract development checkpoint
Date: December 31, 2026. Status: isolated candidate; NOT approved for production.

## Source and scope
The supplied Git archive comment identifies commit `4400d571668aa1871a5bb3dcaa6327981f39323a`. The archive was extracted into a fresh workspace and an independent local Git baseline was made; the original Mac branch was not accessed or altered. The supplied official `coursera-for-business-api-product.yaml` (saved Library file) is the contract used. No real provider, Firebase or Vercel connection was made. No secret was generated, read or exposed, no email was sent and no paid infrastructure or live records were touched.

## Changes
- `integrations/leadwise-academy/functions/src/coursera-contract.ts`: dependency-injected, server-only contract code with OAuth client credentials, official invitation POST incl optional contract ID, exact 201 receipt identity check, explicit documented 400 duplicate error, 401/403 classification, no automatic retry. Read-only helper methods for pending invitation and membership, bounded per-user/per-program reports, exact mapped whole-path or specialization evidence. Validates explicit course-to-program/catalog mappings; does not choose mappings by name. A missing pending invitation is not proof that no invitation existed. Membership is not course enrollment. Course rows and percentage alone do not establish credential completion.
- `integrations/leadwise-academy/functions/src/invitation.ts`: existing synthetic signed handler uses contract adapter and validates realistic synthetic receipts. Approval digest, synthetic-only gate, emulator-project gate and duplicate dispatch claim retained.
- `src/lib/intel/invitations.ts`: stable random private provider external ID per organization/UID, persisted in a separate private identity document; independent canonical enrollment/reporting IDs unchanged. A matching provider invitation ID is required on receipt recovery and successful callbacks. Sanitized failure reasons kept in private ledger; no PII in dispatch receipt. Legacy in-flight receipts without matching identity require review rather than automatic resend.
- `firestore.rules`: direct client access to provider identity documents denied; existing rule paths unchanged.
- `tests/intel-coursera-contract.test.cjs`, `tests/intel-coursera-handler.test.cjs`: new mock-only contract and mocked transaction tests.
- `tests/intel-invitations.integration.cjs`: added stable-ID, receipt, separate-program and report privacy assertions for the real emulator run (not executed here).

## Actual verification in this workspace
Node v24.24.0. 30 new contract tests, 5 mocked handler tests, 12 previous invitation preview tests and 16 previous reconciliation script tests: **63/63 passed**. No live requests occurred. The mocked handler is not a Firebase emulator. The full pre-change baseline could not be restored locally: Services pnpm offline install failed on uncached package metadata; Academy npm offline install failed on uncached dependencies. Services typecheck did not run successfully because dependencies could not be restored. Academy build was attempted and failed on unavailable Firebase Functions modules; no full compile result can be claimed. The existing full emulator, browser/PDF flow, and complete regression suite were not rerun. Previous 13/13 integration and 90/92 regression results apply only to the earlier snapshot, not these changes.

## Deliberate remaining development blockers
The official contract layer is implemented and used in the mock invitation flow. The existing preview endpoint is still locked to demo project, fake credentials, synthetic identity and localhost. The real Secret Manager-to-transport invocation, cross-project authenticated service boundary and verified live course/program/contract mapping are NOT activated or fully implemented; the configurable mapping helper is not yet wired to a production catalog. Read-side helpers return validated candidates, but no scheduled progress job, automatic attempt correlation or status persistence from real provider reports is installed. An explicit staff-approved link to a provider attempt and policy for repeated/historical attempts is still required before converting read evidence to Intel status events. Historical provider external IDs must be reconciled rather than overwritten. Existing intake, impact notes, reporting fields, manual access and candidate UI remain intact. No provider data can establish employment, promotion or income outcome.

## Resume on Mac
Apply only to the clean `feature/intel-coursera-contract` branch at 4400d57. Save the incremental patch in Downloads and run:
```sh
cd ~/LeadWise-Intel-Recovery
git branch --show-current
git status --short
git log -1 --oneline
git apply --check ~/Downloads/LeadWise-Intel-Coursera-Contract.patch
git apply ~/Downloads/LeadWise-Intel-Coursera-Contract.patch
pnpm install --frozen-lockfile
npm --prefix integrations/leadwise-academy/functions ci
pnpm typecheck
npm --prefix integrations/leadwise-academy/functions run build
node --test tests/*.test.cjs integrations/leadwise-academy/invitation-preview.test.cjs
firebase emulators:exec --project demo-intel --only auth,firestore --config firebase.intel-emulator.json 'bash tests/run-intel-emulator-local.sh'
```
Do not run these commands from the production checkout. For browser tests use the existing local browser runner, with `INTEL_BROWSER_OUTPUT_DIR` and `INTEL_CHROMIUM_PATH` pointing to a local evidence folder and verified Chromium executable. The previous two unrelated lab failures must be compared with the prior baseline rather than ignored. Fix new failures before committing. No push or deploy.

## Consolidated production approval checklist (not yet approved)
- [ ] Complete the full isolated compiler, regression, emulator, and browser/PDF validation. Finish real adapter wiring using injected credentials, a production-specific authenticated service design, verified mappings and explicit progress correlation.
- [ ] Verify the live Services and Academy project/database identities, deployed commits, environment flags and currently published rules; preserve existing domain restrictions and admin authorization; review App Check and abuse controls independently.
- [ ] Review least-privilege service identities and cross-project transport, secret access/rotation, request limits, audit redaction, replay resistance and failure recovery. No shared direct database write permission by default.
- [ ] Obtain administrator-approved program/content/contract mappings, verify actual invitation and reporting permissions in a controlled authorized pilot, establish seat accounting against the reported 500-seat allocation and avoid sending duplicates. A 201 is creation only.
- [ ] Verify recovery/backup procedure and cost ceiling; run an explicitly authorized bounded read-only historical inventory, review unresolved historical identity and program records, and reconcile only with evidence. No destructive migration.
- [ ] Verify report privacy and enrollment-level counting, private note exclusion, effective rules and production admin behavior. Review authenticated access for both users and machines.
- [ ] Agree on feature-flag rollout, audit/monitoring, rollback, and explicit administrator approval for each production activation (including real provider requests, production write/migration, and invitation send). Until then keep all activity synthetic.
