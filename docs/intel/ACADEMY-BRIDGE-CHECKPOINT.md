# LeadWise Intel — Academy bridge development checkpoint

Base on Sarah's Mac: `6643c17` on `feature/intel-coursera-contract`.
This is an additive incremental patch, not a replacement for the validated contract patch.

## Implemented

- Separate Academy-owned private dispatch/lock collections, with signed, correlated
  request and response envelopes; distinct demo request and lock keys. The client
  is loopback-only, the service demo-project-only, and the exported function
  requires the Functions emulator. No real network is used by the mock provider.
- Transactional duplicate protection, durable receipts, and receipt recovery via
  a signed read-only operation rather than reading Academy records from Services.
  Ambiguous provider responses are stopped for review; no automatic resend.
- Exact configured synthetic credential mapping. A verifier explicitly binds a
  provider attempt before the progress refresh becomes available. Provider
  timestamps and identity/credential correlation are checked. Provider status
  cannot establish an employment outcome; 100% progress alone is not completion.
- A conditional Refresh learning evidence action uses the existing Intel design.
  Private identity and impact history remain separated from the report projection.
- A dedicated two-project emulator configuration and HTTP scenario are included.
  Existing same-project preview remains available for regression tests.

## Actual validation in the development workspace

- Services TypeScript compilation with incremental compilation disabled: passed.
- Academy bridge and protocol modules compiled against strict NodeNext settings
  with the available root TypeScript 5.9.3 and Firebase Admin declarations: passed.
- Seven new bridge unit tests: 7 passed, including exact replay, tampering, response
  correlation, duplicate lock, ambiguous result, progress vs completion, and limits
  on project/identity/URL.
- Full Node test suite: 132/134 passed. The same two existing lab API tests failed
  (RSVP and live check-in), matching the supplied 125/127 Mac baseline.
- JS and shell syntax checks and git diff whitespace checks: passed.
- Full Academy Functions package build, new two-project real emulator test, and
  browser revalidation: NOT run here. The workspace lacks Firebase CLI and
  the Academy package's installed dependency tree. The included test is a
  candidate, not a passed test.

## Mac validation (run from the existing recovery branch)

```bash
cd ~/LeadWise-Intel-Recovery
git apply --check ~/Downloads/LeadWise-Intel-Academy-Bridge.patch &&
git apply ~/Downloads/LeadWise-Intel-Academy-Bridge.patch &&
pnpm typecheck &&
npm --prefix integrations/leadwise-academy/functions run build &&
INTEL_BRIDGE_TEST_MODE=1 firebase emulators:exec --project demo-intel \
  --only auth,firestore --config firebase.intel-bridge-emulator.json \
  'bash tests/run-intel-emulator-local.sh'
```

Then run the previous emulator scenario separately with its original configuration.
The test starts two separate synthetic Firestore project namespaces on the same
local emulator. This is a functional boundary test, not a deployed IAM test.
No real Google or Coursera account, data or secrets are required. Do not run
against a production Firebase project. Never paste a real token or secret.
The original regression test command is:
```bash
node --require ./tests/register-source-alias.cjs --test tests/*.test.cjs integrations/leadwise-academy/invitation-preview.test.cjs
```

## Remaining before production readiness

1. Run both real emulator scenarios and full Academy package build; verify the
   conditional progress UI and PDF/report privacy in a browser.
2. Implement and validate actual service-to-service authentication (e.g. scoped
   identity token with verified audience and invoker IAM), production secret
   injection/rotation and deployment-specific configuration. This bridge uses
   demo HMAC only; no production endpoint is enabled.
3. Verify real Academy catalog mapping and provider attempt identity semantics
   for the enrolled program. The synthetic attempt identifier is NOT a claim
   that Coursera supplies an equivalent real identifier. Confirm official report
   permissions and scope, seat accounting, reconciliation, and rollback. Verify
   published rules and effective IAM separately in both projects.
4. Historical reconciliation remains a separate read-only approval gate.
5. Obtain explicit approval before any live deployment, live data read or
   migration, credential change, or real invitation.

No production system was contacted or modified in this development cycle.
