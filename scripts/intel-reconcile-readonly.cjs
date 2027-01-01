'use strict';
// Aggregate-only historical inventory. No record changes, notification calls or migration.
// The executable is intentionally emulator-only until a live-read plan is approved.
const incomeBands = ['0-25k', '25-50k', '50-75k', '75k+'];
const employmentBands = ['unemployed','student','full-time','part-time','self-employed','underemployed','retired','other'];
const storedStatuses = ['pending','requested','active','enrolled','confirmed','in-progress','completed','withdrawn','cancelled','sent','failed'];
const normalized = v => typeof v === 'string' ? v.trim().toLowerCase() : '';
const email = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized(v)) ? normalized(v) : null;
const program = v => typeof v === 'string' && /^[a-z0-9-]{1,100}$/.test(v) ? v : null;
const normStatus = v => normalized(v).replace(/\s+/g, '-');
function countStatuses(rows) {
  const counters = Object.fromEntries([...storedStatuses, 'unknown'].map(k => [k, 0]));
  for (const row of rows) { const s = normStatus(row.data.status); counters[storedStatuses.includes(s) ? s : 'unknown']++; }
  return counters;
}
function baselineGaps(rows) {
  return rows.reduce((out, {data}) => {
    const zip = typeof data.zipCode === 'string' ? data.zipCode.trim() : '';
    const z = !/^\d{5}$/.test(zip), i = !incomeBands.includes(data.householdIncome ?? data.incomeBracket),
      e = !employmentBands.includes(normalized(data.employmentStatus).replace(/\s+/g, '-'));
    out.missingOrUnrecognizedZip += Number(z); out.missingOrUnrecognizedIncome += Number(i);
    out.missingOrUnrecognizedEmployment += Number(e); out.anyMissingOrUnrecognized += Number(z || i || e);
    return out;
  }, {missingOrUnrecognizedZip:0, missingOrUnrecognizedIncome:0, missingOrUnrecognizedEmployment:0, anyMissingOrUnrecognized:0});
}
function reconcile({profiles = [], accounts = [], enrollments = [], anonymous = [], outbox = []}) {
  const legacy = profiles.filter(r => /^(users\/[^/]+|artifacts\/leadwise-web\/users\/[^/]+)\/profile\/intake$/.test(r.path));
  const root = legacy.filter(r => r.path.startsWith('users/'));
  const artifact = legacy.filter(r => r.path.startsWith('artifacts/'));
  const accountMap = new Map(accounts.map(r => [r.path.split('/')[1], r.data]));
  const accountEmails = new Map();
  for (const [uid, data] of accountMap) {
    const e = email(data.email); if (!e) continue;
    if (!accountEmails.has(e)) accountEmails.set(e,new Set());
    accountEmails.get(e).add(uid);
  }
  const candidateEmails = new Set([...accountEmails.keys(), ...legacy.map(r => email(r.data.email)).filter(Boolean)]);
  const knownEnrollments = new Set(); let orphan = 0, inconsistentCourseId = 0;
  for (const r of enrollments) {
    const [,uid,,docId] = r.path.split('/');
    if (!accountMap.has(uid)) orphan++;
    if (!program(docId) || (r.data.courseId !== undefined && r.data.courseId !== docId)) { inconsistentCourseId++; continue; }
    // Only the account/path and a consistent course ID establish a distinct stored enrollment record.
    knownEnrollments.add(JSON.stringify([uid,docId]));
  }
  const legacyCandidatePairs = new Map(); let legacyMissingEmail = 0, legacyMissingCourseId = 0, ambiguousAccountMatch = 0, legacyOverlap = 0;
  for (const {data} of legacy) {
    const e = email(data.email), c = program(data.courseId);
    if (!e) legacyMissingEmail++; if (!c) legacyMissingCourseId++;
    if (!e || !c) continue;
    const pair = JSON.stringify([e,c]); legacyCandidatePairs.set(pair,(legacyCandidatePairs.get(pair) || 0)+1);
    const matches = accountEmails.get(e);
    if (matches?.size > 1) { ambiguousAccountMatch++; continue; }
    if (matches?.size === 1 && knownEnrollments.has(JSON.stringify([[...matches][0],c]))) legacyOverlap++;
  }
  let notificationOnly = 0, outboxMissingKey = 0;
  for (const {data} of outbox) {
    const uid = typeof data.uid === 'string' && data.uid ? data.uid : null, c = program(data.courseId);
    if (!uid || !c) { outboxMissingKey++; continue; }
    if (!knownEnrollments.has(JSON.stringify([uid,c]))) notificationOnly++;
  }
  return {
    scope: 'aggregate inventory only; candidate matches are not verified identities or migration decisions',
    sourceCounts: {artifactIntakes:artifact.length, rootIntakes:root.length, unifiedAccounts:accounts.length,
      unifiedEnrollmentDocuments:enrollments.length, anonymousIntakes:anonymous.length, outboxDocuments:outbox.length},
    identityReview: {distinctUnifiedAccountDocuments:accountMap.size, distinctNormalizedEmailCandidates:candidateEmails.size,
      accountsWithoutUsableEmail:accounts.filter(r => !email(r.data.email)).length, legacyMissingEmail,
      emailsSharedByMultipleAccountUids:[...accountEmails.values()].filter(s => s.size > 1).length, ambiguousAccountMatch},
    enrollmentReview: {distinctConsistentUnifiedAccountProgramPairs:knownEnrollments.size, orphanUnifiedEnrollmentDocuments:orphan,
      inconsistentUnifiedCourseId:inconsistentCourseId, distinctLegacyEmailProgramCandidates:legacyCandidatePairs.size,
      legacyRowsSharingEmailProgram:[...legacyCandidatePairs.values()].filter(n => n > 1).reduce((a,b) => a+b,0),
      legacyRowsPotentiallyOverlappingUnified:legacyOverlap, legacyMissingCourseId,
      anonymousRowsNotAutomaticallyLinked:anonymous.length, outboxWithoutMatchingUnifiedPair:notificationOnly, outboxMissingKey,
      independentlyVerifiedEnrollmentCount:null},
    baselineGaps: {artifactIntakes:baselineGaps(artifact),rootIntakes:baselineGaps(root),anonymousIntakes:baselineGaps(anonymous)},
    storedStatusCountsNotVerified: {artifactIntakes:countStatuses(artifact),rootIntakes:countStatuses(root),unifiedEnrollments:countStatuses(enrollments),anonymousIntakes:countStatuses(anonymous),outboxNotifications:countStatuses(outbox)},
    limitations: ['A normalized email is a candidate, not identity proof. Never merge based on this report.',
      'Historical intake documents and anonymous rows may represent separate legitimate attempts; no automatic deduplication.',
      'Anonymous rows are not linked by ZIP, income or employment. Notification status is never enrollment proof.',
      'Legacy status labels are raw inventory, not verified learning outcomes. Provider or staff evidence is required.',
      'Reads are not a transactionally consistent snapshot; no live data was accessed during preparation.']
  };
}
async function collect(db) {
  const rows = (snap, filter = () => true) => snap.docs.filter(d => filter(d.ref.path)).map(d => ({path:d.ref.path,data:d.data()}));
  const [profiles,accounts,enrollments,anonymous,outbox] = await Promise.all([
    db.collectionGroup('profile').get(), db.collection('learner_accounts').get(), db.collectionGroup('enrollments').get(),
    db.collection('learner_intakes').get(), db.collection('learner_enrollment_outbox').get()
  ]);
  return {profiles: rows(profiles,p => /^(users\/[^/]+|artifacts\/leadwise-web\/users\/[^/]+)\/profile\/intake$/.test(p)),
    accounts:rows(accounts),enrollments:rows(enrollments,p => /^learner_accounts\/[^/]+\/enrollments\/[^/]+$/.test(p)),anonymous:rows(anonymous),outbox:rows(outbox)};
}
async function main() {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.INTEL_RECONCILE_PROJECT !== 'demo-intel' || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_CONFIG) throw new Error('Use the isolated demo-intel emulator only; live access is disabled.');
  const {initializeApp,deleteApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
  const app = initializeApp({projectId:'demo-intel'});
  try { console.log(JSON.stringify(reconcile(await collect(getFirestore(app))),null,2)); }
  finally { await deleteApp(app); }
}
module.exports={reconcile,collect};
if(require.main===module) main().catch(()=>{console.error('Reconciliation stopped. Check emulator setup; no data written.');process.exitCode=1;});
