# LeadWise Intel — Single-contract and extensible mapping checkpoint

Base: Sarah's local feature/intel-coursera-contract commit dced089; this isolated
workspace reconstructs that source state. Owner confirmed one shared Coursera
agreement with an original allocation of 500 seats. Remaining seats and
per-program current entitlement have not been verified.

## Changes

- Added an explicit server-owned `{mode:'program-default'}` allocation. In that
  mode the invitation request contains no contractId query parameter. Missing
  allocation never implies default. Existing named-contract strings remain
  supported and retain their original approval digest representation.
- The initial six exact mappings have a frozen, review-only allocation candidate.
  It is not installed in production, does not toggle a feature flag, and does
  not assert that a seat is available.
- Configured additional server-reviewed pathways are additive. The six existing
  keys and target associations cannot be overwritten or aliased. New pathways
  still require a valid organization, exact program/content/type association
  in the server-owned catalog snapshot and explicit allocation. A new pathway
  is not automatically published as a learner card or treated as verified just
  because its content appears in the catalog.
- Existing dispatch claims, duplicate locks, signed identity checks, receipt
  recovery and separate outcome statuses are unchanged. A default invitation
  remains a program invitation, not an assertion of email delivery, enrollment
  or completion. With default allocation no named-contract equality check is
  possible for progress evidence; exact provider identity, program, content,
  timestamps and attempt review still apply. Existing named allocations retain
  their contract check.
- No rules, intake form, production flags, live credentials, provider HTTP
  endpoints, or historical records were changed.

## Validation

- Focused test groups: 21/21 passed with injected provider/identity transports.
  Includes six default requests without a contract ID, existing named requests,
  fail-closed missing/malformed/changed allocations, durable replay, synthetic
  seventh pathway validation, and scoped progress evidence.
- Complete Node suite including the Academy preview tests: 153/155 passed.
  Known failures: RSVP requires auth and repeats only count once; closed
  checkpoints cannot write; live check-ins replace previous color.
- Services nonincremental TypeScript check and strict Academy changed-module
  compilation passed. Full Academy package build was not rerun here; the
  Mac must run its pinned package build. No fresh emulator/browser run this
  checkpoint; previous emulator results predate this patch.
- No actual Coursera requests, emails, invitations, cloud writes or deployments.

## Mac verification

From your existing branch, apply only this incremental patch:

```bash
cd ~/LeadWise-Intel-Recovery
git apply --check ~/Downloads/LeadWise-Intel-Single-Contract.patch && \
git apply ~/Downloads/LeadWise-Intel-Single-Contract.patch && \
pnpm typecheck && \
npm --prefix integrations/leadwise-academy/functions run build && \
node --test tests/intel-production-bridge.test.cjs tests/intel-production-identity.test.cjs tests/intel-production-mapping.test.cjs
```

Expected focused count: 21. Full regression (with the existing source alias
hook): `node --require ./tests/register-source-alias.cjs --test tests/*.test.cjs integrations/leadwise-academy/invitation-preview.test.cjs`.

## Remaining work

The mapped production handler is still a candidate, not exported as a live
Academy HTTP function or wired to the real Intel approval route. Review and
complete that wiring under separate deployment/identity gates; bind the
server-owned catalog and explicitly reviewed allocation configuration, use
Secret Manager credentials, and verify seat accounting and provider permissions
before any approved pilot. Historical inventory, live rules/backup verification,
service identity/IAM, rollback and production activation remain separately
authorized. No new live changes are approved by this checkpoint.
