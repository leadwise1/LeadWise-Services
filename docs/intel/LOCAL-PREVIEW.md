# LeadWise Intel v2 — isolated development candidate
Source baseline: public GitHub immutable snapshot at `7add47defff8df2386069806857da49b701e11da` (the Vercel production deployment `dpl_6dznzM1JHH8mJSBrxeKFnBXpy8Xf`, READY, branch `feature/employer-marquee`). Downloaded from GitHub's commit tree and checked ZIP CRC. This snapshot has no Git objects; the patch must be applied to a real separately checked-out branch before any release review. No remote branch, push, PR or deployment has been performed.

## Rule comparison (read-only)
The user-supplied December 30 Firebase Rules text was recovered in flattened form; see `supplied-rules.fixture.txt`. This is the supplied live-rule snapshot, not an independently verified active release ID. Console still required sign-in. The repository rules at the exact production commit:
- agree with owner read/create/update, designated admin read, and no delete for artifact intake;
- omit the supplied `learner_intakes/{intakeId}` unrestricted CREATE exception (repo default denies it);
- allow public forum posts/comments and leaderboard/sessions reads not present in supplied snapshot; do not copy the repo rules wholesale onto production;
- do not match root `users/{participantId}/profile/intake`, learner_accounts, outbox or new Intel paths; Admin SDK operations bypass client rules.
- candidate diff explicitly denies direct client access to the new server-only Intel paths, including nested notes/events. Proposed removal of public learner_intakes creation must be verified with active rules and client compatibility before approval. Existing historical data remains intact; unauthenticated learner_intakes submissions cannot independently prove an enrollment, and must be classified as untrusted/unmatched in a future dry-run. No grant qualification is asserted from income bracket alone.

No Firebase Auth authorized domains, API key referrer restrictions, App Check, CORS, production environment variables, or rules release were changed or inferred. Domain allowlisting is not Firestore or server API authorization. New server endpoints verify a revoked-aware Firebase ID token, verified Google account and explicitly configured owner email or server-managed Intel role claims; verifier is a separate capability. Browser only uses existing Firebase client configuration with no new privileged provider/Admin credentials. All new report/read/write modes require local demo emulator flags. Server service credentials must remain secret; review App Check, request rate limiting, least-privilege IAM, API key restrictions, and CORS separately prior to any rollout. Existing production domain settings should be preserved.

## Candidate implementation
- Domain module: CSPRNG UUIDs independent of account UID/email/each other; only private source idempotency key is hashed; allowlisted baseline/learning/outcome report; status evidence independence.
- Repository: create-only transaction reserves report ID, creates private source map, creates canonical enrollment and report projection in one transaction. All reads precede writes. Transaction conflicts/retries preserve mappings. Existing historical raw records untouched. One legitimate new unified request creates the shadow ledger entry and links the new existing-format outbox record. An explicit legacy claim can be represented as unknown, never upgraded by old status labels; preexisting individual intake and LMI rows remain unchanged. Existing enrollment request cap is still one per UID/course; distinct repeat attempts require an explicit new corroborated source identifier and are supported by the repository contract, but there is not yet a new learner-facing attempt workflow. Do not fabricate additional enrollments on retry.
- New admin route and local preview: independent restricted seven-field report, paginated private enrollment ledger, dated private notes including server author and evidence, append-only verification/correction history, immutable baseline, recorded evidence-driven status updates. Verification of older note cannot silently replace a newer outcome. Notes and identity not sent to report. Report only enabled in local demo, requires sign-in and admin role; private mode excluded from print. Older report stays unchanged.
- Existing notification delivery skipped for Firestore emulator. New shadow writes link existing outbox event (no duplicate v2 email or automatic invitation). Actual outbox receipt reconciliation and Coursera provider evidence ingestion remain gated. No provider credentials, invitations, cross-project deployment, migration apply script or external provider network calls added.
- Explicit report IDs are pseudonyms, not anonymization guarantees. Public/funder publication, suppression thresholds, reviewer approvals, reconciled historical totals and access policy remain pending.

## Tests (no live traffic)
Install pinned dependencies in the isolated copy: `pnpm install --frozen-lockfile --ignore-scripts`.
`pnpm exec tsc --noEmit --incremental false`
`node --test tests/intel-*.test.cjs`
Existing tests use path aliases; under Node 24, run with `node --require ./tests/register-source-alias.cjs --test tests/*.test.cjs` (test-only resolution helper). The two baseline lab API tests failing on the current date were reproduced on the untouched production snapshot; unrelated lab behavior was not changed. See EMULATOR-VALIDATION.md for the December 30 real Auth/Firestore emulator and HTTP results. No production build/deploy, and no live records or external providers used. A full browser interaction/print test remains pending.

## Safe future local emulation (not production)
Use an isolated local environment with no real secrets. Example-only variables:
```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
INTEL_V2_EXPECTED_PROJECT_ID=demo-intel
NEXT_PUBLIC_INTEL_V2_LOCAL_PROJECT=demo-intel
INTEL_V2_SHADOW_WRITES=true
INTEL_V2_REPORT_ENABLED=true
INTEL_V2_ADMIN_WRITES=true
UNIFIED_ONBOARDING_ENABLED=true
NEXT_PUBLIC_UNIFIED_ONBOARDING=true
LEARNER_NOTIFICATIONS_ENABLED=false
```
Set COMMUNITY_ADMIN_EMAIL only to the synthetic emulator admin identity; no real credentials. `/admin/intel` visible in local demo modes only; every Intel API is also server-gated. New Intel features are off in all other environments regardless of client UI. Non-emulator release requires separate code review and affirmative approval; never use these flags with real data.

## Remaining gates
1. Authenticate to verify active rules release, DB project identity and configuration metadata; verify exact live flag booleans and HMAC/secret presence without exposing secrets.
2. With explicit approval, export protected backups, verify counts/checksums and isolated restore; do NOT write to live DB. Actual migration inventory and dry-run with provenance require authorized reader and must preserve all legitimate records. Unmatched historical records not silently discarded or merged; preserve raw data.
3. Review and apply patch on a real local dev branch from exact commit. Real emulator authorization and transaction concurrency tests pass. Additional browser print/UX, staging compatibility, production index validation and dry-run reconciliation remain before release.
4. Confirm Academy source and provider capabilities; map stable course/program/attempt IDs, ingest confirmed provider evidence, separately approve any notification worker or invitation workflow. No new provider invocation has been added. Actual outbox receipt reconciliation and provider adapter still outstanding.
5. No production deploy/migration/rules publish/actual emails/invitations until further explicit approval.
