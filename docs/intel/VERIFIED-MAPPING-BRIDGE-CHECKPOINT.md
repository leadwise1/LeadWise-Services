# LeadWise Intel — six verified program mappings and mapped adapter

Mac base: `c87577c` on `feature/intel-coursera-contract`.

## What changed

The preceding Mac offline check reported six exact catalog matches, zero issues,
42 curriculum entries total, and four existing Services cards. Those six
organization/program/content IDs now live in one reviewed immutable allowlist
(`integrations/leadwise-academy/functions/src/verified-catalog.ts`). The offline
checker uses the same source. It also reports sanitized contract ID and slug
candidates from the original program export. Those metadata values are not
evidence of active allocation or an automatic authorization to send.

- Added Google AI Essentials and Google Project Management to the current
  Services card data using the existing layout and intake. The two new canonical
  course keys are `google-ai-essentials` and `google-project-management`.
  Their access action opens the general Coursera account page, not an invented
  program link; the provider-issued invitation remains the enrollment method.
  Updated the two earlier displayed course counts to the validated curriculum
  counts (Cybersecurity 9, Google AI 8). Claude stays outside Coursera dispatch.
- Real-ID mapped adapter: exact organization, course key, program, credential,
  approved contract, and current server-owned catalog membership checks.
  An explicit reviewed contract allocation is required by this candidate; the
  API's optional contractId is not used as a default seat selection. An
  authenticated request must have a fresh approval and exact payload shape.
- Reuses Academy's durable dispatch/lock interface and contract parser, with a
  canonical approval digest, duplicate fencing across same program/identity,
  no automatic resend, and read-only receipt recovery.
- Separate, conditional keyless authenticated client and handler using a
  production bridge audience, not the identity probe audience. The adapter
  requires explicit bridge, invitation and progress switches, which remain
  off. No production endpoint is exported and the existing Services approval
  route is still emulator-only. No credential lookup, IAM/configuration,
  or provider call is done by the patch itself.
- Progress returns private exact provider record evidence, not a fabricated
  attempt ID or an enrollment/completion inferred from an invitation. Real Intel
  import will require established provider attempt binding and status verification.

## Actual validation

- Services nonincremental TypeScript compilation: passed.
- Strict Academy adapter module compilation against available NodeNext
  TypeScript and Firebase Admin types: passed.
- Focused identity, mapping and mapped bridge tests: 17/17 passed.
  Seven new test groups exercise actual catalog IDs with mock provider responses,
  no default dispatch, wrong service identity, exact program paths, duplicate
  rejection and ambiguous-response recovery, contract/scope checks, private
  evidence, and signed identity plus response correlation.
- Full Node suite: 149/151 passed. The same previously documented RSVP and
  live check-in lab tests failed. No new failures.
- Full Academy package build must be run on the Mac. New design cards have not
  been visually/browser-tested in this workspace. The 16 earlier emulator
  groups were validated on the Mac before these changes, not rerun here.

## Mac validation

```bash
cd ~/LeadWise-Intel-Recovery
git apply --check ~/Downloads/LeadWise-Intel-Mapped-Adapter.patch && \
git apply ~/Downloads/LeadWise-Intel-Mapped-Adapter.patch && \
pnpm typecheck && \
npm --prefix integrations/leadwise-academy/functions run build && \
node --test tests/intel-production-bridge.test.cjs tests/intel-production-identity.test.cjs tests/intel-production-mapping.test.cjs
```

Optional, read the same offline exports for the additional contract/slug candidates
(no API call; output only reviewed catalog metadata):

```bash
node scripts/intel-verify-coursera-mapping.cjs \
  ~/leadwise-coursera-exports/coursera_programs.json \
  ~/leadwise-coursera-exports/leadwise_course_catalog.json
```

Expect six catalog matches and six mapped Services card keys (including the two
candidate additions), but `activationAllowed: false`. Contract candidates may be
null if the old export does not contain those fields.

## Remaining gates — no production activation

1. Verify live Vercel federation, exact production team/project, dedicated
   invoker and runtime identities, private Cloud Run service audience, and
   published Firestore rules. The separate identity probe remains disabled.
2. Confirm actual contract/seat allocation, current catalog, stable provider
   external learner identifiers and report access. Contract IDs from the previous
   export are only candidates. No assumption that 500 seats remain available.
3. Wire the real production endpoint, scoped Secret Manager bindings and
   Services approval ledger to the mapped adapter after those gates. Existing
   workflow must not switch to production until its deployment-specific
   verification, rollback and credential isolation are reviewed.
4. Historical inventory/reconciliation remains a separate read-only approval
   gate. Verify browser/PDF, final regressions and a separately approved pilot.
5. Do not deploy or push, write production data, change IAM, create credentials,
   incur extra infrastructure costs, or send actual invitations without approval.

No real provider calls or production cloud services were contacted during this
implementation. No changes to live learner records.
