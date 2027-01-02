const assert=require('node:assert/strict');
const {test}=require('node:test');
const {registerHooks}=require('node:module');
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&!/\.[cm]?[jt]s$/.test(s)){try{return n(s,c);}catch{return n(s+'.ts',c);}}return n(s,c);}});
const {generateKeyPairSync,sign,randomUUID}=require('node:crypto');
const {verifiedPrograms,organizationId,approvedBinding,initialSingleContractAllocations}=require('../integrations/leadwise-academy/functions/src/verified-catalog.ts');
const {handleProductionBridge,makeProductionRequest,makeMappedApproval,approvalDigest,validateMappedReceipt}=require('../integrations/leadwise-academy/functions/src/production-bridge.ts');
const {proposedInvoker,academyProject,servicesProject,googleJwksUrl,stsUrl}=require('../integrations/leadwise-academy/functions/src/production-identity.ts');
const {callMappedAcademy}=require('../src/lib/intel/academy-mapped-client.ts');
const {COURSES}=require('../src/lib/course-catalog.ts');
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'synthetic-key',alg:'RS256',use:'sig'};
const audience='https://academyproductionbridge-fixture-uc.a.run.app',subject='123456789012345678901';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
function token(now,patch={}){
 const x=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const head=x({alg:'RS256',kid:'synthetic-key'}),body=x({iss:'https://accounts.google.com',aud:audience,sub:subject,email:proposedInvoker,email_verified:true,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+3600,...patch});
 return head+'.'+body+'.'+sign('RSA-SHA256',Buffer.from(head+'.'+body),privateKey).toString('base64url');
}
function fixture(){
 const now=Date.now(),records=new Map(),locks=new Set(),calls=[],identityCalls=[];
 const env={INTEL_ACADEMY_PRODUCTION_BRIDGE_ENABLED:'true',INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED:'true',INTEL_ACADEMY_LIVE_PROGRESS_ENABLED:'true',INTEL_ACADEMY_BRIDGE_AUDIENCE:audience,INTEL_ACADEMY_INVOKER_EMAIL:proposedInvoker,INTEL_ACADEMY_INVOKER_SUBJECT:subject,INTEL_ACADEMY_WIF_PROVIDER:'//iam.googleapis.com/projects/694871979702/locations/global/workloadIdentityPools/intel-vercel/providers/intel-prod',VERCEL_ENV:'production'};
 const config={projectId:academyProject,env,lockKey:'fixture-private-lock-'+ 'a'.repeat(40),
   allocations:Object.fromEntries(verifiedPrograms.map(p=>[p.courseKey,'fixture-contract'])),catalog:verifiedPrograms.map(p=>({contentId:p.contentId,contentType:p.contentType,programIds:[p.programId]})),programIds:verifiedPrograms.map(p=>p.programId)};
 const store={async claim(r,keys){const prior=records.get(r.dispatchId);if(prior)return prior.approvalDigest===r.approvalDigest?{kind:'existing',record:prior}:{kind:'conflict'};if(keys.some(k=>locks.has(k)))return {kind:'conflict'};records.set(r.dispatchId,structuredClone(r));keys.forEach(k=>locks.add(k));return {kind:'claimed'};},async get(id){return records.get(id);},async finish(id,digest,receipt){const r=records.get(id);assert.equal(r.approvalDigest,digest);assert.equal(r.status,'sending');Object.assign(r,{status:receipt.status,receipt});}};
 let behavior='ok',time=now,report,historyRows={invitations:[],memberships:[]},capacity=500;const reservations=new Set();
 const providerTransport=async(url,init)=>{calls.push({url,init});if(url.endsWith('/token'))return {status:200,json:async()=>({access_token:'synthetic-provider-token'})};
  if(init.method==='GET'&&/\/(invitations|memberships)$/.test(new URL(url).pathname)){
    const kind=new URL(url).pathname.split('/').at(-1),rows=historyRows[kind];
    if(behavior==='history-error')return {status:403,json:async()=>({})};
    return {status:200,json:async()=>({elements:rows,paging:{total:rows.length}})};
  }
  if(init.method==='POST'&&new URL(url).pathname.endsWith('/invitations')){if(behavior==='timeout')throw new Error('synthetic timeout');
    const body=JSON.parse(init.body),pid=new URL(url).pathname.split('/').at(-2);
    return {status:201,json:async()=>({id:pid+'~'+body.externalId,programId:pid,externalId:body.externalId,email:body.email,fullName:body.fullName})};}
  if(url.includes('/enrollmentReports?'))return {status:200,json:async()=>({elements:report?[report]:[],paging:{total:report?1:0}})};
  throw new Error('Unexpected request');};
 const identityTransport=async(url,init)=>{identityCalls.push(url);if(url===googleJwksUrl)return json({keys:[jwk]});if(url===stsUrl)return json({access_token:'fixture-sts',token_type:'Bearer'});if(url.includes('iamcredentials.googleapis.com'))return json({token:token(time)});
  if(url===audience){const r=await handleProductionBridge(init.body,init.headers.Authorization,config,deps);return json(r.body,r.code);}throw new Error('Unexpected identity endpoint');};
 const deps={store,reserveSeat:async(id,hash)=>{if(records.get(id)?.approvalDigest!==hash||reservations.has(id)||reservations.size>=capacity)return false;reservations.add(id);return true;},credentials:()=>({clientId:'fixture',clientSecret:'fixture'}),providerTransport,identityTransport,now:()=>time};
 const approval=(key=verifiedPrograms[0].courseKey,fields={})=>makeMappedApproval({enrollmentKey:randomUUID(),dispatchId:randomUUID(),courseKey:key,externalId:'leadwise-learner-'+randomUUID(),email:'learner@synthetic.invalid',fullName:'Synthetic Learner',approvedAt:time,...fields},config.allocations,config.additionalMappings);
 const invoke=(op,payload,auth=token(time))=>handleProductionBridge(makeProductionRequest(op,payload,time),'Bearer '+auth,config,deps);
 const lookup=a=>({dispatchId:a.dispatchId,approvalDigest:approvalDigest(a)});
 return {config,deps,records,calls,identityCalls,approval,invoke,lookup,env,reservations,setCapacity:v=>{capacity=v;},setHistory:v=>{historyRows=v;},advance:()=>{time+=2000;},setBehavior:v=>{behavior=v;},setReport:v=>{report=v;}};
}
test('six verified keys map to existing card design; no excluded machine learning or Claude mapping',()=>{
 assert.equal(verifiedPrograms.length,6);
 for(const p of verifiedPrograms){const card=COURSES.find(c=>c.id===p.courseKey);assert.equal(card.title,p.name);assert.equal(parseInt(card.duration),p.curriculumCount);}
 assert.equal(COURSES.filter(c=>verifiedPrograms.some(p=>p.courseKey===c.id)).length,6);
 assert.throws(()=>approvedBinding('claude-for-work-capstone',{}));
 assert.throws(()=>approvedBinding(verifiedPrograms[0].courseKey,{}));
 assert.equal(verifiedPrograms.at(-1).contentType,'Specialization');
});
test('production dispatch is blocked by default, and bad Google identity cannot touch store/provider',async()=>{
 const f=fixture(),a=f.approval();delete f.env.INTEL_ACADEMY_PRODUCTION_BRIDGE_ENABLED;
 assert.equal((await f.invoke('dispatch',a)).code,404);assert.equal(f.identityCalls.length,0);
 f.env.INTEL_ACADEMY_PRODUCTION_BRIDGE_ENABLED='true';f.env.INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED='false';
 assert.equal((await f.invoke('dispatch',a)).code,409);
 assert.equal((await f.invoke('dispatch',a,token(Date.now(),{sub:'123456789012345678902'}))).code,403);
 assert.equal(f.records.size,0);assert.equal(f.calls.length,0);
});
test('all six program dispatches use exact scoped provider path and verified allocation, never a direct course enrollment',async()=>{
 const f=fixture();
 for(const p of verifiedPrograms){
   const a=f.approval(p.courseKey),r=await f.invoke('dispatch',a);
   assert.equal(r.code,200);const receipt=validateMappedReceipt(r.body.payload,{...f.lookup(a),programId:a.programId,externalId:a.externalId});assert.equal(receipt.status,'invitation_created');
   const last=f.calls.at(-1);assert.equal(new URL(last.url).pathname,'/ent/api/businesses.v1/'+organizationId+'/programs/'+p.programId+'/invitations');
   assert.equal(new URL(last.url).searchParams.get('contractId'),'fixture-contract');assert.equal(JSON.parse(last.init.body).sendEmail,true);
 }
 assert.equal(f.records.size,6);assert.equal(f.calls.length,24);
 assert.ok(!JSON.stringify([...f.records.values()]).includes('learner@synthetic.invalid'));
});
test('wrong credential or allocation, missing live snapshot link and stale approval do not send',async()=>{
 const f=fixture(),a=f.approval();
 for(const patch of [{contentId:'different-content'},{programId:verifiedPrograms[1].programId},{contractId:'unapproved'},{approvedAt:a.approvedAt-400000}])assert.equal((await f.invoke('dispatch',{...a,...patch})).code,400);
 delete f.config.allocations[a.courseKey];assert.equal((await f.invoke('dispatch',a)).code,400);
 f.config.allocations[a.courseKey]='fixture-contract';f.config.catalog=[];
 assert.equal((await f.invoke('dispatch',a)).code,400);assert.equal(f.calls.length,0);
});
test('durable receipt, exact replay and duplicate attempt prevent repeat send, even after ambiguous timeout',async()=>{
 const f=fixture(),a=f.approval();f.setBehavior('timeout');
 const r=await f.invoke('dispatch',a);assert.equal(r.body.payload.receipt.status,'review_required');
 await f.invoke('dispatch',a);assert.equal((await f.invoke('receipt',f.lookup(a))).code,200);
 assert.equal((await f.invoke('dispatch',{...a,dispatchId:randomUUID()})).code,409);
 assert.equal((await f.invoke('receipt',{...f.lookup(a),approvalDigest:'0'.repeat(64)})).code,409);
 assert.equal(f.calls.length,4);
});
test('exact provider report remains private evidence, not automatic completion; contract and scope verified',async()=>{
 const f=fixture(),a=f.approval('google-project-management');
 assert.equal((await f.invoke('dispatch',a)).code,200);f.advance();
 const report={id:a.externalId+'~'+a.contentType+'~'+a.contentId,externalId:a.externalId,programId:a.programId,contentId:a.contentId,contentType:a.contentType,contractId:a.contractId,membershipState:'MEMBER',enrolledAt:a.approvedAt,isCompleted:false,overallProgress:100,lastActivityAt:a.approvedAt};
 f.setReport(report);const p=await f.invoke('progress',f.lookup(a));assert.equal(p.code,200);assert.equal(p.body.payload.observations[0].isCompleted,false);
 assert.equal(p.body.payload.observations[0].providerRecordId,report.id);
 assert.ok(!JSON.stringify(p.body).includes(a.email));f.setReport({...report,contractId:'wrong'});
 assert.equal((await f.invoke('progress',f.lookup(a))).code,503);
 assert.equal(f.calls.filter(c=>c.init.method==='POST'&&new URL(c.url).pathname.endsWith('/invitations')).length,1);
});
test('Services callable uses signed Google identity and checks response correlation; flags stop token supply',async()=>{
 const f=fixture(),a=f.approval(),getToken=async()=>token(Date.now());
 const result=await callMappedAcademy(servicesProject,'dispatch',a,getToken,f.deps.identityTransport,f.env);
 assert.equal(result.code,200);
 assert.equal(validateMappedReceipt(result.payload,{...f.lookup(a),programId:a.programId,externalId:a.externalId}).status,'invitation_created');
 assert.throws(()=>validateMappedReceipt(result.payload,{...f.lookup(a),programId:'mismatch',externalId:a.externalId}));
 let touched=false;await assert.rejects(callMappedAcademy(servicesProject,'dispatch',a,async()=>{touched=true;return token(Date.now());},f.deps.identityTransport,{...f.env,INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED:'false'}));assert.equal(touched,false);
 const tamper=async(url,init)=>{const r=await f.deps.identityTransport(url,init);if(url!==audience)return r;const body=await r.json();return json({...body,requestHash:'0'.repeat(64)},r.status);};
 await assert.rejects(callMappedAcademy(servicesProject,'receipt',f.lookup(a),getToken,tamper,f.env));
});


