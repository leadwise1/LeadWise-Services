'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs'),path=require('node:path');
const cache=new Map();
function load(file){
  file=path.resolve(file);if(cache.has(file))return cache.get(file);
  const result={};cache.set(file,result);
  new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(result,n=>n.startsWith('@/')?load('src/'+n.slice(2)+'.ts'):n.startsWith('.')?load(path.join(path.dirname(file),n+'.ts')):require(n));
  return result;
}
const a=load('src/lib/intel/academy.ts'),repo=load('src/lib/intel/repository.ts');
const role={uid:'SYNTHETIC-VERIFIER',canVerify:true},now='2026-10-10T12:00:00.000Z';
const attempt={organizationId:'synthetic-org',providerLearnerId:'synthetic-person',providerProgramId:'synthetic-data-path-v1',providerAttemptId:'synthetic-attempt'};
const event=(over={})=>({eventId:'synthetic-e1',attempt,scope:'program',dimension:'enrollment',value:'confirmed',observedAt:'2026-10-01T12:00:00Z',...over});
const batch=events=>({schemaVersion:1,provider:'coursera',source:'academy-synthetic-export',events});
function fakeDb(){
  const store=new Map(), ref=key=>({key,id:key.split('/').at(-1),collection:n=>collection(key+'/'+n)}),collection=key=>({doc:id=>ref(key+'/'+id)});
  return {collection,store,runTransaction:async fn=>{
    const writes=[], snapshot=r=>({exists:store.has(r.key),data:()=>store.get(r.key),get:f=>store.get(r.key)?.[f]});
    const tx={get:async r=>{assert.equal(writes.length,0);return snapshot(r);},
      create:(r,v)=>{assert.ok(!store.has(r.key));writes.push([r.key,v]);},
      set:(r,v)=>writes.push([r.key,v]),update:(r,v)=>{assert.ok(store.has(r.key));writes.push([r.key,{...store.get(r.key),...v}]);}};
    const result=await fn(tx);writes.forEach(([k,v])=>store.set(k,structuredClone(v)));return result;
  }};
}
async function seed(db,source='synthetic-source',programKey='data-analytics',uid='synthetic-uid'){
  return (await db.runTransaction(async tx=>{const p=await repo.prepareEnrollment(db,tx,{source,uid,programKey,baseline:{zipCode:'00501',householdIncome:'0-25k',employmentStatus:'student'},requestedAt:now,now,requestKind:'new',notificationEventId:'a'.repeat(64)});p.write();return p;})).record;
}
const bind=(record,over={})=>({kind:'bind',enrollmentKey:record.enrollmentKey,expectedRevision:record.revision,attempt,evidenceRef:'synthetic proof',...over});
const record=(db,key)=>db.store.get('intel_enrollments/'+key), report=(db,id)=>db.store.get('intel_reporting_v2/'+id);
test('strict adapter refuses PII, real identifiers, unknown payloads and oversized batches',()=>{
  assert.ok(a.academyBatchSchema.safeParse(batch([event()])).success);
  for(const invalid of [batch([event({email:'private@synthetic.invalid'})]),batch([event({attempt:{...attempt,providerLearnerId:'123'}})]),batch(Array(101).fill(event())),batch([]),{...batch([event()]),source:'live'},batch([event({observedAt:'2026-10-01'})])]){
    assert.equal(a.academyBatchSchema.safeParse(invalid).success,false);
  }
});
test('binding is verifier-only, stable, one-to-one, and does not change reporting ID or baseline',async()=>{
 const db=fakeDb(),one=await seed(db),two=await seed(db,'separate','google-cybersecurity-cert');
 await assert.rejects(a.bindAcademyAttempt(db,{uid:'editor',canVerify:false},bind(one),now),/Verifier/);
 assert.equal((await a.bindAcademyAttempt(db,role,bind(one),now)).result,'linked');
 assert.equal((await a.bindAcademyAttempt(db,role,bind(one),now)).result,'already_linked');
 await assert.rejects(a.bindAcademyAttempt(db,role,bind(two),now),/mapping/);
 const repeat=await seed(db,'repeat-attempt');
 await assert.rejects(a.bindAcademyAttempt(db,role,bind(repeat),now),/conflict/);
 await assert.rejects(a.bindAcademyAttempt(db,role,bind(one,{expectedRevision:1,attempt:{...attempt,providerAttemptId:'synthetic-other'}}),now),/conflict/);
 assert.equal(record(db,one.enrollmentKey).reportingId,one.reportingId);assert.deepEqual(record(db,one.enrollmentKey).baseline,one.baseline);
});
test('import never matches by title or email, ignores module evidence and keeps invitation separate',async()=>{
 const db=fakeDb(),one=await seed(db);await a.bindAcademyAttempt(db,role,bind(one),now);
 const r=await a.importAcademyBatch(db,role,batch([event({attempt:{...attempt,providerAttemptId:'synthetic-other'}}),event({attempt:{...attempt,providerProgramId:'synthetic-wrong'}}),event({scope:'module'}),event({dimension:'completion',value:'completed'}),event({dimension:'invitation',value:'accepted'})]),now);
 assert.deepEqual(r.counts,{applied:1,replayed:0,unmatched:1,mismatch:1,ignored_scope:1,invalid:0,stale_or_conflict:1});
 assert.equal(record(db,one.enrollmentKey).statuses.enrollment,'requested');assert.equal(record(db,one.enrollmentKey).statuses.invitation,'accepted');
 assert.equal(report(db,one.reportingId).learningStatus,'not_confirmed');
});
test('confirmed program evidence applies idempotently; stale and conflicting events cannot overwrite; report excludes all private identifiers',async()=>{
 const db=fakeDb(),one=await seed(db);await a.bindAcademyAttempt(db,role,bind(one),now);
 const e=[event(),event({eventId:'synthetic-e2',dimension:'completion',value:'completed',observedAt:'2026-10-02T12:00:00Z'})];
 assert.equal((await a.importAcademyBatch(db,role,batch(e),now)).counts.applied,2);
 assert.equal((await a.importAcademyBatch(db,role,batch(e),now)).counts.replayed,2);
 assert.equal((await a.importAcademyBatch(db,role,batch([event({value:'withdrawn'})]),now)).counts.stale_or_conflict,1);
 assert.equal((await a.importAcademyBatch(db,role,batch([event({eventId:'synthetic-old',dimension:'completion',value:'in_progress'})]),now)).counts.stale_or_conflict,1);
 assert.equal(report(db,one.reportingId).learningStatus,'completed');
 const json=JSON.stringify(report(db,one.reportingId));for(const id of Object.values(attempt))assert.ok(!json.includes(id));
 assert.equal(report(db,one.reportingId).baselineEmploymentStatus,'student');
});
test('outbox receipt is exact, dated, idempotent, and cannot change enrollment or completion',async()=>{
 const db=fakeDb(),one=await seed(db),key='learner_enrollment_outbox/'+'a'.repeat(64);
 const entry={intelEnrollmentKey:one.enrollmentKey,uid:one.uid,courseId:one.programKey,status:'Pending'};
 db.store.set(key,entry);assert.equal((await a.reconcileNotificationReceipt(db,role,one.enrollmentKey,now)).result,'pending');
 db.store.set(key,{...entry,status:'Sent'});assert.equal((await a.reconcileNotificationReceipt(db,role,one.enrollmentKey,now)).result,'invalid_receipt');
 db.store.set(key,{...entry,status:'Sent',sentAt:'2026-10-01T12:00:00Z',uid:'wrong'});assert.equal((await a.reconcileNotificationReceipt(db,role,one.enrollmentKey,now)).result,'mismatch');
 db.store.set(key,{...entry,status:'Sent',sentAt:'2026-10-01T12:00:00Z'});
 assert.equal((await a.reconcileNotificationReceipt(db,role,one.enrollmentKey,now)).result,'applied');
 assert.equal((await a.reconcileNotificationReceipt(db,role,one.enrollmentKey,now)).result,'replayed');
 assert.equal(record(db,one.enrollmentKey).statuses.notification,'sent');assert.equal(record(db,one.enrollmentKey).statuses.enrollment,'requested');assert.equal(record(db,one.enrollmentKey).statuses.completion,'not_started');assert.equal(report(db,one.reportingId).learningStatus,'not_confirmed');
 assert.deepEqual(db.store.get(key),{...entry,status:'Sent',sentAt:'2026-10-01T12:00:00Z'});
});

test('server-to-server fixture signature rejects tampering, stale timestamp and non-synthetic secrets',()=>{
 const {signatureFor,verifyAcademySignature}=load('src/lib/intel/academy-signature.ts');
 const secret='synthetic-test-'+'a'.repeat(64),ts=String(Date.now()),raw=JSON.stringify(batch([event()]));
 const sig='v1='+signatureFor(raw,ts,secret);
 assert.equal(verifyAcademySignature(raw,ts,sig,secret),true);
 assert.equal(verifyAcademySignature(raw+' ',ts,sig,secret),false);
 assert.equal(verifyAcademySignature(raw,ts,sig,'another-secret'),false);
 assert.equal(verifyAcademySignature(raw,ts,sig,secret,Number(ts)+301000),false);
 assert.equal(verifyAcademySignature(raw,ts,'v1=nope',secret),false);
});
