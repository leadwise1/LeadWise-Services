#!/usr/bin/env bash
set -euo pipefail
# Only invoked inside firebase emulators:exec --project demo-intel.
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
export INTEL_V2_EXPECTED_PROJECT_ID=demo-intel NEXT_PUBLIC_INTEL_V2_LOCAL_PROJECT=demo-intel
export INTEL_V2_SHADOW_WRITES=true INTEL_V2_REPORT_ENABLED=true INTEL_V2_ADMIN_WRITES=true INTEL_V2_ACADEMY_ENABLED=true INTEL_V2_ACADEMY_SYNC_ENABLED=true INTEL_V2_INVITATIONS_ENABLED=true
# Fresh ephemeral synthetic-only secret, never persisted or printed.
export INTEL_V2_ACADEMY_SYNC_SECRET=synthetic-test-$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")
export INTEL_V2_INVITATION_SECRET=synthetic-test-$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")
export INTEL_V2_ACADEMY_INVITATION_URL=http://127.0.0.1:3190/previewCourseraInvitation
if [[ "${INTEL_BRIDGE_TEST_MODE:-}" == "1" ]]; then
  export INTEL_ACADEMY_BRIDGE_PREVIEW=true
  export INTEL_ACADEMY_BRIDGE_KEY=synthetic-test-$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")
  export INTEL_ACADEMY_BRIDGE_LOCK_KEY=synthetic-test-$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")
  export INTEL_ACADEMY_BRIDGE_URL=http://127.0.0.1:3190/previewAcademyBridge
else
  unset INTEL_ACADEMY_BRIDGE_PREVIEW
fi
export UNIFIED_ONBOARDING_ENABLED=true NEXT_PUBLIC_UNIFIED_ONBOARDING=true LEARNER_NOTIFICATIONS_ENABLED=false
export COMMUNITY_ADMIN_EMAIL=owner@synthetic.invalid NEXT_TELEMETRY_DISABLED=1
unset GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN FIREBASE_ADMIN_SDK_CONFIG FIREBASE_CLIENT_EMAIL FIREBASE_PRIVATE_KEY RESEND_API_KEY COURSERA_CLIENT_ID COURSERA_CLIENT_SECRET
test -z "$(find . -maxdepth 1 -name '.env*' -print -quit)" || { echo 'Refusing to run with .env files present'; exit 1; }
curl --fail --silent http://127.0.0.1:4400/emulators >/dev/null
node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3100 > /tmp/intel-next-integration.log 2>&1 &
nextpid=$!
node tests/intel-academy-invitation-server.cjs > /tmp/intel-academy-integration.log 2>&1 &
academypid=$!
trap 'kill "$nextpid" "$academypid" 2>/dev/null || true' EXIT
for i in $(seq 1 30); do curl -fs http://127.0.0.1:3190/stats >/dev/null && break; sleep 1; done
for i in $(seq 1 60); do
  if curl -s --max-time 10 http://127.0.0.1:3100/api/admin/intel >/dev/null; then break; fi
  sleep 1
done
if [[ "${INTEL_BRIDGE_TEST_MODE:-}" == "1" ]]; then
  node tests/intel-bridge-http.integration.cjs
  exit
fi
node tests/intel-emulator.integration.cjs

if [[ -n "${INTEL_BROWSER_OUTPUT_DIR:-}" ]]; then python tests/intel-browser-local.py; fi

node tests/intel-invitations.integration.cjs
if [[ -n "${INTEL_BROWSER_OUTPUT_DIR:-}" ]]; then python tests/intel-invitations-browser.py; fi