test('explicit single-contract allocation sends all six invitations without contractId; named allocation remains supported',async()=>{
 const f=fixture();
 f.config.allocations={...initialSingleContractAllocations};
 for(const p of verifiedPrograms){
   const a=f.approval(p.courseKey);
   assert.equal(Object.hasOwn(a,'contractId'),false);
   assert.equal((await f.invoke('dispatch',a)).code,200);
   assert.equal(new URL(f.calls.at(-1).url).search,'');
   assert.equal(JSON.parse(f.calls.at(-1).init.body).sendEmail,true);
   assert.equal((await f.invoke('dispatch',a)).code,200);
   assert.equal(Object.hasOwn(f.records.get(a.dispatchId).binding,'contractId'),false);
 }
 assert.equal(f.calls.length,24);
});

test('missing, malformed or changed default allocation fails closed without provider dispatch',async()=>{
 const f=fixture(),key=verifiedPrograms[0].courseKey;
 f.config.allocations[key]={mode:'program-default'};
 const a=f.approval(key);
 for(const value of [undefined,null,false,'',{mode:'unknown'},{mode:'program-default',contractId:'unexpected'}]){
   f.config.allocations[key]=value;
   assert.equal((await f.invoke('dispatch',a)).code,400);
 }
 f.config.allocations[key]='named-contract';
 assert.equal((await f.invoke('dispatch',a)).code,400);
 f.config.allocations[key]={mode:'program-default'};
 for(const contractId of [null,'named-contract',''])assert.equal((await f.invoke('dispatch',{...a,contractId})).code,400);
 assert.equal(f.calls.length,0);
 assert.equal(f.records.size,0);
});

