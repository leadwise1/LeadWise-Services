'use strict';
// Run ONLY in a fresh disposable demo-intel Firestore emulator, not with real data.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {collect,reconcile} = require('../scripts/intel-reconcile-readonly.cjs');
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.INTEL_RECONCILE_PROJECT !== 'demo-intel' || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_CONFIG) throw new Error('Isolated demo-intel emulator required');
const {initializeApp,deleteApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const app = initializeApp({projectId:'demo-intel'});
const db = getFirestore(app);
const fixtures = {
 'artifacts/leadwise-web/users/synthetic-old/profile/intake': {email:'learner@synthetic.invalid',courseId:'data-analytics',status:'Active',zipCode:'00501',householdIncome:'0-25k',employmentStatus:'Student'},
 'users/synthetic-legacy/profile/intake': {email:'learner@synthetic.invalid',courseId:'data-analytics',status:'Pending'},
 'users/synthetic-second/profile/intake': {email:'second@synthetic.invalid',courseId:'google-cybersecurity-cert',status:'Enrolled'},
 'learner_accounts/synthetic-account': {email:'learner@synthetic.invalid'},
 'learner_accounts/synthetic-account/enrollments/data-analytics': {courseId:'data-analytics',status:'Pending'},
 'learner_accounts/synthetic-account/enrollments/google-cybersecurity-cert': {courseId:'google-cybersecurity-cert',status:'Enrolled'},
 'learner_accounts/synthetic-orphan/enrollments/data-analytics': {courseId:'data-analytics',status:'Pending'},
 'learner_intakes/synthetic-anonymous': {zipCode:'00501',incomeBracket:'0-25k',employmentStatus:'Student',courseId:'data-analytics',status:'Active'},
 'learner_enrollment_outbox/synthetic-notification': {uid:'synthetic-unmatched',courseId:'data-analytics',status:'Sent'},
 'learner_enrollment_outbox/synthetic-matched-notification': {uid:'synthetic-account',courseId:'data-analytics',status:'Sent'},
 'unrelated/synthetic/profile/intake':{email:'unrelated@synthetic.invalid',courseId:'data-analytics'},
 'unrelated/synthetic/enrollments/data-analytics':{courseId:'data-analytics'},
};
async function run(){
  // Refuse to seed anything other than an empty, isolated emulator.
  const roots = await db.listCollections();
  assert.equal(roots.length,0,'Fresh empty emulator required');
  const batch=db.batch();for(const [path,data] of Object.entries(fixtures)) batch.set(db.doc(path),data);await batch.commit();
  const snapshot = await collect(db);
  const expected = reconcile(snapshot);
  // Call actual CLI with fresh Admin SDK connection, not a mocked database adapter.
  const first = execFileSync(process.execPath,['scripts/intel-reconcile-readonly.cjs'],{encoding:'utf8',env:process.env,timeout:30000});
  const second = execFileSync(process.execPath,['scripts/intel-reconcile-readonly.cjs'],{encoding:'utf8',env:process.env,timeout:30000});
  const result=JSON.parse(first);assert.deepEqual(result,expected);assert.equal(first,second);
  assert.deepEqual(result.sourceCounts,{artifactIntakes:1,rootIntakes:2,unifiedAccounts:1,unifiedEnrollmentDocuments:3,anonymousIntakes:1,outboxDocuments:2});
  assert.equal(result.enrollmentReview.distinctConsistentUnifiedAccountProgramPairs,3);
  assert.equal(result.enrollmentReview.orphanUnifiedEnrollmentDocuments,1);
  assert.equal(result.enrollmentReview.legacyRowsPotentiallyOverlappingUnified,2);
  assert.equal(result.enrollmentReview.outboxWithoutMatchingUnifiedPair,1);
  assert.equal(result.enrollmentReview.independentlyVerifiedEnrollmentCount,null);
  assert.equal(result.baselineGaps.artifactIntakes.anyMissingOrUnrecognized,0);
  for(const secret of ['learner@synthetic.invalid','synthetic-account','00501','data-analytics','synthetic-old']) assert.ok(!first.includes(secret));
  for(const [path,data] of Object.entries(fixtures)) assert.deepEqual((await db.doc(path).get()).data(),data);
  const after=await collect(db);const normalize=s=>Object.fromEntries(Object.entries(s).map(([k,rows])=>[k,rows.sort((a,b)=>a.path.localeCompare(b.path))]));assert.deepEqual(normalize(after),normalize(snapshot));
  assert.deepEqual((await db.listCollections()).map(r=>r.id).sort(),['artifacts','learner_accounts','learner_enrollment_outbox','learner_intakes','unrelated','users']);
  console.log('PASS: Real Firestore emulator inventory; repeatable counts; legacy parentless paths; exact collection path filtering; preserved fixtures; privacy; outbox isolation.');
}
run().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>deleteApp(app));
