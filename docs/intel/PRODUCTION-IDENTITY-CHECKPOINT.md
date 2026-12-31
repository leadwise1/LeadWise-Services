# LeadWise Intel — production identity and program mapping candidate

Base on Sarah's Mac: `a88e467` (`feature/intel-coursera-contract`).
This change is additive. No real invitation or learner data access is enabled.

## Implemented

- A keyless token-exchange client for Vercel workload identity federation, scoped
  to the Academy project number 694871979702. It exchanges a trusted server-side
  Vercel subject token at Google STS and requests an audience-bound Google ID
  token for a proposed dedicated invoker. It never persists tokens or uses a key.
- An independent private Academy authentication probe, disabled by default.
  Uses Cloud Run IAM plus verification of the signed Google token against the
  official fixed Google JWKS origin, exact issuer, audience, service account
  email and numeric unique ID, and expiration. It accepts only a random nonce
  and returns only a nonce-correlated acknowledgement. No Firestore, learner,
  provider credential, invitation or enrollment operation is exposed by it.
- Existing demo invitation and progress endpoints and flags remain unchanged.
  No production dispatch endpoint or real progress import has been activated.
- An offline verifier for the six Coursera catalog IDs recovered from Sarah's
  earlier diagnostics. It accepts catalog/program JSON exports only; no network
  access, learner records or credentials. It checks exact IDs, English metadata,
  program membership, curriculum counts and course presence. Project Management
  must match the ordered collection and English specialization exactly.
  It prints review-only results; it cannot enable activation.

### Six program candidates

| Academy program | Expected course count from earlier exports | Current Services card |
|---|---:|---|
| Google Cybersecurity | 9 | google-cybersecurity-cert |
| Google Data Analytics | 9 | data-analytics |
| Google AI | 8 | google-ai-cert |
| Google Prompting Essentials | 4 | google-prompting-essentials |
| Google AI Essentials | 5 | No card in reviewed Services source |
| Google Project Management | 7 | No card in reviewed Services source |

The two absent Services course keys are deliberately null. No learner-facing
cards, historical records, or program mapping have been changed. Catalog names
and counts are candidate expectations, not a fresh confirmation from the live
provider. Any changed or incomplete export requires review; it is never guessed.

## Actual validation

- Services TypeScript check, clean nonincremental compilation: passed.
- New tests: 10/10 passed (six identity tests, four catalog checks).
- Complete existing Node suite: 142/144 passed. The two failures are the same
  previously established lab API failures: RSVP and live check-ins.
- Identity tests generate local RSA fixture keys and simulate all HTTP requests;
  no Vercel, Google, or Coursera token service was contacted.
- Academy Functions full package compilation remains to be run on the Mac,
  because the Functions dependency tree is not installed in this workspace.
- The two-project and original emulator integration scenarios passed on the Mac
  before this patch (16 groups total); they were not rerun here.
- The offline checker has been tested with fixtures, not the actual exports.

## Apply and validate

```bash
cd ~/LeadWise-Intel-Recovery
git apply --check ~/Downloads/LeadWise-Intel-Production-Identity.patch && \
git apply ~/Downloads/LeadWise-Intel-Production-Identity.patch && \
pnpm typecheck && \
npm --prefix integrations/leadwise-academy/functions run build && \
node --test tests/intel-production-identity.test.cjs tests/intel-production-mapping.test.cjs
```

Once the original catalog files are available on the same computer, run:
```bash
node scripts/intel-verify-coursera-mapping.cjs \
  /path/to/coursera_programs.json /path/to/leadwise_course_catalog.json
```
This prints non-personal review results, not credentials or student records.
Exit code 2 means one or more expected mappings requires review.
Neither actual export is present in this workspace. Do not substitute student
data, secrets or token files for those files.

## Remaining production approval requirements

1. Verify actual Vercel team ID, project ID, and production OIDC issuer/audience.
   The proposed federation provider must require the exact immutable owner_id,
   project_id, and environment == production. No preview, personal user token,
   broad pool principal or CI identity qualifies. Prefer binding one exact
   subject, with the provider attribute condition also restricting it.
2. Review the proposed dedicated invoker
   `intel-academy-invoker@leadwise-foundation-academy.iam.gserviceaccount.com`.
   It is a proposed name, not an existing verified resource. Scope its
   impersonation/token mint permissions to that account and its invoker role to
   the individual private probe service only. It must have no Firestore,
   Secret Manager, Coursera or broad project permission. Verify effective IAM.
   Prefer a separate least-privileged runtime identity for the probe; it needs
   no Firestore or Secret Manager access. Do not reuse a privileged default account.
3. With administrator approval only: configure federation and the narrowly
   scoped private probe, obtain the actual generated Cloud Run service URL and
   actual service account unique ID, and use an approved server-side
   `@vercel/oidc` token supplier for the caller. The supplier is injected, not
   yet connected to a Vercel route or dependency. The probe uses the team issuer
   and a verified configured allowed audience at the federation provider; the
   STS audience is the provider resource name. The Google ID-token audience must
   be the generated Cloud Run service URL, not a custom domain.
   The probe flag `INTEL_ACADEMY_IDENTITY_PROBE_ENABLED` must stay unset until
   approval. No deployment now, and do not deploy the whole Functions codebase.
4. After a successful controlled identity test, integrate authenticated real
   dispatch and progress paths; keep the invitation switch independently disabled
   until live program/contract mappings, permissions, stable identity correlation,
   seat accounting, backups, Firestore rules and rollback are reviewed. A probe
   success only proves service identity; it does not prove Coursera access,
   enrollment, or the production invitation workflow.
5. Historical inventory remains locked and requires explicit read-only approval.
   Browser/PDF revalidation remains a separate checkpoint.

References (reviewed official documentation):
- https://cloud.google.com/run/docs/authenticating/service-to-service
- https://vercel.com/docs/oidc/gcp
- https://vercel.com/docs/oidc/reference

No production writes, deployments, credential creation, IAM changes, live
inventory or real invitations occurred.