test('additional server-reviewed pathway requires explicit allocation and exact live catalog binding; duplicate mappings rejected',async()=>{
 const f=fixture(),key='future-synthetic-path';
 const row={courseKey:key,organizationId,programId:'future-program',contentId:'future-program~path',contentType:'LearningPath'};
 assert.throws(()=>f.approval(key));
 f.config.additionalMappings=[row];
 assert.throws(()=>f.approval(key));
 f.config.allocations[key]={mode:'program-default'};
 const a=f.approval(key);
 assert.equal((await f.invoke('dispatch',a)).code,400);
 f.config.programIds.push(row.programId);
 f.config.catalog.push({contentId:row.contentId,contentType:row.contentType,programIds:[row.programId]});
 for(const invalid of [{...row,courseKey:verifiedPrograms[0].courseKey},{...row,courseKey:'duplicate-target'},{...row,organizationId:'other-org'},{...row,contractId:'injected'}]){
   f.config.additionalMappings=[row,invalid];
   assert.equal((await f.invoke('dispatch',a)).code,400);
 }
 assert.equal(f.calls.length,0);
 f.config.additionalMappings=[row];
 assert.equal((await f.invoke('dispatch',a)).code,200);
 assert.equal(new URL(f.calls.at(-1).url).pathname,'/ent/api/businesses.v1/'+organizationId+'/programs/'+row.programId+'/invitations');
 assert.equal(new URL(f.calls.at(-1).url).search,'');
});

