# LeadWise Intel: production read-only reconciliation review

**Prepared:** December 31, 2026 (Central Time)
**Branch:** `feature/intel-v2-validation`, base `7add47defff8df2386069806857da49b701e11da`
**State:** prepared and reviewed, production execution LOCKED. No live reads, live credentials, writes, exports, emails, invitations, IAM/rules changes, commits, pushes or deployments.

## Target verification and scope

- The actual `services.letsleadwise.org` production Vercel alias was previously resolved to base commit `7add47d`; its checked-in Firebase client and server configuration both default to `leadwise-services-rule` (possible runtime overrides are not exposed here).
- Sarah confirmed the project and existing collection paths. The read-only Firebase Console check confirmed `leadwise-services-rule`, database `(default)`, Firestore Native, Standard Edition, location `us-south1`, scheduled backups disabled, and 947 reads / 158 writes during the displayed last 24 hours. The dashboard is not a billing/quota measurement; it excludes some operations and may lag.
- The future executable uses only `https://firestore.googleapis.com/v1/projects/leadwise-services-rule/databases/(default)` (metadata GET) and `.../documents:runQuery` (read-only query POST). Before any document query, the metadata response must match the exact resource name, location, mode and edition above, and explicitly report `freeTier: true`. Otherwise it stops. No metadata or document requests have been made by the new production script.
- No other endpoints, project names, database IDs, provider calls, write methods, transaction starts, index creation, service-account key files, default credentials, or SDK retry machinery are used. The transport is not exported. Do not use production application Admin SDK credentials for this audit.

## Query review and cumulative budget

| Dataset scanned | Query | Allowed payload fields | Relevant path filter |
|---|---|---|---|
| Accounts | Root `learner_accounts` | email | Root account document only |
| Unified enrollments | `enrollments` collection group | courseId, status | `learner_accounts/{uid}/enrollments/{docId}` |
| Legacy profiles | `profile` collection group | email, courseId, status, ZIP, baseline income, baseline employment | `artifacts/leadwise-web/users/{id}/profile/intake` or `users/{id}/profile/intake` |
| Anonymous rows | Root `learner_intakes` | status, ZIP, income, employment | Root intake document only |
| Notification evidence | Root `learner_enrollment_outbox` | uid, courseId, status | Root outbox document only |

Each query uses only its minimal projection and a document-name ascending order/cursor. No offsets, aggregates, external provider calls, or unordered scans. The groups can still return unrelated documents; those also consume the shared budget, are excluded in memory, and are counted as excluded without printing their paths. No profile names, private impact notes, evidence, credentials, report IDs, or raw records are printed or written to disk. The raw matching keys exist temporarily in process memory only. Do not enable shell tracing or HTTP debugging.

