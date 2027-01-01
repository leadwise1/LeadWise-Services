const assert=require('node:assert/strict');
const {initializeApp,getApp,deleteApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {getAuth} = require('firebase-admin/auth');
const {randomUUID}=require('node:crypto');
const {invitationSignature}=require('../integrations/leadwise-academy/functions/lib/invitation.js');
assert.equal(process.env.INTEL_V2_EXPECTED_PROJECT_ID,'demo-intel');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
assert.equal(process.env.LEARNER_NOTIFICATIONS_ENABLED,'false');
for(const key of ['GOOGLE_APPLICATION_CREDENTIALS','FIREBASE_ADMIN_SDK_CONFIG','FIREBASE_PRIVATE_KEY','RESEND_API_KEY','COURSERA_CLIENT_SECRET'])assert.ok(!process.env[key]);
initializeApp({projectId:'demo-intel'});
const db=getFirestore(),auth=getAuth();
const host='http://127.0.0.1:3100', academy='http://127.0.0.1:3190', endpoint='/api/admin/intel/invitations';
const stats=async()=>(await fetch(academy+'/stats')).json();
const pass=s=>console.log('PASS invitation: '+s);
async function google(email){
 const res=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-only',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestUri:'http://localhost',postBody:new URLSearchParams({providerId:'google.com',id_token:JSON.stringify({sub:'synthetic-'+email,email,email_verified:true,name:'Synthetic Learner'})}).toString(),returnSecureToken:true})});
 const b=await res.json();assert.equal(res.status,200);return {uid:b.localId,token:b.idToken,email};
}
async function call(path,user,body,expected=200){
 const res=await fetch(host+path,{headers:{...(user?{Authorization:'Bearer '+user.token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 const data=await res.json();assert.equal(res.status,expected,path+' '+JSON.stringify(data));return data;
}
async function enroll(user,program='google-cybersecurity-cert'){
 await call('/api/learner',user,{joinCommunity:true});
 await call('/api/learner',user,{firstName:'Synthetic',lastName:'Learner',email:user.email,zipCode:'00501',householdIncome:'0-25k',employmentStatus:'Unemployed',courseId:program,courseTitle:'Synthetic',consent:true});
 const r=await call('/api/admin/intel',owner,{kind:'lookup',email:user.email});
 return r.rows.find(x=>x.programKey===program);
}
let owner;
const action=(r)=>({kind:'approve',enrollmentKey:r.enrollmentKey,expectedRevision:r.revision,confirmed:true});
const record=r=>db.collection('intel_enrollments').doc(r.enrollmentKey);
async function checkSeparate(r,expected){
 const a=await record(r).get();assert.equal(a.get('statuses.invitation'),expected);assert.equal(a.get('statuses.enrollment'),'requested');assert.equal(a.get('statuses.completion'),'not_started');assert.equal(a.get('statuses.notification'),'pending');
 const report=await db.collection('intel_reporting_v2').doc(a.get('reportingId')).get();assert.equal(report.get('learningStatus'),'not_confirmed');
}
(async()=>{
 owner=await google('owner@synthetic.invalid');
 let editor=await google('invite-editor@synthetic.invalid');await auth.setCustomUserClaims(editor.uid,{intelAdmin:true});editor=await google(editor.email);
 const learner=await google('invite-happy@synthetic.invalid');
 const start=await stats();const r=await enroll(learner);
 assert.deepEqual(await stats(),start);
 await call(endpoint+'?enrollmentKey='+r.enrollmentKey,null,null,401);
 await call(endpoint+'?enrollmentKey='+r.enrollmentKey,learner,null,403);
 await call(endpoint,learner,action(r),403);await call(endpoint,editor,action(r),403);
 await call(endpoint,owner,{...action(r),email:'attacker@example.com'},400);
 assert.deepEqual(await stats(),start);
 pass('learner enrollment does not send; admin approval and verifier required; client identity injection denied');
 await Promise.all([call(endpoint,owner,action(r)),call(endpoint,owner,action(r)),call(endpoint,owner,action(r))]);
 const state=await call(endpoint+'?enrollmentKey='+r.enrollmentKey,owner);
 assert.equal(state.status,'invitation_created');assert.equal(state.httpStatus,201);
 assert.equal((await stats()).invitations,start.invitations+1);
 await call(endpoint,owner,action(r));assert.equal((await stats()).invitations,start.invitations+1);
 await checkSeparate(r,'created');
 const ledger=await record(r).collection('invitation').doc('record').get();const dispatch=ledger.get('dispatchId');
 const stored=await db.collection('intel_academy_invitation_dispatches').doc(dispatch).get();assert.equal(stored.get('receipt.status'),'invitation_created');
 assert.ok(!JSON.stringify(ledger.data()).includes(learner.email));
 assert.equal(ledger.get('providerInvitationId'),'synthetic-security-path-v1~'+ledger.get('externalId'));
 assert.equal(stored.get('receipt.providerInvitationId'),ledger.get('providerInvitationId'));
 const raw=JSON.stringify({enrollmentKey:r.enrollmentKey,dispatchId:dispatch,organizationId:'synthetic-org',programId:'synthetic-security-path-v1',externalId:ledger.get('externalId'),email:learner.email,fullName:'Synthetic Learner',approved:true});
 const sign=async(raw,timestamp=String(Date.now()),signature=invitationSignature(raw,timestamp,process.env.INTEL_V2_INVITATION_SECRET))=>fetch(academy+'/previewCourseraInvitation',{method:'POST',headers:{'x-intel-timestamp':timestamp,'x-intel-signature':signature},body:raw});
 assert.equal((await sign(raw)).status,200);assert.equal((await stats()).invitations,start.invitations+1);
 assert.equal((await sign(raw.replace('Synthetic Learner','Synthetic Other'))).status,409);
 assert.equal((await sign(raw,String(Date.now()-600000))).status,401);
 assert.equal((await sign(raw,String(Date.now()),'v1='+'0'.repeat(64))).status,401);
 pass('concurrent clicks, persisted Academy receipt, signed replay, tampering and timestamp checks; 201 means created only');
 const second=await enroll(learner,'data-analytics');assert.notEqual(second.enrollmentKey,r.enrollmentKey);
 await call(endpoint,owner,action(second));await checkSeparate(second,'created');
 const secondLedger=await record(second).collection('invitation').doc('record').get();
 assert.equal(secondLedger.get('externalId'),ledger.get('externalId'));
 assert.notEqual(secondLedger.get('providerInvitationId'),ledger.get('providerInvitationId'));assert.equal((await stats()).invitations,start.invitations+2);
 const legacy=await record(r).get();const otherKey=randomUUID();
 await db.collection('intel_enrollments').doc(otherKey).set({...legacy.data(),enrollmentKey:otherKey,revision:0,statuses:{...legacy.get('statuses'),request:'unknown',invitation:'unknown',enrollment:'unknown',completion:'unknown'}});
 await call(endpoint,owner,{kind:'approve',enrollmentKey:otherKey,expectedRevision:0,confirmed:true},409);
 assert.equal((await stats()).invitations,start.invitations+2);
 // Simulate a distinct reconciled request resolving to an already dispatched provider program.
 const mapping=db.collection('intel_enrollment_sources').doc(legacy.get('attemptSourceKey'));
 const other=db.collection('intel_enrollments').doc(otherKey);
 await other.update({statuses:{...legacy.get('statuses'),request:'requested',invitation:'not_requested',enrollment:'requested',completion:'not_started'}});
 await mapping.update({enrollmentKey:otherKey});
 try{await call(endpoint,owner,{kind:'approve',enrollmentKey:otherKey,expectedRevision:0,confirmed:true},409);}
 finally{await mapping.update({enrollmentKey:r.enrollmentKey});await other.delete();}
 assert.equal((await stats()).invitations,start.invitations+2);
 pass('separate programs preserved, historical records excluded, same provider program lock rejects another attempt');
 // Reproduce the gap after Academy persisted 201 but Intel failed to persist its result.
 const prior=await record(second).collection('invitation').doc('record').get();
 const oldTime=new Date(Date.now()-180000).toISOString();
 await prior.ref.update({status:'sending',approvedAt:oldTime});
 await record(second).update({'statuses.invitation':'pending','statusObservedAt.invitation':oldTime});
 const recovering=await record(second).get(), savedStats=await stats();
 const recovered=await call(endpoint,owner,{kind:'receipt',enrollmentKey:second.enrollmentKey,expectedRevision:recovering.get('revision')});
 assert.equal(recovered.status,'invitation_created');await checkSeparate(second,'created');assert.deepEqual(await stats(),savedStats);
 pass('lost Intel response recovers matching durable Academy receipt without provider call');
 for(const [prefix,expected,dimension] of [['conflict','review_required','unknown'],['timeout','review_required','unknown'],['authfail','not_sent','failed']]){
   const u=await google(prefix+'-invites@synthetic.invalid'), x=await enroll(u), before=await stats();
   const got=await call(endpoint,owner,action(x));assert.equal(got.status,expected);await checkSeparate(x,dimension);
   const after=await stats();assert.equal(after.invitations,before.invitations+(prefix==='authfail'?0:1));
   await call(endpoint,owner,action(x));assert.deepEqual(await stats(),after);
   const current=await record(x).get();
   const manual={kind:'manual',enrollmentKey:x.enrollmentKey,expectedRevision:current.get('revision'),providerChecked:true,evidenceRef:'SYNTHETIC_PRIVATE_MANUAL_EVIDENCE'};
   await call(endpoint,owner,{...manual,providerChecked:false},400);
   const m=await call(endpoint,owner,manual);assert.equal(m.status,expected);assert.equal(m.manualAccess.authorUid,owner.uid);
   await call(endpoint,owner,manual);assert.deepEqual(await stats(),after);await checkSeparate(x,dimension);
 }
 pass('409, ambiguous timeout, failed authentication and manual fallback are durable; no automatic resend or fabricated enrollment');
 const u=await google('slow-invites@synthetic.invalid'), x=await enroll(u);
 const pending=call(endpoint,owner,action(x));
 for(let n=0;n<100;n++){if((await record(x).collection('invitation').doc('record').get()).exists)break;await new Promise(r=>setTimeout(r,20));}
 const current=await record(x).get();
 await call(endpoint,owner,{kind:'manual',enrollmentKey:x.enrollmentKey,expectedRevision:current.get('revision'),providerChecked:true,evidenceRef:'SYNTHETIC_EVIDENCE'},409);
 await pending;await checkSeparate(x,'created');
 const report=await call('/api/admin/intel',owner);
 assert.ok(!JSON.stringify(report).includes(ledger.get('externalId')));
 const keys=['baselineEmploymentStatus','employmentOutcome','enrollmentId','incomeBracket','learningStatus','program','zipCode'];
 for(const row of report.rows)assert.deepEqual(Object.keys(row).sort(),keys);
 assert.ok(!JSON.stringify(report).includes('SYNTHETIC_PRIVATE_MANUAL_EVIDENCE'));
 const outbox=await db.collection('learner_enrollment_outbox').get();
 assert.ok(outbox.docs.filter(d=>d.get('uid')===learner.uid).every(d=>d.get('status')==='Pending'));
 for(const p of [record(r).path+'/invitation/record','intel_academy_invitation_dispatches/'+dispatch]){
   for(const token of [learner.token,owner.token]){
     const result=await fetch('http://127.0.0.1:8080/v1/projects/demo-intel/databases/(default)/documents/'+p,{headers:{Authorization:'Bearer '+token}});assert.equal(result.status,403);
   }
 }
 pass('active-dispatch fence, private Firestore rules, seven-field reports and unchanged notification outbox');
 console.log('INVITATION INTEGRATION PASSED (6 groups)');await deleteApp(getApp());
})().catch(e=>{console.error(e);process.exit(1);});