test('default allocation evidence stays scoped to provider identity, exact program and content; mapping change blocks progress',async()=>{
 const f=fixture(),key=verifiedPrograms[0].courseKey;
 f.config.allocations[key]={mode:'program-default'};
 const a=f.approval(key);
 assert.equal((await f.invoke('dispatch',a)).code,200);f.advance();
 const row={id:a.externalId+'~'+a.contentType+'~'+a.contentId,externalId:a.externalId,programId:a.programId,contentId:a.contentId,contentType:a.contentType,membershipState:'MEMBER',enrolledAt:a.approvedAt,isCompleted:false,overallProgress:50};
 f.setReport(row);
 assert.equal((await f.invoke('progress',f.lookup(a))).body.payload.observations.length,1);
 f.setReport({...row,externalId:'wrong-learner'});
 assert.equal((await f.invoke('progress',f.lookup(a))).code,503);
 f.config.allocations[key]='new-named-contract';
 assert.equal((await f.invoke('progress',f.lookup(a))).code,409);
 assert.equal(f.calls.filter(c=>c.init.method==='POST'&&new URL(c.url).pathname.endsWith('/invitations')).length,1);
});

const {productionInvitationConnection,productionInvitationRoute,productionInvitationReadiness}=require('../src/lib/intel/production-invitation-connection.ts');
const {applyInvitation,invitationActionSchema,invitationState}=require('../src/lib/intel/invitations.ts');
const {loadProductionCatalog}=require('../integrations/leadwise-academy/functions/src/production-catalog.ts');
const {createHash}=require('node:crypto');
function ledgerFixture(){
 const f=fixture();
 Object.assign(f.env,{VERCEL:'1',INTEL_PRODUCTION_INVITATION_ROUTE_ENABLED:'true',INTEL_PRODUCTION_RECONCILIATION_APPROVED:'true',INTEL_ACADEMY_REVIEWED_SINGLE_CONTRACT:'true',INTEL_SERVICES_INVITATION_LOCK_KEY:'fixture-services-lock-'+ 'z'.repeat(40)});
 f.config.allocations={...initialSingleContractAllocations};
 const connection=()=>productionInvitationConnection(servicesProject,async()=>token(Date.now()),f.env,f.deps.identityTransport);
 const c=connection(),store=new Map(),key=randomUUID(),uid='synthetic-fixture-uid',email='synthetic@fixture.test',courseKey='data-analytics',sourceKey='fixture-source',legacy=email.replace(/[^a-z0-9]/g,'_');
 const record='intel_enrollments/'+key,ledger=record+'/invitation/record',report='intel_reporting_v2/fixture-report';
 const get=(o,k)=>k.split('.').reduce((v,p)=>v?.[p],o);
 const snapshot=path=>{const v=store.get(path);return {exists:!!v,data:()=>structuredClone(v),get:k=>structuredClone(get(v,k))};};
 const collection=p=>({doc:id=>reference(p+'/'+id),path:p});
 const reference=path=>({path,collection:n=>collection(path+'/'+n),get:async()=>snapshot(path)});
 let chain=Promise.resolve(),failResult=false;
 const db={collection,runTransaction(fn){
   const work=chain.then(async()=>{
     const writes=[];
     const tx={get:async r=>{assert.equal(writes.length,0,'reads before writes');return snapshot(r.path);},
       create:(r,v)=>{assert.ok(!store.has(r.path));writes.push([r.path,structuredClone(v)]);},
       set:(r,v)=>writes.push([r.path,structuredClone(v)]),
       update:(r,v)=>{const out=structuredClone(store.get(r.path));for(const [k,val] of Object.entries(v)){const parts=k.split('.'),last=parts.pop();let parent=out;for(const x of parts)parent=parent[x]??={};parent[last]=val;}writes.push([r.path,out]);}};
     const result=await fn(tx);
     if(failResult&&writes.some(([p,v])=>p===ledger&&v.status==='invitation_created')){failResult=false;throw new Error('synthetic lost result');}
     for(const [p,v] of writes)store.set(p,v);
     return result;
   });chain=work.catch(()=>{});return work;
 }};
 store.set(record,{enrollmentKey:key,uid,programKey:courseKey,attemptSourceKey:sourceKey,revision:0,statuses:{request:'requested',invitation:'not_requested',enrollment:'requested',completion:'not_started',notification:'pending'},statusObservedAt:{}});
 store.set('learner_accounts/'+uid,{uid,email,legacyParticipantId:legacy,intakeComplete:true});
 store.set('learner_accounts/'+uid+'/enrollments/'+courseKey,{courseId:courseKey,status:'Pending'});
 store.set('intel_enrollment_sources/'+sourceKey,{source:'learner_accounts/'+uid+'/enrollments/'+courseKey,enrollmentKey:key});
 store.set('users/'+legacy+'/profile/intake',{email,consent:true,firstName:'Synthetic',lastName:'Learner'});
 store.set(report,{learningStatus:'not_confirmed'});
 const auth={getUser:async()=>({email,emailVerified:true})},role={uid:'fixture-staff',canVerify:true};
 const action={kind:'approve',enrollmentKey:key,expectedRevision:0,confirmed:true};
 const act=(a=action,r=role)=>applyInvitation(db,auth,r,a,connection());
 return {f,c,connection,store,record,ledger,report,db,auth,role,action,act,email,failResult:()=>{failResult=true;}};
}

