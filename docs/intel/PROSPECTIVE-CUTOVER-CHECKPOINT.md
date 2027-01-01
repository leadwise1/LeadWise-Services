# LeadWise Intel v2 — prospective cutover candidate
January 1, 2027. Incremental patch for Mac checkpoint `6b8f113`.
No production deployment, data writes, IAM changes, migrations, deletions, or invitations.

## Baseline and decision
One completed read-only inventory (2027-01-01T07:57:11.330Z) returned 625 documents:
72 accounts, 79 unified enrollment documents, 189 private intake profiles
(32 artifact, 157 root), 218 anonymous intake documents, 67 outbox documents.
It is not a backup, date-filtered annual total, or verified count of beneficiaries.
October 17 PDF contains 320 status-bearing rows, including 103 adjacent pairs
with matching demographics/status but different ID styles. These are not
proven duplicate enrollments. Preserve both reports and the original database.
Do not infer loss, overwrite or merge records, or promote Pending/Sent into enrollment.

## Candidate behavior
An independent explicit prospective-release scope replaces the need to label
historical reconciliation approved. No scope or production switch is enabled
by this patch. Activation time is a future operator decision; never backdate.
- All existing historical intake, account and enrollment records remain in place.
- New course requests after the actual cutover may create v2 records as part of
  the existing transaction. Historical claims, a matching legacy course, existing
  unified enrollment, or pre-existing outbox record are not imported or re-issued
  as new v2 records. A returning learner requesting a different course can qualify.
- Existing intake/account and notification compatibility remains; new first-time
  learners continue to receive the same private profile and legacy reporting row
  as before. No new database is required. The archived PDF is a fixed snapshot;
  the legacy live report is not frozen and will continue to receive such rows.
- Reports include a server-supplied cutoff notice in prospective mode. Seven
  row fields and random reporting IDs are unchanged.
- Production report/admin write/shadow write/progress flags are separately
  default-off. The Academy invitation route remains separately gated by verified
  identity, runtime mapping and explicit live-invitation enablement. Provider
  history and seat checks remain mandatory.
- The historical-reconciled release path is unchanged when prospective settings
  are unset. Simultaneously approving reconciliation and prospective scope fails closed.

## Production preflight — not authorized or performed
1. Save the current two PDFs to restricted storage; keep the October report.
   Record unfiltered row counts, date cutoff, and discrepancy. A PDF is not a
   recoverable backup. Do not delete historical Firestore documents or disable
   historical access needed by learners. Confirm recovery and retention strategy
   before any destructive operation (none is planned).
2. Verify target production deployment, approved rules, existing admin access,
   exact production Firebase project, unified onboarding flags, and production
   candidate. Use bounded read-only verification with separate approval to prove
   the new Intel collections (including intel_enrollments, intel_reporting_v2,
   intel_reporting_ids, intel_enrollment_sources) are empty before first
   prospective activation. The earlier inventory did not scan these collections.
   If nonempty, stop: this candidate does not filter existing Intel v2 rows by
   cutoff; the activation relies on a verified empty starting ledger. Do not
   purge them. Resolve their provenance and scope before enabling reports.
3. Run local Auth/Firestore emulator and browser workflow checks after applying
   this incremental patch. Candidate rules are NOT to be blindly deployed.
4. Obtain explicit activation approval and coordinate the actual UTC cutoff with
   deployment. The following settings are design documentation, not commands:
   INTEL_PRODUCTION_SCOPE=prospective
   INTEL_PRODUCTION_PROSPECTIVE_APPROVED=true
   INTEL_PRODUCTION_CUTOVER_AT=<actual canonical UTC timestamp, e.g. YYYY-MM-DDTHH:mm:ss.sssZ>
   INTEL_PRODUCTION_RECONCILIATION_APPROVED=false (or unset)
   INTEL_PRODUCTION_RELEASE_APPROVED=true only after release approval.
   Never enable live provider flags at this stage; stage reporting and intake
   capture independently from Academy.
5. Acknowledge any enrollment during the deployment window or rollback remains
   available in legacy/unified storage, but is not automatically backfilled to
   v2. Review those separately. Turn off new flags to roll back, never delete
   captured records or change cutoff to conceal a gap.
6. Live Coursera permission, runtime identity probe, approved allocation and
   verified remaining seat capacity are separate gates. No real invitation until
   expressly approved.

## Validation
Local isolated source snapshot matches the previously supplied progress dashboard
patch. TypeScript compiler invoked directly with installed dependencies:
`./node_modules/.bin/tsc --noEmit` passed. The pnpm wrapper attempted its own
install and stopped at its dependency build-approval policy; no dependency
configuration change was retained. Targeted tests: 48/48 passed; full suite
160/162, same two known lab API failures. New tests cover prospective approval,
canonical cutoff, ambiguous configuration, new versus historical attempts,
outbox preservation, and independent invitation route live flag.
The changed route tests use synthetic transaction mocks. This specific patch
has not yet been rerun in real emulators or a browser. Existing earlier
emulator/browser results apply to the prior checkpoint, not this patch.
