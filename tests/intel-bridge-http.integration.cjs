const assert=require('node:assert/strict');
const {initializeApp,getApps,deleteApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {randomUUID}=require('node:crypto');
assert.equal(process.env.INTEL_ACADEMY_BRIDGE_PREVIEW,'true');
assert.equal(process.env.INTEL_V2_EXPECTED_PROJECT_ID,'demo-intel');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
assert.equal(process.env.LEARNER_NOTIFICATIONS_ENABLED,'false');
for(const key of ['GOOGLE_APPLICATION_CREDENTIALS','FIREBASE_ADMIN_SDK_CONFIG','FIREBASE_PRIVATE_KEY','RESEND_API_KEY','COURSERA_CLIENT_SECRET'])assert.ok(!process.env[key]);
initializeApp({projectId:'demo-intel'});
const db=getFirestore(),academyDb=getFirestore(initializeApp({projectId:'demo-academy'},'academy'));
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
 const learner=await google('bridge-learner@synthetic.invalid'),start=await stats(),r=await enroll(learner);
 assert.deepEqual(await stats(),start);
 await call(endpoint,learner,action(r),403);
 await Promise.all([call(endpoint,owner,action(r)),call(endpoint,owner,action(r))]);
 await checkSeparate(r,'created');
 const ref=record(r),ledger=await ref.collection('invitation').doc('record').get(),id=ledger.get('dispatchId');
 assert.equal(ledger.get('bridgeVersion'),1);
 assert.equal((await academyDb.collection('academy_bridge_dispatches').doc(id).get()).get('receipt.status'),'invitation_created');
 assert.equal((await db.collection('academy_bridge_dispatches').doc(id).get()).exists,false);
 assert.equal((await db.collection('intel_academy_invitation_dispatches').doc(id).get()).exists,false);
 assert.equal((await stats()).invitations,start.invitations+1);
 pass('one approved dispatch, private receipt stored in separate Academy project');
 const oldTime=new Date(Date.now()-180000).toISOString();
 await ledger.ref.update({status:'sending',approvedAt:oldTime});
 await ref.update({'statuses.invitation':'pending','statusObservedAt.invitation':oldTime});
 const revision=async()=>(await ref.get()).get('revision');
 const beforeRecovery=await stats();
 const recovered=await call(endpoint,owner,{kind:'receipt',enrollmentKey:r.enrollmentKey,expectedRevision:await revision()});
 assert.equal(recovered.status,'invitation_created');assert.deepEqual(await stats(),beforeRecovery);
 pass('cross-project signed receipt recovery has no repeat send');
 const a='/api/admin/intel/academy';
 const progress=async()=>({kind:'bridge-progress',enrollmentKey:r.enrollmentKey,expectedRevision:await revision()});
 await call(a,owner,await progress(),409);
 await call(a,learner,await progress(),403);
 const attempt={organizationId:'synthetic-org',providerLearnerId:ledger.get('externalId'),providerProgramId:ledger.get('providerProgramId'),providerAttemptId:'synthetic-attempt-'+id};
 await call(a,owner,{kind:'bind',enrollmentKey:r.enrollmentKey,expectedRevision:await revision(),attempt,evidenceRef:'SYNTHETIC_EXACT_PROVIDER_ATTEMPT'});
 await call(a,owner,await progress());
 const current=await ref.get();assert.equal(current.get('statuses.enrollment'),'confirmed');assert.equal(current.get('statuses.completion'),'completed');assert.equal(current.get('statuses.notification'),'pending');
 const report=await db.collection('intel_reporting_v2').doc(current.get('reportingId')).get();assert.equal(report.get('learningStatus'),'completed');assert.ok(!JSON.stringify(report.data()).includes(learner.email));
 const afterRevision=await revision();await call(a,owner,await progress());assert.equal(await revision(),afterRevision);
 assert.equal((await stats()).invitations,start.invitations+1);
 pass('bound progress applied and replayed idempotently; no extra send, notification or identity leak');
 console.log('ACADEMY BRIDGE HTTP INTEGRATION PASSED (3 groups)');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await Promise.all(getApps().map(a=>deleteApp(a)));});