test('production ledger requires explicit reviewed project, role and approval; no manual clearance document',async()=>{
 const x=ledgerFixture();
 assert.equal(productionInvitationRoute(servicesProject,x.f.env),true);
 for(const p of [{VERCEL:'0'},{INTEL_PRODUCTION_RECONCILIATION_APPROVED:'false'},{INTEL_ACADEMY_REVIEWED_SINGLE_CONTRACT:'false'},{FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},{VERCEL_ENV:'preview'}])
   assert.equal(productionInvitationRoute(servicesProject,{...x.f.env,...p}),false);
 assert.equal(productionInvitationRoute(academyProject,x.f.env),false);
 assert.equal(invitationActionSchema.safeParse({...x.action,email:'injected@example.test'}).success,false);
 await assert.rejects(x.act(x.action,{uid:'fixture-editor',canVerify:false}));
 await assert.rejects(x.act({...x.action,confirmed:false}));
 assert.equal(x.f.calls.length,0);assert.equal(x.store.has(x.ledger),false);
 assert.equal((await invitationState(x.db,x.action.enrollmentKey,x.c)).canApprove,true);
 x.f.env.INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED='false';
 await assert.rejects(x.act());
 assert.equal(x.store.has(x.ledger),false);
});

test('production approval uses existing ledger, signed bridge and durable receipt; concurrent clicks dispatch exactly once',async()=>{
 const x=ledgerFixture();
 assert.equal((await invitationState(x.db,x.action.enrollmentKey,x.c)).canApprove,true);
 await Promise.all([x.act(),x.act(),x.act()]);
 const rec=x.store.get(x.ledger),enr=x.store.get(x.record);
 assert.equal(rec.bridgeVersion,2);assert.equal(rec.status,'invitation_created');
 assert.equal(rec.httpStatus,201);assert.ok(rec.externalId.startsWith('leadwise-learner-'));
 assert.equal(enr.statuses.invitation,'created');assert.equal(enr.statuses.enrollment,'requested');assert.equal(enr.statuses.completion,'not_started');assert.equal(enr.statuses.notification,'pending');
 assert.equal(x.store.get(x.report).learningStatus,'not_confirmed');
 assert.equal(x.f.calls.length,4);assert.equal(new URL(x.f.calls.at(-1).url).search,'');
 assert.ok(!JSON.stringify(rec).includes(x.email));
 assert.ok(!JSON.stringify(await invitationState(x.db,x.action.enrollmentKey,x.c)).includes(rec.externalId));
});

test('production saved provider receipt recovers lost local result with dispatch disabled; manual fallback sends nothing',async()=>{
 const x=ledgerFixture();x.failResult();
 await assert.rejects(x.act());assert.equal(x.store.get(x.ledger).status,'sending');assert.equal(x.f.calls.length,4);
 const old=new Date(Date.now()-180000).toISOString();x.store.get(x.ledger).approvedAt=old;x.store.get(x.record).statusObservedAt.invitation=old;
 x.f.env.INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED='false';
 await x.act({kind:'receipt',enrollmentKey:x.action.enrollmentKey,expectedRevision:1});
 assert.equal(x.store.get(x.ledger).status,'invitation_created');assert.equal(x.f.calls.length,4);
 await x.act({kind:'manual',enrollmentKey:x.action.enrollmentKey,expectedRevision:2,providerChecked:true,evidenceRef:'fixture private evidence'});
 assert.equal(x.store.get(x.ledger).manualAccess.providerChecked,true);
 assert.equal(x.f.calls.length,4);
});

test('Academy reads exact fresh catalog and program documents only after signed identity verification',async()=>{
 const f=fixture(),a=f.approval(),key=createHash('sha256').update(a.contentId+':'+a.contentType).digest('hex');
 const row={contentId:a.contentId,contentType:a.contentType,languageCode:'en',programIds:[a.programId],updatedAt:{toMillis:()=>Date.now()-1000}};
 const prog={programId:a.programId,updatedAt:{toMillis:()=>Date.now()-1000}};
 const reads=[],db={collection:name=>({doc:id=>({get:async()=>{reads.push(name+'/'+id);const v=name==='courseraCatalog'?row:prog;return {exists:true,get:k=>v[k]};}})})};
 f.deps.loadCatalog=b=>loadProductionCatalog(db,b);
 assert.equal((await f.invoke('dispatch',a,token(Date.now(),{sub:'123456789012345678902'}))).code,403);
 assert.equal(reads.length,0);
 row.languageCode='fr';assert.equal((await f.invoke('dispatch',a)).code,400);assert.equal(f.calls.length,0);
 row.languageCode='en';row.updatedAt={toMillis:()=>Date.now()-90000000};
 assert.equal((await f.invoke('dispatch',a)).code,400);assert.equal(f.calls.length,0);
 reads.length=0;row.updatedAt={toMillis:()=>Date.now()-1000};
 assert.equal((await f.invoke('dispatch',a)).code,200);
 assert.deepEqual(reads.sort(),['courseraCatalog/'+key,'courseraPrograms/'+a.programId].sort());
});