- **Hard cumulative limit 5,000 retrieved documents**: every returned document counts, before filtering, duplicates and malformed document checks included. A query's limit is `min(250, 5000 - previously retrieved)`. All requests run sequentially. Exactly reaching the limit on a full page is incomplete; no extra document query or probe is issued. One metadata request is separate from the document budget.
- At most 25 `runQuery` requests. 20-second absolute timer per request and a 15-minute inter-request stop threshold; no retries, failover, redirects, automatic token refresh, automatic resume or additional credential discovery. A failed/indeterminate request stops, with confirmed retrieved count and worst-case requested page size recorded; never claim an unknown failed-page count as zero.
- On malformed, oversize, duplicate, wrong-target, non-200, timeout, or inconsistent-snapshot response, stop and report only a fixed failure classification and aggregate coverage. On any incomplete scan, cross-source findings are withheld; per-source retrieved/relevant/excluded counts are lower bounds, not complete results. The program does not truncate output and falsely label it complete.
- Every query uses the same recent snapshot readTime (30 seconds before the scan's clock); verify supplied response timestamps. Firestore supports recent timestamp reads within an hour without PITR enabled. A server clock mismatch, unavailable index or unexpected response causes a safe stop. No index or backup is automatically enabled.
- A 5,000-document cap is NOT a cap on billable units. Firestore bills document reads, possibly index entries, empty-query minimums and other usage. The query uses just the `__name__` order/cursor (no other range fields); Google documents an index-entry billing exemption for queries with at most one range field. A rough ordinary-case planning ceiling of 5,025 document/empty-query read units is not a guaranteed billing limit. Queries that error, concurrent workload, bandwidth, and billing accounting can change actual cost. Review real current headroom before approval; don't purchase services or exceed an approved budget.

## Identity, enrollment and report policy

- The inventory preserves each stored enrollment document and counts valid account/program pairs; separate programs remain separate. Multiple accounts with the same normalized email and potential overlap with legacy intakes are review candidates, never automatic merges. Invalid course IDs/orphan enrollment records are separately counted, not dropped from source inventory. Anonymous rows remain independent; no ZIP/income/employment matching.
- Existing historical enrollment states remain raw stored labels. The outbox `Sent` status is a notification receipt, not an invitation acceptance, enrollment confirmation or completion. `independentlyVerifiedEnrollmentCount` is null until authoritative evidence is reconciled separately. No report IDs are generated by this inventory. The Intel V2 independent reporting ID design is unchanged.
- Baseline gap counts are source-specific. The resulting JSON is an aggregate internal reconciliation checkpoint, not a funder-facing report, deduplicated learner total or backup.

## Approval and credential preflight, not performed

1. Confirm the exact production project, database and that the actual authorized identity is restricted to read-only Firestore permissions (`roles/datastore.viewer` or equivalent narrowly scoped read-only permissions). Review effective IAM permissions; do not assume a viewer role alone overrides other inherited write permissions. No IAM changes/grants authorized by this plan. Prefer an existing dedicated read-only identity with short-lived OAuth credentials. If none exists, obtain separate approval for a secure approach. Keep the token in the user's local environment, use stdin only, never paste in chat, log, save or use a production writer credential. The script alone cannot prove the token's effective permissions.
2. Confirm daily billing/quota headroom and expected result bounds; retain the 5,000 cumulative document limit. The metadata call verifies free-tier eligibility but not available daily quota. No paid services are enabled. If a complete inventory cannot fit, stop for review; no automatic second execution.
3. Obtain Sarah's explicit authorization for a **single read-only production run** after reviewing costs, credential scope, and code. The checked-in draft constant `PRODUCTION_EXECUTION_APPROVED = false` must remain false until that approval; in addition, the executable requires exact target and max-document arguments and a noninteractive short-lived token via stdin. It refuses emulator and unsafe debugging/TLS override environments. The first live action would be metadata verification only, then bounded queries if all preflight checks pass. Restore the execution lock after the one approved run.
4. Return aggregate coverage/findings only. No migration, rules deployment, learner communications or real Coursera API calls. Before any migration, separately approve a recovery copy, validation, rollback and data write plan; disabled disaster recovery remains unchanged.

## Tests and remaining limitations

- `node --test tests/intel-reconcile-production.test.cjs tests/intel-reconcile-readonly.test.cjs`: **16/16 passed** (11 new production-reader synthetic unit tests + 5 prior synthetic tests). Mock transport tests assert target verification, free-tier gate, projected fields, exact path filtering, multi-program counts, orphan preservation, independent notifications, no private output, exactly 5,000 retrieved including unrelated data, shortened final page, empty-page completion, zero retries, fixed snapshot timestamp, duplicate detection, response limit violation and safe error handling. `node --check scripts/intel-reconcile-production.cjs`: passed.
- The original emulator-only inventory previously passed a real disposable Firestore emulator integration. The new production REST runner has not been executed, authenticated or tested against a live API. Mock tests do not prove real production index availability or effective IAM. Any unexpected real response stops; no raw data is printed. The current branch remains uncommitted, with no package dependency changes.

## Documentation checked

- Firestore database metadata: https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases/get
- Database metadata fields: https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases
- RunQuery (including readTime): https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases.documents/runQuery
- Query projection, collection groups, limits and cursors: https://cloud.google.com/firestore/docs/reference/rest/v1/StructuredQuery
- Billing and index-entry exceptions: https://firebase.google.com/docs/firestore/pricing
- Quotas: https://firebase.google.com/docs/firestore/quotas
