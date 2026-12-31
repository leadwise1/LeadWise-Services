const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');
const crypto = require('node:crypto');
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const result = {};
  cache.set(file,result);
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
    exports:result, process, Date, require(name) {
      if(name.startsWith('@/'))return load('src/'+name.slice(2)+'.ts');
      if(name.startsWith('.'))return load(path.join(path.dirname(file),name+'.ts'));
      return require(name);
    }
  },{filename:file});
  return result;
}
const domain=load('src/lib/intel/domain.ts');
const repo=load('src/lib/intel/repository.ts');
const flags=load('src/lib/intel/flags.ts');
const canonical=v=>JSON.parse(JSON.stringify(v));
function fakeDb() {
  const store=new Map(); let rollback=false;
  const reference=key=>({id:key.split('/').at(-1),key,collection:n=>collection(key+'/'+n)});
  const collection=key=>({doc:id=>reference(key+'/'+id)});
  const db={collection,store,failNext:()=>{rollback=true;},runTransaction:async fn=>{
    const writes=[]; const snapshot=ref=>({exists:store.has(ref.key),data:()=>store.get(ref.key),get:field=>store.get(ref.key)?.[field]});
    const tx={
      get:async ref=>{assert.equal(writes.length,0,'transaction read after write');return snapshot(ref);},
      create:(ref,value)=>{assert.equal(store.has(ref.key),false,'create cannot overwrite existing data');writes.push([ref.key,value]);},
      update:(ref,value)=>{assert.equal(store.has(ref.key),true);writes.push([ref.key,{...store.get(ref.key),...value}]);},
      set:(ref,value)=>writes.push([ref.key,value]),
    };
    const result=await fn(tx);
    if(rollback){rollback=false;throw new Error('rollback');}
    writes.forEach(([k,v])=>store.set(k,canonical(v)));
    return result;
  }};
  return db;
}
const example={
  source:'learner_accounts/uid-SYNTHETIC/enrollments/google-cybersecurity-cert',
  uid:'uid-SYNTHETIC',programKey:'google-cybersecurity-cert',
  baseline:{zipCode:'00501',householdIncome:'0-25k',employmentStatus:'Unemployed',firstName:'PRIVATE'},
  requestedAt:'2026-10-01T10:00:00Z',now:'2026-10-01T10:00:00Z',
  requestKind:'new',notificationEventId:'private-outbox',
};
async function create(db,overrides={}){
  return db.runTransaction(async tx=>{const prepared=await repo.prepareEnrollment(db,tx,{...example,...overrides});prepared.write();return prepared;});
}
function action(record,extra){return {enrollmentKey:record.enrollmentKey,expectedRevision:record.revision,clientActionId:crypto.randomUUID(),...extra};}
const actor={uid:'ADMIN-PRIVATE',canVerify:true};
test('flags fail closed unless both loopback emulators and an explicit matching demo project are present',()=>{
  const env={INTEL_V2_REPORT_ENABLED:'true',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',INTEL_V2_EXPECTED_PROJECT_ID:'demo-intel'};
  assert.equal(flags.intelMode('INTEL_V2_REPORT_ENABLED','demo-intel',env),true);
  for(const e of [{}, {...env,FIRESTORE_EMULATOR_HOST:'example.com:8080'}, {...env,FIREBASE_AUTH_EMULATOR_HOST:''}, {...env,INTEL_V2_EXPECTED_PROJECT_ID:'leadwise-services-rule'}])
    assert.equal(flags.intelMode('INTEL_V2_REPORT_ENABLED','demo-intel',e),false);
  assert.equal(flags.intelMode('INTEL_V2_REPORT_ENABLED','leadwise-services-rule',env),false);
});
test('atomic write, stable retry, independently random IDs per program/explicit attempt; original datasets untouched',async()=>{
  const db=fakeDb();db.store.set('learner_intakes/raw',{untrusted:true});
  const first=await create(db), retry=await create(db);
  assert.equal(first.record.reportingId,retry.record.reportingId);
  assert.equal(retry.created,false);
  const repeat=await create(db,{source:example.source+'/verified-provider-attempt-2'});
  const other=await create(db,{source:'learner_accounts/uid-SYNTHETIC/enrollments/data-analytics',programKey:'data-analytics'});
  assert.equal(new Set([first.record.reportingId,repeat.record.reportingId,other.record.reportingId]).size,3);
  assert.equal(domain.isReportingId(first.record.reportingId),true);
  assert.notEqual(first.record.enrollmentKey,first.record.reportingId.slice(4));
  assert.equal(first.record.reportingId.includes(example.uid),false);
  assert.deepEqual(db.store.get('learner_intakes/raw'),{untrusted:true});
  assert.equal([...db.store.keys()].filter(x=>x.startsWith('intel_reporting_ids/')).length,3);
  assert.equal([...db.store.keys()].filter(x=>x.startsWith('intel_reporting_v2/')).length,3);
});
test('failed transactions persist no partial source or ID reservation',async()=>{
  const db=fakeDb();db.failNext();
  await assert.rejects(create(db),/rollback/);assert.equal(db.store.size,0);
  assert.equal((await create(db)).created,true);
});
test('legacy claim cannot become enrolled or completed based on old status; malformed demographics sanitized',async()=>{
  const db=fakeDb();const result=await create(db,{requestKind:'legacy_claim',rawLegacyStatus:'Enrolled',requestedAt:'not a date',notificationEventId:undefined,baseline:{zipCode:'private@example.org',householdIncome:'PRIVATE',employmentStatus:'PRIVATE'}});
  const projected=db.store.get('intel_reporting_v2/'+result.record.reportingId);
  assert.equal(result.record.requestedAt,null);assert.equal(result.record.statuses.enrollment,'unknown');
  assert.equal(projected.learningStatus,'not_confirmed');
  assert.equal(projected.zipCode,'unknown');assert.equal(projected.incomeBracket,'unknown');assert.equal(projected.baselineEmploymentStatus,'unknown');
});
test('report projection only seven fields; rejects fake IDs and free-text program/status/employment; leading zero preserved',async()=>{
  const db=fakeDb();const {record}=await create(db);
  const report=db.store.get('intel_reporting_v2/'+record.reportingId);
  assert.equal(report._requestMonth,'2026-10');
  assert.deepEqual(Object.keys(domain.safeProjection(report,record.reportingId)).sort(),['baselineEmploymentStatus','employmentOutcome','enrollmentId','incomeBracket','learningStatus','program','zipCode']);
  assert.equal(report.zipCode,'00501');
  const polluted=domain.safeProjection({...report,email:'PRIVATE_EMAIL',uid:'PRIVATE_UID',author:'PRIVATE_AUTHOR',program:'PRIVATE_NAME',learningStatus:'PRIVATE_STATUS',employmentOutcome:{type:'PRIVATE_OUTCOME',verificationStatus:'PRIVATE_VERIFICATION',evidence:'PRIVATE_EVIDENCE'}},record.reportingId);
  assert.equal(JSON.stringify(polluted).includes('PRIVATE'),false);
  assert.deepEqual(Object.keys(canonical(polluted)).sort(),Object.keys(domain.safeProjection(report,record.reportingId)).sort());
  assert.equal(domain.safeProjection(report,'email@example.org'),null);
});
test('notification sent and invitation accepted never confirm an enrollment or completion; stale events cannot regress',async()=>{
  const {record}=await create(fakeDb());
  const receipt={dimension:'notification',value:'sent',observedAt:'2026-10-02T10:00:00Z',evidenceType:'outbox_receipt',evidenceRef:'private-receipt'};
  let updated=domain.changeStatus(record,receipt);
  updated=domain.changeStatus(updated,{...receipt,dimension:'invitation',value:'accepted',evidenceType:'provider_verified'});
  assert.equal(domain.learningStatus(updated.statuses),'not_confirmed');
  assert.throws(()=>domain.changeStatus(updated,{...receipt,dimension:'enrollment',value:'confirmed'}),/evidence/);
  assert.throws(()=>domain.changeStatus(updated,{...receipt,dimension:'completion',value:'completed',evidenceType:'provider_verified',programScope:true}),/confirmed/);
  updated=domain.changeStatus(updated,{...receipt,dimension:'enrollment',value:'confirmed',evidenceType:'provider_verified'});
  assert.equal(domain.learningStatus(updated.statuses),'enrolled_not_started');
  assert.throws(()=>domain.changeStatus(updated,{...receipt,dimension:'completion',value:'completed',evidenceType:'provider_verified',programScope:false}),/Program-level/);
  updated=domain.changeStatus(updated,{...receipt,dimension:'completion',value:'completed',evidenceType:'provider_verified',programScope:true});
  assert.equal(domain.learningStatus(updated.statuses),'completed');
  assert.throws(()=>domain.changeStatus(updated,{...receipt,dimension:'completion',value:'in_progress',evidenceType:'provider_verified',programScope:true}),/Stale/);
});
test('notes append privately, server author, baseline immutable, verification separately dated and authorized, replay idempotent',async()=>{
  const db=fakeDb();const {record}=await create(db);
  const a=action(record,{kind:'note',occurredOn:'2026-10-15',noteText:'PRIVATE_HIRED_NOTE',outcomeType:'hired',authorUid:'spoof'});
  const result=await repo.applyAdminAction(db,actor,a,'2026-10-16T00:00:00Z');
  assert.equal(result.revision,1);
  const p='intel_enrollments/'+record.enrollmentKey;
  let updated=db.store.get(p);
  const original=updated.currentOutcomeNoteId;
  const first=db.store.get(p+'/impact_notes/'+original);
  assert.equal(first.authorUid,'ADMIN-PRIVATE');
  assert.equal(first.verificationStatus,'self_reported');
  assert.equal(updated.baseline.employmentStatus,'unemployed');
  assert.equal((await repo.applyAdminAction(db,actor,a,'2026-11-01T00:00:00Z')).replayed,true);
  const v=action(updated,{kind:'verify',noteId:original,decision:'verified',evidenceType:'employer_confirmation',evidenceRef:'PRIVATE_EVIDENCE',reason:'PRIVATE_REASON'});
  await assert.rejects(repo.applyAdminAction(db,{uid:'staff',canVerify:false},v,'2026-10-17T00:00:00Z'),/Verifier/);
  await repo.applyAdminAction(db,actor,v,'2026-10-17T00:00:00Z');
  updated=db.store.get(p);assert.equal(updated.outcome.verificationStatus,'verified');
  assert.deepEqual(db.store.get(p+'/impact_notes/'+original),first);
  assert.equal(JSON.stringify(db.store.get('intel_reporting_v2/'+record.reportingId)).includes('PRIVATE'),false);
  assert.equal(db.store.get('intel_reporting_v2/'+record.reportingId).baselineEmploymentStatus,'unemployed');
  assert.equal(db.store.get('intel_reporting_v2/'+record.reportingId).employmentOutcome.type,'hired');
  const earlier=action(updated,{kind:'note',occurredOn:'2026-10-03',noteText:'Earlier outcome',outcomeType:'still_seeking'});
  await repo.applyAdminAction(db,actor,earlier,'2026-10-18T00:00:00Z');
  updated=db.store.get(p);
  const oldNote=[...db.store.entries()].find(([k,v])=>k.includes('/impact_notes/')&&v.outcomeType==='still_seeking')[1];
  await repo.applyAdminAction(db,actor,action(updated,{kind:'verify',noteId:oldNote.noteId,decision:'verified',evidenceType:'staff_review',evidenceRef:'reference',reason:'Historical verification'}),'2026-10-18T00:00:00Z');
  assert.equal(db.store.get(p).outcome.type,'hired');
  assert.equal(db.store.get(p).reportingId,record.reportingId);
  assert.equal([...db.store.keys()].filter(k=>k.includes('/impact_notes/')).length,4);
});
test('stale revision or invalid note rejected without writes; explicit dispute removes verified claim from report',async()=>{
  const db=fakeDb();const {record}=await create(db);
  const p='intel_enrollments/'+record.enrollmentKey;
  await assert.rejects(repo.applyAdminAction(db,actor,action(record,{kind:'note',occurredOn:'2026-11-35',noteText:'A'}),'2026-11-01T00:00:00Z'),/date/);
  assert.equal(db.store.get(p).revision,0);
  await repo.applyAdminAction(db,actor,action(record,{kind:'note',occurredOn:'2026-10-15',noteText:'A',outcomeType:'hired'}),'2026-11-01T00:00:00Z');
  await assert.rejects(repo.applyAdminAction(db,actor,action(record,{kind:'note',occurredOn:'2026-10-15',noteText:'Stale'}),'2026-11-01T00:00:00Z'),/changed/);
  let row=db.store.get(p);
  await repo.applyAdminAction(db,actor,action(row,{kind:'verify',noteId:row.currentOutcomeNoteId,decision:'verified',evidenceType:'staff_review',evidenceRef:'X',reason:'R'}),'2026-11-01T00:00:00Z');
  row=db.store.get(p);
  await repo.applyAdminAction(db,actor,action(row,{kind:'verify',noteId:row.currentOutcomeNoteId,decision:'disputed',evidenceType:'staff_review',evidenceRef:'X',reason:'R'}),'2026-11-02T00:00:00Z');
  assert.deepEqual(db.store.get('intel_reporting_v2/'+record.reportingId).employmentOutcome,{type:'not_assessed',verificationStatus:'disputed'});
});