const {checkProgramHistory}=require('../integrations/leadwise-academy/functions/src/production-history.ts');
const {reserveProductionSeat,nextReservationCount}=require('../integrations/leadwise-academy/functions/src/production-seat-budget.ts');
const posts=f=>f.calls.filter(c=>c.init.method==='POST'&&new URL(c.url).pathname.endsWith('/invitations'));
function historyRow(a,patch={}){const externalId=patch.externalId??a.externalId;return {id:a.programId+'~'+externalId,programId:a.programId,externalId,email:a.email,membershipState:'MEMBER',...patch};}
test('manual historical membership, deleted membership, pending invitation and identity collision prevent a new send or reservation',async()=>{
 for(const kind of ['invitations','memberships']){
   for(const options of kind==='invitations'?[{externalId:12345}]:[{externalId:12345},{externalId:'manual@example.test',membershipState:'DELETED'},{email:'different@synthetic.invalid'}]){
     const f=fixture(),a=f.approval();
     f.setHistory({invitations:[],memberships:[],[kind]:[historyRow(a,options)]});
     const r=await f.invoke('dispatch',a);
     assert.equal(r.body.payload.receipt.reason,'duplicate');
     assert.equal(posts(f).length,0);assert.equal(f.reservations.size,0);
     assert.ok(!JSON.stringify(r.body).includes(a.email));
     assert.equal((await f.invoke('receipt',f.lookup(a))).code,200);
   }
 }
});
test('history uses complete pagination and deleted-member query; truncated, malformed and unstable pages fail closed',async()=>{
 const f=fixture(),a=f.approval(),binding=approvedBinding(a.courseKey,f.config.allocations),calls=[];
 const first=historyRow(a,{externalId:'different-user',email:'other@example.test'}),second=historyRow(a,{externalId:12345});
 const transport=async(url,init)=>{
   const u=new URL(url);calls.push(u);
   assert.equal(init.method,'GET');
   if(u.pathname.endsWith('/memberships')){assert.equal(u.searchParams.get('includeDeletedMembers'),'true');return {status:200,json:async()=>({elements:[],paging:{total:0}})};}
   return {status:200,json:async()=>u.searchParams.get('start')==='0'?{elements:[first],paging:{total:2,next:1}}:{elements:[second],paging:{total:2}}};
 };
 assert.equal(await checkProgramHistory(binding,a,'fixture',transport),'pending_invitation');assert.equal(calls.length,3);
 for(const response of [{elements:[first],paging:{total:2}},{elements:[first],paging:{total:2,next:0}},{elements:[first,first],paging:{total:2}},{elements:[{...first,email:null}],paging:{total:1}},{elements:[first],paging:{total:3000}}]){
   await assert.rejects(checkProgramHistory(binding,a,'fixture',async()=>({status:200,json:async()=>response})));
 }
 f.setBehavior('history-error');const r=await f.invoke('dispatch',a);assert.equal(r.body.payload.receipt.reason,'history_unverified');assert.equal(posts(f).length,0);assert.equal(f.reservations.size,0);
});
test('history-only operation authenticates and correlates without claiming, reserving or sending',async()=>{
 const f=fixture(),a=f.approval();assert.equal((await f.invoke('history',a)).code,409);assert.equal(f.calls.length,0);
 f.env.INTEL_ACADEMY_LIVE_HISTORY_ENABLED='true';f.env.INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED='false';
 f.setHistory({invitations:[],memberships:[historyRow(a,{externalId:45678})]});
 const r=await f.invoke('history',a);
 assert.equal(r.body.payload.history,'active_membership');assert.equal(r.body.payload.approvalDigest,approvalDigest(a));assert.equal(f.records.size,0);assert.equal(f.reservations.size,0);assert.equal(posts(f).length,0);assert.ok(!JSON.stringify(r.body).includes(a.email));
});
test('one shared seat across different programs; ambiguous provider result retains reservation and never retries',async()=>{
 const f=fixture();f.setCapacity(1);f.setBehavior('timeout');
 const a=f.approval(verifiedPrograms[0].courseKey),b=f.approval(verifiedPrograms[1].courseKey);
 const r=await Promise.all([f.invoke('dispatch',a),f.invoke('dispatch',b)]);
 assert.deepEqual(r.map(x=>x.body.payload.receipt.reason).sort(),['capacity','uncertain']);
 assert.equal(f.reservations.size,1);assert.equal(posts(f).length,1);
 await f.invoke('dispatch',a);await f.invoke('dispatch',b);assert.equal(posts(f).length,1);
});
test('actual transactional seat reservation prevents cross-program oversubscription and fails closed on stale or missing budget',async()=>{
 const x=ledgerFixture(),now=Date.now(),budgetPath='academy_seat_budgets/'+organizationId;
 const budget={organizationId,exclusiveAutomationAllocation:true,reviewedBy:'fixture-owner',reviewRef:'fixture-reserved-suballocation',verifiedAt:now,approvedBudget:1,reserved:0,allowProgramDefault:true,allowedContractIds:[]};
 for(const patch of [{approvedBudget:501},{reserved:1},{verifiedAt:now-86400001},{exclusiveAutomationAllocation:false},{allowProgramDefault:false},{reserved:-1}])assert.throws(()=>nextReservationCount({...budget,...patch},now));
 assert.throws(()=>nextReservationCount(budget,now,'unreviewed-contract'));
 const ids=[randomUUID(),randomUUID()],digest='b'.repeat(64);
 ids.forEach((id,i)=>x.store.set('academy_bridge_dispatches/'+id,{status:'sending',approvalDigest:digest,binding:{organizationId,programId:verifiedPrograms[i].programId}}));
 assert.equal(await reserveProductionSeat(x.db,ids[0],digest,now),false);
 x.store.set(budgetPath,budget);
 const results=await Promise.all(ids.map(id=>reserveProductionSeat(x.db,id,digest,now)));
 assert.equal(results.filter(Boolean).length,1);assert.equal(x.store.get(budgetPath).reserved,1);
 const chosen=ids[results.indexOf(true)];assert.equal(await reserveProductionSeat(x.db,chosen,digest,now),false);
 assert.equal([...x.store.keys()].filter(k=>k.startsWith('academy_seat_reservations/')).length,1);
 assert.equal(x.store.get('academy_seat_reservations/'+chosen).organizationId,organizationId);
});
test('existing history stops actual Services approval without mutating enrollment or report; seat capacity stop is visible',async()=>{
 const x=ledgerFixture(),p=x.c.binding('data-analytics');
 x.f.setHistory({invitations:[],memberships:[{id:p.programId+'~42',programId:p.programId,externalId:42,email:x.email,membershipState:'MEMBER'}]});
 const result=await x.act();assert.equal(result.reason,'duplicate');assert.equal(posts(x.f).length,0);assert.equal(x.store.get(x.record).statuses.enrollment,'requested');assert.equal(x.store.get(x.report).learningStatus,'not_confirmed');
 const y=ledgerFixture();y.f.setCapacity(0);
 assert.equal((await y.act()).reason,'capacity');assert.equal(posts(y.f).length,0);assert.equal(y.f.reservations.size,0);
});

