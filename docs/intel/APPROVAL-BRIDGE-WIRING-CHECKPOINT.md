# Intel — approval bridge wiring checkpoint

Base: Sarah's Mac commit 0f7ba89. Isolated reconstruction; no production
deployment, provider call, real invitation, IAM change or live database use.

## Implementation

- Existing /api/admin/intel/invitations route now has a separate, default-off
  production candidate connection. Firebase verified Google administrator and
  verifier authorization, strict action schema and revision checks remain.
  Existing emulator flags, Firebase initialization and preview path remain
  unchanged. No new learner-facing step or intake change.
- The production connection uses the exact mapped program, stable opaque
  external learner ID, server-verified learner email and intake name, existing
  transaction claim, private hashed identity lookup and HMAC duplicate locks.
  Persist only the approval digest, provider IDs, attribution and outcome;
  do not persist the outgoing identity payload or workload token. A 201 still
  means creation only and never confirms enrollment, delivery or employment.
- WIF uses the per-request Vercel workload token and Google STS; app admin
  authorization remains independent. Vercel documents the runtime token header:
  https://vercel.com/docs/environment-variables/system-environment-variables#vercel_oidc_token
  The configured identity provider must enforce the exact Vercel team/project
  and production audience/claims; this has not been independently verified.
- Academy exports a candidate private `academyProductionBridge` function.
  It uses existing Coursera Secret Manager parameters and a separate declared
  production HMAC secret (not created). It checks the signed Google identity
  before reading exact Academy catalog/program documents (two bounded reads).
  Both documents must have matching IDs, English content and a timestamp
  within 24 hours. It uses the Academy-owned durable dispatch store and lock
  collection. Receipt recovery does not issue another provider invitation.
- Both sides require explicit reviewed single-contract configuration. Optional
  additional mappings and allocations are server-owned, validated, and cannot
  replace the initial six. New Services card definitions are still required
  for future pathways; not every catalog item is automatically an enrollment.
- The existing panel distinguishes preview from production response mode.
  **The full Intel dashboard remains emulator-only**; we have not opened the
  rest of the reporting or shadow-write paths to production.

## Mandatory pre-dispatch review

Historical Pending records are not proof of a new learner, because staff have
already manually invited learners in Coursera. A private server-owned document
`intel_production_invitation_reviews/{enrollmentKey}` must match uid, enrollment
key, mapped program ID, enrollment revision, checkedBy, checkedAt (within five
minutes), `noPriorInvitationOrMembership: true`, `seatAvailable: true`,
and identityDigest = HMAC of JSON.stringify([organizationId,programId,uid,email])
using the Services lock key. Approval rechecks this within its transaction.
The candidate explicitly denies client access to this collection.

This checkpoint intentionally does NOT create a review writer or claim that
these checks have happened. A real, verified provider-history and seat-reservation
procedure is needed before live activation. The 500-seat allocation is not a
statement of remaining seats. A recent individual seat check alone is not an
atomic organization-wide seat budget. Review clearance and seat accounting
must be implemented and verified; do not manually fabricate review records.

## Gates (do not configure yet)

Services requires Vercel production, exact Services project, separate
INTEL_PRODUCTION_INVITATION_ROUTE_ENABLED / INTEL_PRODUCTION_RECONCILIATION_APPROVED,
INTEL_ACADEMY_PRODUCTION_BRIDGE_ENABLED and reviewed allocation configuration
(INTEL_ACADEMY_REVIEWED_SINGLE_CONTRACT); the existing WIF audience/principal/provider
validation must pass. Separate INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED controls
dispatch, but receipt recovery can run with invitation sending off. The Services
HMAC lock key and Academy production lock key must be distinct and stable; no
credentials were created or values supplied. The new Academy function must be
reviewed for runtime IAM and secret access; never use an all-functions deploy
to install this checkpoint.

## Actual validation

- 25/25 focused tests passed, including the prior 21 plus four new groups:
  authorization/clearance gates, concurrent approval through the signed
  mocked Academy handler and private ledger, lost-receipt recovery and manual
  fallback with dispatch disabled, exact fresh Academy reads after identity.
- 157/159 full tests passed. The two known unrelated lab failures remain.
- Services TypeScript and strict changed Academy modules passed.
- Full Academy Firebase functions package build, real Auth/Firestore emulator
  run and browser/PDF validation not rerun in this workspace; Mac validation
  required. The new ledger groups use a serialized in-memory transactional
  fixture and mock provider/identity transports, not a live provider or real
  Firestore. Local runtime candidate function export is not live-verified.
- No rules published; no changes to live credentials or production data.

## Mac validation

From 0f7ba89, apply only this patch:

```bash
cd ~/LeadWise-Intel-Recovery
git apply --check ~/Downloads/LeadWise-Intel-Approval-Bridge.patch && \
git apply ~/Downloads/LeadWise-Intel-Approval-Bridge.patch && \
pnpm typecheck && \
npm --prefix integrations/leadwise-academy/functions run build && \
node --require ./tests/register-source-alias.cjs --test tests/intel-production-bridge.test.cjs tests/intel-production-identity.test.cjs tests/intel-production-mapping.test.cjs
```

Expected focused count 25. Before a production-readiness review, rerun both
existing normal and bridge-only demo emulator suites. Full regression:
`node --require ./tests/register-source-alias.cjs --test tests/*.test.cjs integrations/leadwise-academy/invitation-preview.test.cjs`.

## Remaining gates

Complete verified history and seat accounting, real provider progress
binding/import, production dashboard and shadow-write release configuration,
deployment-specific identity verification, current published rules and
rollback/backup review, historical read-only inventory with separate approval,
then separately authorize a controlled pilot. No production release or real
invitation is approved by this checkpoint.
