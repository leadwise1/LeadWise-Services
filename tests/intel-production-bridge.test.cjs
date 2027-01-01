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
 let behavior='ok',time=now,report;
 const providerTransport=async(url,init)=>{calls.push({url,init});if(url.endsWith('/token'))return {status:200,json:async()=>({access_token:'synthetic-provider-token'})};
  if(new URL(url).pathname.endsWith('/invitations')){if(behavior==='timeout')throw new Error('synthetic timeout');
    const body=JSON.parse(init.body),pid=new URL(url).pathname.split('/').at(-2);
    return {status:201,json:async()=>({id:pid+'~'+body.externalId,programId:pid,externalId:body.externalId,email:body.email,fullName:body.fullName})};}
  if(url.includes('/enrollmentReports?'))return {status:200,json:async()=>({elements:report?[report]:[],paging:{total:report?1:0}})};
  throw new Error('Unexpected request');};
 const identityTransport=async(url,init)=>{identityCalls.push(url);if(url===googleJwksUrl)return json({keys:[jwk]});if(url===stsUrl)return json({access_token:'fixture-sts',token_type:'Bearer'});if(url.includes('iamcredentials.googleapis.com'))return json({token:token(time)});
  if(url===audience){const r=await handleProductionBridge(init.body,init.headers.Authorization,config,deps);return json(r.body,r.code);}throw new Error('Unexpected identity endpoint');};
 const deps={store,credentials:()=>({clientId:'fixture',clientSecret:'fixture'}),providerTransport,identityTransport,now:()=>time};
 const approval=(key=verifiedPrograms[0].courseKey,fields={})=>makeMappedApproval({enrollmentKey:randomUUID(),dispatchId:randomUUID(),courseKey:key,externalId:'leadwise-learner-'+randomUUID(),email:'learner@synthetic.invalid',fullName:'Synthetic Learner',approvedAt:time,...fields},config.allocations,config.additionalMappings);
 const invoke=(op,payload,auth=token(time))=>handleProductionBridge(makeProductionRequest(op,payload,time),'Bearer '+auth,config,deps);
 const lookup=a=>({dispatchId:a.dispatchId,approvalDigest:approvalDigest(a)});
 return {config,deps,records,calls,identityCalls,approval,invoke,lookup,env,advance:()=>{time+=2000;},setBehavior:v=>{behavior=v;},setReport:v=>{report=v;}};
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
 assert.equal(f.records.size,6);assert.equal(f.calls.length,12);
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
 assert.equal(f.calls.length,2);
});
test('exact provider report remains private evidence, not automatic completion; contract and scope verified',async()=>{
 const f=fixture(),a=f.approval('google-project-management');
 assert.equal((await f.invoke('dispatch',a)).code,200);f.advance();
 const report={id:a.externalId+'~'+a.contentType+'~'+a.contentId,externalId:a.externalId,programId:a.programId,contentId:a.contentId,contentType:a.contentType,contractId:a.contractId,membershipState:'MEMBER',enrolledAt:a.approvedAt,isCompleted:false,overallProgress:100,lastActivityAt:a.approvedAt};
 f.setReport(report);const p=await f.invoke('progress',f.lookup(a));assert.equal(p.code,200);assert.equal(p.body.payload.observations[0].isCompleted,false);
 assert.equal(p.body.payload.observations[0].providerRecordId,report.id);
 assert.ok(!JSON.stringify(p.body).includes(a.email));f.setReport({...report,contractId:'wrong'});
 assert.equal((await f.invoke('progress',f.lookup(a))).code,503);
 assert.equal(f.calls.filter(c=>new URL(c.url).pathname.endsWith('/invitations')).length,1);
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
 assert.equal(f.calls.length,12);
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
 assert.equal(f.calls.filter(c=>new URL(c.url).pathname.endsWith('/invitations')).length,1);
});
