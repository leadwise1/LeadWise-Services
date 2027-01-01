# Intel — provider history and shared seat budget

Base: Sarah's Mac commit ababf39. Isolated reconstruction, no actual Coursera
request, production reads/writes, IAM changes, deployment or invitation.

## Implemented

1. Production bridge checks both pending invitations and program memberships
   including deleted members before a new invitation POST, using the official
   supplied Coursera OpenAPI program list endpoints. Bound program only,
   complete page counts, duplicate row/cursor checks, 2,000 rows per list and
   30-second history deadline, no raw history returned. A matching email with
   a legacy numeric or email-shaped external ID still blocks a send; matching
   external ID with changed email requires review. Malformed/incomplete data,
   errors or a matching prior record fail closed. Pending-invitation list is
   not an all-time invitation history (cancelled invitations may be absent).
   Current membership is also not proof of course completion or employment.

2. The existing durable dispatch claim and per-program identity locks precede
   history reads. Only a newly claimed request may proceed. After history is
   clear, a separate Academy Firestore transaction reserves one shared budget
   unit before the provider POST. The existing claim/receipt state remains
   idempotent. Credential failure, prior history and failed history reads do
   not reserve a seat. A missing/stale/exhausted budget blocks the POST.
   Once reserved, even uncertain or failed provider results hold the unit until
   a future verified adjustment; no automatic release, retry or resend.

3. Replaces the previous placeholder per-enrollment manual clearance document
   with automatic Academy history and budget checks. There is no new learner
   form or separate per-learner approval step. The global reconciliation
   approval requirement, verified staff role, exact project, WIF identity,
   explicit feature switches and original transaction claims remain. The
   private unused clearance collection stays denied to client access.

4. A separately gated signed read-only 'history' operation returns only
   clear/pending_invitation/active_membership/past_membership/identity_conflict
   plus correlation metadata. No approval ledger mutation, reservation, or
   invitation. Services has a server-side correlated client method; not
   exposed to an unauthenticated action or a production bulk migration.
   Entire historical intake reconciliation and actual status transitions are
   not run or inferred from these responses.

5. Administrator panel surfaces capacity and incomplete history review
   reasons. Invitation, enrollment, course progress, notification and outcome
   remain independent. Report and private notes are not changed.

## Budget design and limitations

The supplied OpenAPI has no verified seat-balance/contract capacity endpoint.
The owner's 500-seat original single agreement does not establish remaining
capacity. Never initialize the budget to 500 just because that is the original
allocation. A verified exclusive automation suballocation must be set aside
from actual current remaining capacity, with manual provisioning coordinated
so it cannot consume those reserved units. If manual seats cannot be isolated
or controlled, leave automated dispatch off.

Candidate server-owned Academy document (not created):
`academy_seat_budgets/{organizationId}`, with
- organizationId: reviewed exact org
- exclusiveAutomationAllocation: true only after verified allocation/coordination
- reviewedBy and reviewRef: audit evidence
- verifiedAt: milliseconds, maximum age 24 hours
- approvedBudget: integer 0..500, conservative verified allocation
- reserved: nonnegative integer, durable cumulative reservations
- allowProgramDefault: true only for reviewed shared default allocation
- allowedContractIds: reviewed exact IDs if any, otherwise []

One reservation per dispatch across all six programs and future mapped
programs, even when one learner takes multiple pathways. This is deliberately
conservative, not an estimate of Coursera's actual license-consumption model.
No reset, automatic release, or subscriber seat-expiration assumptions. An
administrator must not overwrite reserved to zero; eventual verified adjustment
must account for already created, uncertain, cancelled and manual allocations.
The budget document and `academy_seat_reservations/{dispatchId}` must remain
privately restricted in Academy's published rules and IAM (not independently
verified). Services candidate rules explicitly deny both paths too.

An external invitation could still race a provider history snapshot. Manual
activity must be coordinated, the provider duplicate response stays review-only,
and identity changes remain a reconciliation task. Budget review is independent
of provider verification, deployment, and the original 500-seat agreement.

## Actual validation

- 31/31 focused test groups passed. Six added groups cover legacy/deleted/pending
  history, incomplete pagination and malformed data; signed read-only history;
  competing cross-program dispatches with one seat; actual seat-reservation
  transaction logic with a serialized synthetic Firestore fixture; and the
  Services ledger/report behavior on prior membership and exhausted capacity.
- 163/165 complete Node suite passed; same two documented lab failures.
- Services nonincremental TypeScript and strict changed Academy modules passed.
- Real Auth/Firestore emulator, browser/PDF, full Academy package build and
  live provider contract behavior have not been rerun in this isolated host.
  Mac package build and emulator suites required.

## Mac validation

```bash
cd ~/LeadWise-Intel-Recovery
git apply --check ~/Downloads/LeadWise-Intel-History-Seats.patch && \
git apply ~/Downloads/LeadWise-Intel-History-Seats.patch && \
pnpm typecheck && \
npm --prefix integrations/leadwise-academy/functions run build && \
node --require ./tests/register-source-alias.cjs --test tests/intel-production-bridge.test.cjs tests/intel-production-identity.test.cjs tests/intel-production-mapping.test.cjs
```

Expected 31 focused passes. Full regression:
`node --require ./tests/register-source-alias.cjs --test tests/*.test.cjs integrations/leadwise-academy/invitation-preview.test.cjs`.
Rerun both standard and Academy bridge demo emulator groups before release.

## Next

Complete the production-compatible dashboard and provider progress evidence
binding (the production dashboard and shadow writes are still emulator-only).
Then review production identity, published rules, provider permissions,
exclusive seat allocation and backup/rollback, authorize a read-only historical
inventory separately, reconcile past learners without duplicate invitations,
and authorize a controlled live pilot separately. No activation, provider read,
seat budget creation or deployment has been authorized by this checkpoint.
