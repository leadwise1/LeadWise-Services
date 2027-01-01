# Intel progress and dashboard release candidate
Base: Mac commit 79f5bc9 (history and shared seat budget). No production changes authorized.

## What is wired
- An authorized verifier can refresh exact Coursera program-level evidence for a durable version 2 invitation receipt (HTTP 201, matching program and external identity). The authenticated Academy bridge performs the scoped report lookup. The request accepts only an enrollment key and revision, never learner/provider identifiers.
- A private immutable binding associates a returned provider record with one Intel enrollment, dispatch and enrollment timestamp. A changed mapping, ambiguous identity, stale revision, changed attempt timestamp, or competing binding stops for review. Same-observation replay does not write twice. No matching report row is not negative evidence.
- Confirmed enrollment requires a qualifying provider enrollment record; completion requires explicit completion evidence and timestamp. Percentage alone is not completion. Withdrawal/corrections are not reversed automatically. Employment findings and baseline intake remain independent.
- The seven-field LMI projection is updated in the same transaction as the private status record. Provider evidence, identity, attribution and percentages remain private. New private link collection is explicitly client-denied.
- Production dashboard shell and admin navigation are separately opt-in, using the existing LeadWise design; report, notes, invitation, notification receipt and program evidence permissions are enforced server-side. Existing demo/synthetic operations stay demo-only. Existing intake flow remains in place; additive shadow writes remain independently disabled.
- Progress refresh is administrator-triggered, not scheduled polling. Historical manually enrolled learners are not automatically matched by email; reconciliation requires a separate approved inventory and verified history. No seat release is inferred from learning evidence.

## Disabled-by-default release gates
These names describe the candidate; do NOT set them during local validation.
- Exact Services project leadwise-services-rule, Vercel production, no emulator/demo flags.
- INTEL_PRODUCTION_RELEASE_APPROVED and INTEL_PRODUCTION_RECONCILIATION_APPROVED must both be true before any production release flag is effective.
- INTEL_PRODUCTION_REPORT_ENABLED: authorized report/ledger access.
- INTEL_PRODUCTION_ADMIN_WRITES: authorized status/note/invitation/progress writes.
- INTEL_PRODUCTION_SHADOW_WRITES: additive records for new eligible intake events.
- INTEL_PRODUCTION_ACADEMY_PROGRESS_ENABLED: progress panel/API, also requires the independently gated Academy production invitation connection and INTEL_ACADEMY_LIVE_PROGRESS_ENABLED to retrieve evidence.
- NEXT_PUBLIC_INTEL_PRODUCTION_DASHBOARD: UI shell only; it grants no server privileges.
Prior Academy identity, history, reviewed mapping, shared allocation, and dispatch flags still apply. No flags are enabled by this patch, and no environment settings are included.

## Remaining acceptance gates
1. Apply to Mac branch feature/intel-coursera-contract at 79f5bc9; run both builds, selected tests, normal Firebase emulator suite and separate-project bridge suite. Verify the existing dashboard/PDF visually in the isolated demo; new production branch tested via mocked signed bridge, not real provider or live Firebase.
2. Obtain an explicit read-only inventory authorization, verify live rules, exact IAM and backup/recovery, and reconcile historical records and shared contract/available seat budget. Do not mark manually enrolled records confirmed solely from email delivery.
3. Verify actual production project/revision, exact Firebase identities, private WIF/Academy service boundary and read-only provider capabilities, reviewed catalog/contract and rollback. Confirm actual current quota and backup costs. No secrets in frontend.
4. Request explicit approval for staged configuration/deployment, then separately for any real invitation. Keep manual fallback, existing report and original records intact.