const {syncProductionProgress,productionProgressState,productionProgressAction}=require('../src/lib/intel/production-progress.ts');
const {intelProductionMode}=require('../src/lib/intel/flags.ts');
const {createEnrollment,newReportingId,projectEnrollment}=require('../src/lib/intel/domain.ts');
test('release flags stay independently disabled outside exact approved production environment',()=>{
 const env={VERCEL:'1',VERCEL_ENV:'production',INTEL_PRODUCTION_RELEASE_APPROVED:'true',INTEL_PRODUCTION_RECONCILIATION_APPROVED:'true',INTEL_PRODUCTION_REPORT_ENABLED:'true'};
 assert.equal(intelProductionMode('INTEL_PRODUCTION_REPORT_ENABLED',servicesProject,env),true);
 for(const flag of ['INTEL_PRODUCTION_ADMIN_WRITES','INTEL_PRODUCTION_SHADOW_WRITES','INTEL_PRODUCTION_ACADEMY_PROGRESS_ENABLED'])assert.equal(intelProductionMode(flag,servicesProject,env),false);
 for(const patch of [{VERCEL_ENV:'preview'},{INTEL_PRODUCTION_RELEASE_APPROVED:'false'},{INTEL_PRODUCTION_RECONCILIATION_APPROVED:'false'},{FIREBASE_AUTH_EMULATOR_HOST:'localhost:9099'},{INTEL_V2_REPORT_ENABLED:'true'},{NEXT_PUBLIC_INTEL_V2_LOCAL_PROJECT:'demo-intel'}])assert.equal(intelProductionMode('INTEL_PRODUCTION_REPORT_ENABLED',servicesProject,{...env,...patch}),false);
 assert.equal(intelProductionMode('INTEL_PRODUCTION_REPORT_ENABLED',academyProject,env),false);
});
async function progressFixture(){
 const x=ledgerFixture(),r=x.store.get(x.record),reportingId=newReportingId(),now=new Date().toISOString();
 const record=createEnrollment({enrollmentKey:r.enrollmentKey,reportingId,uid:r.uid,programKey:r.programKey,attemptSourceKey:r.attemptSourceKey,baseline:{zipCode:'00501',incomeBracket:'0-25k',employmentStatus:'unemployed'},requestedAt:now,now,requestKind:'new'});
 x.store.set(x.record,record);
 x.report='intel_reporting_v2/'+reportingId;
 x.store.set(x.report,projectEnrollment(record));
 x.store.set('intel_reporting_ids/'+reportingId,{enrollmentKey:r.enrollmentKey});
 await x.act();
 const receipt=x.store.get(x.ledger),mapping=x.c.binding(r.programKey),externalId=receipt.externalId;
 const enrolledAt=Math.max(Date.parse(receipt.approvedAt),x.f.records.get(receipt.dispatchId).createdAt);
 x.f.advance();
 const row={id:externalId+'~'+mapping.contentType+'~'+mapping.contentId,externalId,programId:mapping.programId,contentId:mapping.contentId,contentType:mapping.contentType,membershipState:'MEMBER',enrolledAt,isCompleted:false,overallProgress:100,lastActivityAt:enrolledAt};
 const sync=(connection=x.connection(),revision=x.store.get(x.record).revision,role=x.role)=>syncProductionProgress(x.db,role,r.enrollmentKey,revision,connection);
 return {...x,row,sync,key:r.enrollmentKey};
}
test('signed production progress: no row leaves request unchanged, 100% does not equal completion, exact completion updates seven-field report, replay is idempotent',async()=>{
 const x=await progressFixture();
 assert.equal(x.store.get(x.record).statuses.enrollment,'requested');
 assert.equal((await productionProgressState(x.db,x.key,x.c)).bridgeAvailable,true);
 const before=x.store.get(x.record).revision;
 assert.equal((await x.sync()).received,0);assert.equal(x.store.get(x.record).revision,before);
 x.f.setReport(x.row);
 assert.equal((await x.sync()).result,'applied');
 assert.equal(x.store.get(x.record).statuses.completion,'in_progress');
 assert.equal(x.store.get(x.report).learningStatus,'in_progress');
 const rev=x.store.get(x.record).revision;
 assert.equal((await x.sync()).result,'replayed');assert.equal(x.store.get(x.record).revision,rev);
 x.f.setReport({...x.row,isCompleted:true,completedAt:x.row.enrolledAt+1});
 assert.equal((await x.sync()).result,'applied');
 assert.equal(x.store.get(x.report).learningStatus,'completed');
 assert.equal(x.store.get(x.report).employmentOutcome.type,'not_assessed');
 assert.equal(Object.keys(x.store.get(x.report)).filter(k=>k!=='_requestMonth').length,7);
 assert.ok(!JSON.stringify(x.store.get(x.report)).includes(x.row.externalId));
 assert.equal(x.store.get(x.record).baseline.zipCode,'00501');
 assert.equal(x.f.calls.filter(c=>c.init.method==='POST'&&new URL(c.url).pathname.endsWith('/invitations')).length,1);
 x.f.setReport(x.row);assert.equal((await x.sync()).result,'replayed');assert.equal(x.store.get(x.report).learningStatus,'completed');
 x.f.setReport({...x.row,overallProgress:90});await assert.rejects(x.sync());assert.equal(x.store.get(x.report).learningStatus,'completed');
});
test('production progress: rejects stale revision, unauthorized actor, changed provider record, unverified receipt and injected provider IDs',async()=>{
 const x=await progressFixture(),rev=x.store.get(x.record).revision;
 assert.equal(productionProgressAction.safeParse({kind:'production-progress',enrollmentKey:x.key,expectedRevision:rev,externalId:'injected'}).success,false);
 await assert.rejects(x.sync(x.c,rev-1));
 await assert.rejects(x.sync(x.c,rev,{uid:'editor',canVerify:false}));
 x.f.setReport({...x.row,externalId:'wrong'});await assert.rejects(x.sync());
 assert.equal(x.store.get(x.record).revision,rev);
 x.f.setReport(x.row);await x.sync();
 const updated=x.store.get(x.record).revision;
 const c=x.c,original=await c.progress({dispatchId:x.store.get(x.ledger).dispatchId,approvalDigest:x.store.get(x.ledger).digest});
 await assert.rejects(x.sync({...c,progress:async()=>({...original,observations:[{...original.observations[0],enrolledAt:x.row.enrolledAt-1}]})}));
 await assert.rejects(x.sync({...c,progress:async()=>({...original,externalId:'wrong'})}));
 assert.equal(x.store.get(x.record).revision,updated);
 x.store.get(x.ledger).status='review_required';
 await assert.rejects(x.sync());
});

