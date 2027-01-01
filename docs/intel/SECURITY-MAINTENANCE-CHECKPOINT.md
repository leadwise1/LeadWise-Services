# LeadWise Intel — security maintenance checkpoint

Date: 2027-01-01
Base: feature/intel-coursera-contract, 89f5493 (prospective cutover).
Isolated source patch; production has not been changed.

## Scope

- Root Services Next.js 16.2.6 → 16.5.3, Firebase client 11.10 → 13.5.1, Firebase Admin 10.3.0 → 14.7.0, Zod 3.25.76 → 4.6.7 and PostCSS 8.5.23.
- Updated the canonical pnpm lockfile and pinned patched transitive packages in pnpm-workspace.yaml. Removed the stale root npm package-lock (it described Next 9 rather than the actual pnpm application). Retained Academy's independent npm lockfile and backend implementation.
- Adapted the Services Admin initialization to the modular SDK, keeping the narrow existing route interface intact. Converted old type imports and synthetic emulator helpers. Corrected the test double's missing income-band list for Zod 4.
- Added three real-SDK, no-I/O initialization tests: no credentials, incomplete emulator gate, and a valid synthetic demo app. No learner information is used.
- No edits to Firestore rules, enrollment logic, course mappings, UI design, reports, provider credentials, or live services.

## Validation

| Check | Result |
| --- | --- |
| Initial Services production audit | 9 critical, 57 high, 57 moderate, 18 low |
| Final Services production pnpm audit | 0 advisories, 276 dependencies |
| Final full Services pnpm audit | 0 advisories, 556 dependencies |
| Academy separate npm production lockfile audit | 0 advisories; unchanged |
| Frozen pnpm install | Passed (isolated with lifecycle scripts disabled) |
| TypeScript | Passed |
| Regression tests | 163/165 passed, including all 3 added initialization tests |
| Known unrelated regressions | RSVP requires auth and repeats only count once; closed checkpoints cannot write; live check-ins replace previous color |
| Final local Next build | Passed (demo-only environment, no credentials) |
| Real Firebase Auth/Firestore + browser/PDF after SDK update | Pending Mac rerun |

Audit results reflect current advisory data and graph scope; they are not proof of security or the deployed site's condition. The earlier GitHub default-branch advisory count is a different graph. Next.js warns that React 18 support is deprecated in the Next 16 line; React 19 is a separate future maintenance item. No production credentials were used for the build or tests.

## Next isolated checkpoint

Apply the patch on the Mac development branch, use pnpm (not root npm install), rebuild the separate Academy fixture, and run both demo-intel emulator suites and the Chrome/PDF fixtures. The previous validation is not a substitute for this SDK-upgrade retest. Keep next-env.d.ts out of any commit unless its regeneration is intentionally reviewed. Do not push until the isolated checks have passed and the administrator has approved a new protected preview. Do not merge main, enable flags, deploy Firebase rules, migrate/delete records, or send live invitations. Historical data remains intact and the production cutover approval is separate.
