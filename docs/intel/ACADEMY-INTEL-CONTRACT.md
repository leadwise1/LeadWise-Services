# Academy → Intel evidence contract (isolated candidate)

This is the Services-side bridge and a synthetic Academy-side sender proof, not a modification of the separate `leadwise-foundation-academy` repository. A read-only source lookup could not retrieve that repository: available Vercel repository/project lookups did not return it and the GitHub Git transport could not establish a trusted TLS connection. The Services base does include server-side Coursera reporting helpers in `src/lib/coursera.ts`. Their flexible per-course enrollment report fields do not establish a verified program-attempt identity or invitation schema. Do not treat those fields, percentages, learner email, names, course titles, or a delivery receipt as whole-program completion. No real Coursera endpoint was called.

## Local-only data contract

- `POST /api/admin/intel/academy`: authorized Intel verifier may explicitly link an existing canonical enrollment to one synthetic provider attempt with dated staff evidence, import a bounded normalized synthetic export, or reconcile its existing notification outbox receipt.
- `GET /api/admin/intel/academy?enrollmentKey=...`: authorized administrator gets only link/receipt-presence booleans. Private enrollment identity remains in the existing private lookup. Neither provider identity nor the canonical enrollment key is projected into the LMI report.
- `POST /api/admin/intel/academy/sync`: isolated server-to-server receiver. Requires the separate sync flag, all write/report flags, both loopback emulators, matching demo project and a synthetic-only HMAC key injected to the server at test startup. Signature is HMAC-SHA256 of the exact UTF-8 body with the method, path and 13-digit Unix ms timestamp separated by newlines. Headers: `x-intel-timestamp` and `x-intel-signature: v1=<hex>`. Five-minute freshness and constant-time comparison; reject invalid keys or payloads. No new frontend secret. Fixture event replay is transactionally idempotent; no automatic external fetch or invitation. A real receiver would also need production-specific machine identity, rotation, replay/rate-limit controls, audit and authorization review before release. This candidate deliberately cannot run outside a demo emulator.

The explicit fixture crosswalk is synthetic only:
| Academy provider program | LeadWise program |
|---|---|
| synthetic-data-path-v1 | data-analytics |
| synthetic-security-path-v1 | google-cybersecurity-cert |
| synthetic-ai-path-v1 | google-ai-cert |

Fixture organization is `synthetic-org`. All provider identifiers must start with `synthetic-`. This is not a claim about Coursera's true org/program IDs.

Example normalized export (synthetic):
```json
{
  "schemaVersion": 1,
  "provider": "coursera",
  "source": "academy-synthetic-export",
  "events": [
    {
      "eventId": "synthetic-enrollment-e1",
      "attempt": {
        "organizationId": "synthetic-org",
        "providerLearnerId": "synthetic-learner-1",
        "providerProgramId": "synthetic-data-path-v1",
        "providerAttemptId": "synthetic-attempt-1"
      },
      "observedAt": "2026-12-01T12:00:00Z",
      "scope": "program",
      "dimension": "enrollment",
      "value": "confirmed"
    }
  ]
}
```

Supported normalized dimensions: invitation, enrollment, completion. A notification status is not accepted from Academy. Use verified provider program-level observations only; course/module events are counted as ignored. Unmatched or mismatched attempts, invalid or future evidence, stale events and incompatible status transitions are counted separately, not merged, inferred or applied. Imports process at most 100 events sequentially; if a transaction errors, the request stops (earlier completed transactions remain; all recorded events are idempotent on resubmission). A duplicate event identifier with changed content is a conflict, not a correction. Explicit verified manual correction remains separate. Program completion requires confirmed enrollment and program-level evidence. No outcome or demographic value is taken from provider evidence.

## Private storage and status logic

- `intel_academy_links/{privateHash}`: one explicitly reviewed provider attempt, linked canonical enrollment, actor UID, evidence reference and capture date. Key binds provider + organization + attempt. Reverse private document: `intel_enrollments/{enrollmentKey}/academy/link`. A provider attempt cannot be assigned to two canonical enrollments, a canonical attempt cannot silently rebind. Multiple programs and independently evidenced repeat attempts preserve their own canonical and random report IDs.
- `intel_enrollments/{enrollmentKey}/status_events/{privateHash}`: evidence provenance and fingerprint; duplicate event is a no-op. Update only statuses, observation timestamps, revision and the existing report projection in one transaction. Do not change intake, baseline, enrollment ID or report ID.
- `learner_enrollment_outbox/{eventId}`: existing link must match the canonical forward pointer, reverse Intel enrollment key, UID and course. A terminal Sent/Failed receipt with a valid timestamp updates notification alone. Pending, missing or mismatched records do not imply an invitation or enrollment. The adapter **does not write to the outbox, send a receipt or call an invitation API**. The only synthetic outbox mutations are by test fixtures.

All new paths are explicitly denied to direct Firestore clients (including logged-in administrators); server authorization is separate. The report still has exactly seven allowlisted fields, independent stable random enrollment pseudonym, baseline ZIP/income/employment, program, learning status and structured outcome. All names, account/attempt/provider identifiers, key hashes, timestamps used for filtering, notes and evidence are private.

## Before a real Academy producer is implemented

Obtain the actual Academy source at a verified revision and review its existing server-only Coursera OAuth client and actual reporting/invitation contract in a sandbox or sanitized fixture. Confirm immutable organization, provider learner, program and attempt IDs; separate course-vs-program reporting; authoritative invitation and enrollment transitions; status timestamps; pagination and rate limits; error/retry semantics. Define crosswalk using verified provider IDs, explicit evidence and separate attempts; no matching by email alone. Add a server-only production transport identity and narrow permissions, secret rotation, bounded request limits, replay controls, and restricted audit logs. The production endpoint(s) and transfer principal must be separately approved; no live provider reads, writes or sends in this cycle.
