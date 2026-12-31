# Intel V2 — historical reconciliation checkpoint (2026-12-31)

## Scope

Local branch `feature/intel-v2-validation`, based on `7add47d`. The Vercel alias for `services.letsleadwise.org` was resolved to the production build at this commit, on `feature/employer-marquee`. Sarah confirmed both unified-onboarding flags are true in the correct Vercel project, all five original Firestore collection paths exist, and the database is `(default)` / Standard Edition. This is strong evidence of unified onboarding; the deployed flags and historical data still need authoritative reconciliation.

The inventory script `scripts/intel-reconcile-readonly.cjs` reads five queries and emits only aggregate counts. It never writes to Firebase, contacts Coursera, sends notifications, creates reporting IDs, exports private records, or creates migration mappings. It rejects execution unless the isolated `demo-intel` emulator is explicitly selected. No production credentials are needed or accepted by this CLI. It is intentionally not a live migration tool.

- `artifacts/leadwise-web/users/{id}/profile/intake` and `users/{id}/profile/intake` are filtered by exact paths from the `profile` collection group, including subcollections with missing parents.
- `learner_accounts/{uid}/enrollments/{courseId}` is filtered by exact path from the `enrollments` collection group, including orphaned subcollections.
- Root `learner_accounts`, `learner_intakes` and `learner_enrollment_outbox` are read separately.
- Normalized email + course ID defines a potential overlap, not a match to be migrated. Multiple UIDs sharing one email are flagged. Unlinked anonymous records and all historical enrollments remain separate; never match using ZIP, income or employment status.
- Raw stored status labels are counted separately by dataset, not treated as verified attendance or completion. Notification delivery is never proof of enrollment. No verified-enrollment total is asserted without authoritative evidence.
- Missing demographic fields and unrecognized controlled values are counted without displaying the values or identities. Baseline gaps for original demographic rows do not establish that another program enrollment has the same baseline.

## Local validation

`node --test tests/intel-reconcile-readonly.test.cjs` (5 synthetic tests passed). The test covers multi-program enrollment, ambiguous identities, privacy, orphaned records, conflicting course IDs and read-only database adapter calls. Executing without emulator configuration also fails closed as expected. Real Firestore emulator integration also passed on 2026-12-31. The official Firestore emulator 1.19.8 JAR (SHA-256 verified) ran directly under Java 21, using loopback `127.0.0.1:8080`, project `demo-intel`, single-project mode with mismatches rejected, and the candidate rules. The fresh emulator was seeded with 12 synthetic documents, including parentless profiles, an orphaned enrollment, two outbox notifications and unrelated collection-group documents. Two separate CLI executions produced identical aggregate output; exact path filtering, privacy, counts and unchanged fixture documents were verified. The emulator stopped afterward. No production reads or writes. The optional Firebase CLI install was stopped while a native dependency installed; the direct emulator test succeeded without it or application dependency changes.

When a fresh isolated synthetic emulator is running on 127.0.0.1:8080 with project `demo-intel`, run:

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 INTEL_RECONCILE_PROJECT=demo-intel node scripts/intel-reconcile-readonly.cjs
```

Do not point it at real Firebase. No live record counts have been collected.

## Required approval before any live reads

1. Database ID and Standard Edition are confirmed by the operator; verify target project against the actual production connection and inventory query bounds/indexes and expected read charges. Review the current daily usage and billing plan before approving a budget. Collection group reads may also read unrelated profiles and enrollment collections before client-side filtering; replace with a bounded, paginated and approved read plan before using live credentials. The current implementation is memory-resident, not a consistent snapshot and not intended for production-sized datasets.
2. Use an explicitly authorized least-privilege read-only identity, separately from the existing application Admin SDK credentials; implement an explicit project/database allowlist and cost limit. Do not retrieve/display credentials or personal records in chat or logs. No changes to production IAM or rules without approval.
3. Review aggregate counts and preserve ambiguities in a private review queue. Corroborate enrollment/invitation/completion with authoritative program evidence, not outbox status. No automatic merge or historical inference.
4. Before migration, agree on an affordable, encrypted and access-controlled recovery copy and verify recoverability. PITR and scheduled backups are disabled and were deferred for cost. Read-only inventory is not a backup. Any production reads or backup services can incur charges; verify the budget and obtain explicit approval first.
5. Review and test migration dry run and rollback from a separate branch. No push, deployment, production migration, data modification or real invitations in this checkpoint.