test('prospective approval bridge requires a real cutover and keeps live invite switch independent',()=>{
 const x=ledgerFixture();
 const env={...x.f.env,INTEL_PRODUCTION_RECONCILIATION_APPROVED:'false',INTEL_PRODUCTION_SCOPE:'prospective',INTEL_PRODUCTION_PROSPECTIVE_APPROVED:'true',INTEL_PRODUCTION_CUTOVER_AT:new Date(Date.now()-1000).toISOString(),INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED:'false'};
 assert.equal(productionInvitationRoute(servicesProject,env),true);
 assert.equal(productionInvitationConnection(servicesProject,async()=>token(Date.now()),env,x.f.deps.identityTransport).dispatchEnabled,false);
 for(const extra of [{INTEL_PRODUCTION_PROSPECTIVE_APPROVED:'false'},{INTEL_PRODUCTION_RECONCILIATION_APPROVED:'true'},{INTEL_PRODUCTION_CUTOVER_AT:new Date(Date.now()+60000).toISOString()},{INTEL_PRODUCTION_INVITATION_ROUTE_ENABLED:'false'},{VERCEL_ENV:'preview'}])
   assert.equal(productionInvitationRoute(servicesProject,{...env,...extra}),false);
 assert.equal(x.f.calls.length,0);
});

test('invitation configuration diagnostic gives fixed booleans only and preserves safety gates',()=>{
 const f=fixture(),env={...f.env,VERCEL:'1',INTEL_PRODUCTION_INVITATION_ROUTE_ENABLED:'true',INTEL_PRODUCTION_RECONCILIATION_APPROVED:'true',INTEL_ACADEMY_REVIEWED_SINGLE_CONTRACT:'true',INTEL_SERVICES_INVITATION_LOCK_KEY:'a'.repeat(64),INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED:'false'};
 const ready=productionInvitationReadiness(servicesProject,env);
 assert.equal(ready.ready,true);assert.equal(ready.liveInvitationsEnabled,false);
 for(const [key,patch] of [['routeEnabled',{INTEL_PRODUCTION_INVITATION_ROUTE_ENABLED:'false'}],['releaseScopeApproved',{INTEL_PRODUCTION_RECONCILIATION_APPROVED:'false'}],['bridgeIdentityValid',{INTEL_ACADEMY_BRIDGE_AUDIENCE:'https://invalid.example'}],['allocationReviewed',{INTEL_ACADEMY_REVIEWED_SINGLE_CONTRACT:'false'}],['lockKeyValid',{INTEL_SERVICES_INVITATION_LOCK_KEY:'wrong-key'}]]){
   const v=productionInvitationReadiness(servicesProject,{...env,...patch});
   assert.equal(v[key],false);assert.equal(v.ready,false);assert.equal(productionInvitationRoute(servicesProject,{...env,...patch}),false);
   assert.ok(Object.values(v).every(x=>typeof x==='boolean'));
   assert.ok(!JSON.stringify(v).includes('wrong-key'));
 }
 assert.equal(f.calls.length,0);assert.equal(f.identityCalls.length,0);
});
