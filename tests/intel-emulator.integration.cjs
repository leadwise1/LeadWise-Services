// Real local Firestore + Auth emulator and Next HTTP APIs. Never run against a real project.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const {initializeApp,getApp,deleteApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {getAuth} = require('firebase-admin/auth');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript'), vm = require('node:vm');
const project = 'demo-intel';
assert.equal(process.env.INTEL_V2_EXPECTED_PROJECT_ID,project);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
assert.equal(process.env.LEARNER_NOTIFICATIONS_ENABLED,'false');
for(const key of ['GOOGLE_APPLICATION_CREDENTIALS','FIREBASE_ADMIN_SDK_CONFIG','FIREBASE_PRIVATE_KEY','RESEND_API_KEY','COURSERA_CLIENT_SECRET'])
  assert.ok(!process.env[key], 'Real credential not permitted: '+key);
initializeApp({projectId:project});
const db=getFirestore(), auth=getAuth();
const base='http://127.0.0.1:3100', authBase='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const checks=[];
function pass(label){checks.push(label);console.log('PASS '+label);}
const cache=new Map();
function load(file){
  file=path.resolve(file); if(cache.has(file))return cache.get(file);
  const result={};cache.set(file,result);
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require',code)(result,n=>{if(n.startsWith('@/'))return load('src/'+n.slice(2)+'.ts');if(n.startsWith('.'))return load(path.join(path.dirname(file),n+'.ts'));return require(n);});
  return result;
}
async function google(name,email,verified=true){
  const res=await fetch(authBase+'/accounts:signInWithIdp?key=demo-only',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    requestUri:'http://localhost',postBody:new URLSearchParams({providerId:'google.com',id_token:JSON.stringify({sub:'synthetic-'+email,email,email_verified:verified,name})}).toString(),returnSecureToken:true,returnIdpCredential:true
  })});
  const body=await res.json(); assert.equal(res.status,200,JSON.stringify(body.error||{}));
  assert.ok(body.idToken); const decoded=JSON.parse(Buffer.from(body.idToken.split('.')[1],'base64url'));assert.equal(decoded.firebase.sign_in_provider,'google.com');
  return {uid:body.localId,token:body.idToken,email};
}
async function req(route,token,body,expected=200){
  const res=await fetch(base+route,{headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const text=await res.text();let value;try{value=JSON.parse(text)}catch{throw new Error('Non-JSON HTTP '+res.status+' from '+route)}
  assert.equal(res.status,expected,route+' returned '+res.status+': '+JSON.stringify(value));
  if(route.startsWith('/api/admin/intel'))assert.equal(res.headers.get('cache-control'),'private, no-store');
  return value;
}
const endpoint='/api/admin/intel';
const keys=['baselineEmploymentStatus','employmentOutcome','enrollmentId','incomeBracket','learningStatus','program','zipCode'];
const assertPrivateSafe=row=>{assert.deepEqual(Object.keys(row).sort(),keys);assert.deepEqual(Object.keys(row.employmentOutcome).sort(),['type','verificationStatus']);};
async function direct(token,doc,method='GET'){
  return fetch('http://127.0.0.1:8080/v1/projects/'+project+'/databases/(default)/documents/'+doc,{
    method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(method==='PATCH'?{'Content-Type':'application/json'}:{})},...(method==='PATCH'?{body:JSON.stringify({fields:{synthetic:{booleanValue:true}}})}:{})
  });
}
(async()=>{
 const owner=await google('Synthetic Owner','owner@synthetic.invalid');
 let staff=await google('Synthetic Editor','editor@synthetic.invalid');
 await auth.setCustomUserClaims(staff.uid,{intelAdmin:true});
 staff=await google('Synthetic Editor','editor@synthetic.invalid');
 const learner=await google('Synthetic Learner','learner@synthetic.invalid');
 const intruder=await google('Elsewhere','other@synthetic.invalid');
 await req(endpoint,null,undefined,401);
 await req(endpoint,'invalid-emulator-token',undefined,401);
 await req(endpoint,learner.token,undefined,403);
 await req(endpoint+'?view=private',intruder.token,undefined,403);
 await req(endpoint,learner.token,{kind:'lookup',email:learner.email},403);
 const before=await req(endpoint,owner.token);assert.equal(before.rows.length,0);
 pass('real Auth emulator: owner role, invalid, anonymous and learner access denied');
 await req('/api/learner',learner.token,{joinCommunity:true});
 const payload={firstName:'Synthetic',lastName:'Learner',email:learner.email,zipCode:'00501',householdIncome:'0-25k',employmentStatus:'Unemployed',courseId:'google-cybersecurity-cert',courseTitle:'Synthetic title',consent:true};
 await req('/api/learner',learner.token,payload);
 const firstList=await req(endpoint+'?view=private',owner.token);assert.equal(firstList.rows.length,1);
 const first=firstList.rows[0];
 const firstId=(await req(endpoint,owner.token)).rows[0].enrollmentId;
 await Promise.all([req('/api/learner',learner.token,payload),req('/api/learner',learner.token,payload)]);
 assert.equal((await req(endpoint,owner.token)).rows[0].enrollmentId,firstId);
 await req('/api/learner',learner.token,{...payload,courseId:'data-analytics',householdIncome:'25-50k'});
 const list=await req(endpoint+'?view=private',owner.token);assert.equal(list.rows.length,2);
 const ids=(await req(endpoint,owner.token)).rows.map(r=>r.enrollmentId);assert.equal(new Set(ids).size,2);
 assert.ok(ids.includes(firstId));assert.ok(ids.every(i=>/^enr_[0-9a-f-]{36}$/.test(i)&&!i.includes(learner.uid)&&!i.includes(learner.email)));
 assert.equal((await db.collection('learner_accounts').doc(learner.uid).collection('enrollments').get()).size,2);
 assert.equal((await db.collection('learner_intakes').get()).size,1); // original first-intake row retained
 const outbox=await db.collection('learner_enrollment_outbox').get();assert.equal(outbox.size,2);assert.ok(outbox.docs.every(d=>d.get('status')==='Pending'));
 pass('real transaction: stable ID on concurrent retries, separate program IDs and baseline, original intake and pending outbox preserved');
 const syntheticMonth='2025-11';const repo=load('src/lib/intel/repository.ts');
 await db.runTransaction(async tx=>{const draft=await repo.prepareEnrollment(db,tx,{
   source:'synthetic:provider:known-distinct-attempt',uid:learner.uid,programKey:'data-analytics',baseline:{zipCode:'00501',householdIncome:'0-25k',employmentStatus:'Student'},requestedAt:syntheticMonth+'-01T10:00:00Z',now:new Date().toISOString(),requestKind:'legacy_claim'
 });draft.write();});
 const currentMonth=first.requestedAt.slice(0,7);
 assert.equal((await req(endpoint+'?month='+currentMonth,owner.token)).rows.length,2);
 assert.equal((await req(endpoint+'?month='+syntheticMonth+'&income=0-25k',owner.token)).rows.length,1);
 assert.equal((await req(endpoint+'?view=private&month='+currentMonth+'&income=25-50k',owner.token)).rows.length,1);
 assert.equal((await req(endpoint+'?income=0-25k',owner.token)).rows.length,2);
 await req(endpoint+'?month=2026-99',owner.token,undefined,400);
 const lookup=await req(endpoint,owner.token,{kind:'lookup',email:learner.email,filters:{month:currentMonth}});
 assert.equal(lookup.identity.email,learner.email);assert.equal(lookup.identity.displayName,'Synthetic Learner');assert.equal(lookup.rows.length,2);
 const detail=await req(endpoint,owner.token,{kind:'lookup',enrollmentKey:first.enrollmentKey});assert.equal(detail.identity.email,learner.email);
 await req(endpoint,owner.token,{kind:'lookup',enrollmentKey:firstId},400);
 const unknown=await req(endpoint,owner.token,{kind:'lookup',email:'missing@synthetic.invalid'});assert.equal(unknown.identity,null);assert.equal(unknown.rows.length,0);
 // Corrupt the legacy email in this isolated fixture; verify lookup never uses mismatched intake names.
 const legacyRef=db.collection('users').doc(learner.email.replace(/[^a-z0-9]/g,'_')).collection('profile').doc('intake');
 const old=await legacyRef.get();await legacyRef.update({email:'collision@synthetic.invalid',firstName:'WRONG_PRIVATE_NAME'});
 const collision=await req(endpoint,owner.token,{kind:'lookup',enrollmentKey:first.enrollmentKey});assert.ok(!JSON.stringify(collision).includes('WRONG_PRIVATE_NAME'));
 await legacyRef.set(old.data());
 pass('server-side month and income filters, exact-email and selected enrollment identity lookup, spoof/collision rejection');
 const note={kind:'note',enrollmentKey:first.enrollmentKey,clientActionId:randomUUID(),expectedRevision:0,occurredOn:'2025-11-15',noteText:'PRIVATE_TEST_OUTCOME narrative',outcomeType:'hired'};
 await req(endpoint,learner.token,note,403);
 await req(endpoint,staff.token,{...note,authorUid:'spoof'},400);
 const created=await req(endpoint,staff.token,note);assert.equal(created.revision,1);
 const repeated=await req(endpoint,staff.token,note);assert.equal(repeated.replayed,true);
 const history=await req(endpoint+'?view=history&enrollmentKey='+first.enrollmentKey,owner.token);assert.equal(history.notes.length,1);assert.equal(history.notes[0].authorUid,staff.uid);assert.equal(history.notes[0].verificationStatus,'self_reported');
 const verify={kind:'verify',enrollmentKey:first.enrollmentKey,clientActionId:randomUUID(),expectedRevision:1,noteId:history.notes[0].noteId,decision:'verified',evidenceType:'employer_confirmation',evidenceRef:'PRIVATE_TEST_EVIDENCE',reason:'PRIVATE_TEST_REASON'};
 await req(endpoint,staff.token,verify,403);
 await req(endpoint,owner.token,verify);
 const confirmed=await req(endpoint+'?view=history&enrollmentKey='+first.enrollmentKey,owner.token);assert.equal(confirmed.notes.length,2);assert.equal(confirmed.record.outcome.verificationStatus,'verified');assert.equal(confirmed.record.revision,2);
 assert.equal(confirmed.notes.find(n=>n.kind==='verification').authorUid,owner.uid);
 await req(endpoint,owner.token,{...note,clientActionId:randomUUID()},409);
 const statusAction=(dimension,value,revision,programScope=false)=>({kind:'status',enrollmentKey:first.enrollmentKey,clientActionId:randomUUID(),expectedRevision:revision,evidence:{dimension,value,observedAt:'2025-11-20T12:00:00Z',evidenceRef:'PRIVATE_TEST_PROGRAM',programScope}});
 await req(endpoint,owner.token,statusAction('completion','completed',2,true),400);
 await req(endpoint,owner.token,statusAction('invitation','accepted',2));
 assert.equal((await req(endpoint,owner.token)).rows.find(r=>r.enrollmentId===firstId).learningStatus,'not_confirmed');
 await req(endpoint,owner.token,statusAction('enrollment','confirmed',3));
 await req(endpoint,owner.token,statusAction('completion','completed',4,false),400);
 await req(endpoint,owner.token,statusAction('completion','completed',4,true));
 const report=await req(endpoint,owner.token);assert.equal(report.rows.length,3);
 report.rows.forEach(assertPrivateSafe);
 const completed=report.rows.find(r=>r.enrollmentId===firstId);assert.equal(completed.learningStatus,'completed');assert.equal(completed.baselineEmploymentStatus,'unemployed');assert.deepEqual(completed.employmentOutcome,{type:'hired',verificationStatus:'verified'});
 const serialized=JSON.stringify(report);for(const secret of ['PRIVATE_TEST','synthetic.invalid',learner.uid,staff.uid,owner.uid,first.enrollmentKey,'_requestMonth','requestedAt','Synthetic Learner'])assert.ok(!serialized.includes(secret),'Report leaked '+secret);
 pass('private append-only notes, server authors, verification roles, stale writes and separate learning statuses; exactly seven safe report fields');
 for(const token of [undefined,learner.token,owner.token]){
   for(const doc of ['intel_enrollments/'+first.enrollmentKey,'intel_reporting_v2/'+firstId,'intel_enrollments/'+first.enrollmentKey+'/impact_notes/'+history.notes[0].noteId,'learner_intakes/fake']){
     assert.equal((await direct(token,doc)).status,403);assert.equal((await direct(token,doc,'PATCH')).status,403);
   }
 }
 const own='artifacts/leadwise-web/users/'+learner.uid+'/profile/intake';
 assert.ok([200,201].includes((await direct(learner.token,own,'PATCH')).status));
 assert.equal((await direct(learner.token,own)).status,200);assert.equal((await direct(intruder.token,own)).status,403);
 assert.equal((await direct(learner.token,own,'DELETE')).status,403);
 pass('actual candidate rules: client reads and writes denied to Intel/learner_intakes even admin; legacy owner rule remains intact');
 assert.ok((await db.collection('learner_enrollment_outbox').get()).docs.every(d=>d.get('status')==='Pending'));
 pass('no actual notification or provider invitation: synthetic outbox remains pending');

 // Academy integration: only verifier-authorized, exact synthetic attempts.
 const academy=endpoint+'/academy';
 const second=list.rows.find(r=>r.programKey==='data-analytics');
 assert.ok(second);
 const history2=async()=>req(endpoint+'?view=history&enrollmentKey='+second.enrollmentKey,owner.token);
 const attempt={organizationId:'synthetic-org',providerLearnerId:'synthetic-learner',providerProgramId:'synthetic-data-path-v1',providerAttemptId:'synthetic-attempt-1'};
 const bind={kind:'bind',enrollmentKey:second.enrollmentKey,expectedRevision:0,attempt,evidenceRef:'SYNTHETIC_SOURCE_LINK'};
 await req(academy,learner.token,bind,403);
 await req(academy,staff.token,bind,403);
 await req(academy,owner.token,{...bind,attempt:{...attempt,providerLearnerId:'real-id-forbidden'}},400);
 assert.equal((await req(academy,owner.token,bind)).result,'linked');
 assert.equal((await req(academy,owner.token,bind)).result,'already_linked');
 await req(academy,owner.token,{...bind,enrollmentKey:first.enrollmentKey,expectedRevision:5},409);
 await req(academy,owner.token,{...bind,expectedRevision:1,attempt:{...attempt,providerAttemptId:'synthetic-attempt-2'}},409);
 const state=await req(academy+'?enrollmentKey='+second.enrollmentKey,owner.token);assert.deepEqual(state,{linked:true,notificationLinked:true});
 const event=(eventId,dimension,value,observedAt,scope='program',a=attempt)=>({eventId:'synthetic-'+eventId,attempt:a,dimension,value,observedAt,scope});
 const imp=(events)=>req(academy,owner.token,{kind:'import',batch:{schemaVersion:1,provider:'coursera',source:'academy-synthetic-export',events}});
 const t='2025-12-01T10:00:00Z',t2='2025-12-02T10:00:00Z',t3='2025-12-03T10:00:00Z';
 const result=await imp([event('unmatched','enrollment','confirmed',t,'program',{...attempt,providerAttemptId:'synthetic-unlinked'}),
  event('wrong-learner','enrollment','confirmed',t,'program',{...attempt,providerLearnerId:'synthetic-other'}),
  event('module-complete','completion','completed',t,'module'),
  event('premature-completion','completion','completed',t),
  event('invite','invitation','accepted',t)]);
 assert.deepEqual(result.counts,{applied:1,replayed:0,unmatched:1,mismatch:1,ignored_scope:1,invalid:0,stale_or_conflict:1});
 let after2=await history2();assert.equal(after2.record.statuses.invitation,'accepted');assert.equal(after2.record.statuses.enrollment,'requested');assert.equal(after2.record.statuses.completion,'not_started');
 const batch=[event('confirm','enrollment','confirmed',t2),event('complete','completion','completed',t3)];
 assert.equal((await imp(batch)).counts.applied,2);
 assert.equal((await imp(batch)).counts.replayed,2);
 assert.equal((await imp([event('complete','completion','withdrawn',t3)])).counts.stale_or_conflict,1);
 assert.equal((await imp([event('older','completion','in_progress',t)])).counts.stale_or_conflict,1);
 after2=await history2();assert.equal(after2.record.statuses.completion,'completed');
 const canonical2=(await db.collection('intel_enrollments').doc(second.enrollmentKey).get()).data();
 const outboxRef=db.collection('learner_enrollment_outbox').doc(canonical2.notificationEventId);
 const receipt={kind:'outbox',enrollmentKey:second.enrollmentKey};
 assert.equal((await req(academy,owner.token,receipt)).result,'pending');
 await outboxRef.update({status:'Sent',sentAt:new Date().toISOString()}); // SYNTHETIC receipt, not actual delivery
 assert.equal((await req(academy,owner.token,receipt)).result,'applied');
 assert.equal((await req(academy,owner.token,receipt)).result,'replayed');
 const notificationOnly=list.rows.find(r=>r.programKey==='google-cybersecurity-cert');
 const firstCanonical=(await db.collection('intel_enrollments').doc(notificationOnly.enrollmentKey).get()).data();
 const firstReceiptRef=db.collection('learner_enrollment_outbox').doc(firstCanonical.notificationEventId);
 await firstReceiptRef.update({status:'Sent',sentAt:new Date().toISOString(),intelEnrollmentKey:second.enrollmentKey});
 assert.equal((await req(academy,owner.token,{kind:'outbox',enrollmentKey:notificationOnly.enrollmentKey})).result,'mismatch');
 await firstReceiptRef.update({status:'Pending',intelEnrollmentKey:notificationOnly.enrollmentKey});
 const afterNotification=await history2();assert.equal(afterNotification.record.statuses.notification,'sent');
 assert.equal(afterNotification.record.statuses.enrollment,'confirmed');assert.equal(afterNotification.record.statuses.completion,'completed');
 assert.equal(afterNotification.record.baseline.employmentStatus,second.baseline.employmentStatus);

 const syncreq=async(raw,headers,expected)=>{
   const response=await fetch(base+academy+'/sync',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:raw});
   assert.equal(response.status,expected);assert.equal(response.headers.get('cache-control'),'private, no-store');return response.json();
 };
 const raw=JSON.stringify({schemaVersion:1,provider:'coursera',source:'academy-synthetic-export',events:[event('adapter-invite','invitation','accepted','2025-12-04T10:00:00Z')]});
 const ts=String(Date.now()),secret=process.env.INTEL_V2_ACADEMY_SYNC_SECRET;
 assert.match(secret,/^synthetic-test-/);
 const hmac=require('node:crypto').createHmac('sha256',secret).update('POST\n'+academy+'/sync\n'+ts+'\n'+raw).digest('hex');
 const sig={'x-intel-timestamp':ts,'x-intel-signature':'v1='+hmac};
 await syncreq(raw,{},401);await syncreq(raw+' ',sig,401);
 assert.equal((await syncreq(raw,sig,200)).counts.applied,1);
 assert.equal((await syncreq(raw,sig,200)).counts.replayed,1);
 const adapterEvent=(await db.collection('intel_enrollments').doc(second.enrollmentKey).collection('status_events').get()).docs.find(d=>d.get('actorUid')==='synthetic-academy-adapter');
 assert.ok(adapterEvent);
 const endReport=await req(endpoint,owner.token);endReport.rows.forEach(assertPrivateSafe);
 const serializedEnd=JSON.stringify(endReport);
 for(const secret of ['synthetic-org','synthetic-learner','synthetic-data','synthetic-attempt-1','SYNTHETIC_SOURCE_LINK','PRIVATE_TEST','synthetic.invalid',second.enrollmentKey])assert.ok(!serializedEnd.includes(secret));
 assert.equal(endReport.rows.length,3);assert.deepEqual(new Set(endReport.rows.map(r=>r.enrollmentId)),new Set(report.rows.map(r=>r.enrollmentId)));
 const linkDoc=(await db.collection('intel_academy_links').get()).docs[0].id;
 for(const token of [undefined,learner.token,owner.token]){
   assert.equal((await direct(token,'intel_academy_links/'+linkDoc)).status,403);
   assert.equal((await direct(token,'intel_academy_links/'+linkDoc,'PATCH')).status,403);
 }
 pass('Academy: verifier role, immutable attempt mapping, duplicate conflicts, provider/program scope and independent statuses, receipt idempotency, signed adapter authentication, privacy and direct Firestore denial');
 console.log('TOTAL '+checks.length+' integration groups PASSED (real emulators + HTTP)');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>deleteApp(getApp()));
