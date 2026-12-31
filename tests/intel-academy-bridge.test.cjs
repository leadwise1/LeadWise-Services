const {test}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {registerHooks}=require('node:module');
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&!s.endsWith('.ts')&&(/(?:bridge-protocol|coursera-contract|academy-bridge-client|flags)$/.test(s)))return n(s+'.ts',c);return n(s,c);}});
const {handleBridge,demoBindings,demoCatalog}=require('../integrations/leadwise-academy/functions/src/academy-bridge.ts');
const {makeRequest,signBridge,readReply,digest}=require('../integrations/leadwise-academy/functions/src/bridge-protocol.ts');
const {callBridge,validateBridgeReceipt}=require('../src/lib/intel/academy-bridge-client.ts');
const key='synthetic-test-'+'a'.repeat(40),lockKey='synthetic-test-'+'b'.repeat(40);
Object.assign(process.env,{INTEL_ACADEMY_BRIDGE_PREVIEW:'true',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'});
function fixture(){
  const records=new Map(),locks=new Set(),calls=[];let now=1700000000000,behavior='success';
  const input={enrollmentKey:randomUUID(),dispatchId:randomUUID(),organizationId:'synthetic-org',programId:'synthetic-data-path-v1',externalId:'synthetic-learner-'+randomUUID(),email:'learner@synthetic.invalid',fullName:'Synthetic Learner',approved:true};
  const config={projectId:'demo-academy',enabled:true,key,lockKey,bindings:demoBindings,catalog:demoCatalog,programIds:demoBindings.map(b=>b.programId)};
  const store={
    async claim(record,keys){const prior=records.get(record.dispatchId);if(prior)return prior.approvalDigest===record.approvalDigest?{kind:'existing',record:prior}:{kind:'conflict'};if(keys.some(k=>locks.has(k)))return {kind:'conflict'};records.set(record.dispatchId,structuredClone(record));keys.forEach(k=>locks.add(k));return {kind:'claimed'};},
    async get(id){return records.get(id);},
    async finish(id,hash,receipt){const r=records.get(id);assert.equal(r.approvalDigest,hash);assert.equal(r.status,'sending');Object.assign(r,{status:receipt.status,receipt});}
  };
  const transport=async(url,opts)=>{
    calls.push({url,opts});
    if(url.endsWith('/token'))return {status:200,json:async()=>({access_token:'synthetic-token'})};
    if(url.includes('/invitations')){
      if(behavior==='timeout')throw new Error('lost response');
      const b=JSON.parse(opts.body),programId=url.split('/').at(-2);
      return {status:201,json:async()=>({id:programId+'~'+b.externalId,programId,externalId:b.externalId,fullName:b.fullName,email:b.email})};
    }
    if(url.includes('/enrollmentReports?')){
      const contentId=input.programId+'~synthetic-credential';
      return {status:200,json:async()=>({elements:[{id:input.externalId+'~LearningPath~'+contentId,externalId:input.externalId,programId:input.programId,contentId,contentType:'LearningPath',membershipState:'MEMBER',enrolledAt:1700000001000,isCompleted:behavior==='completed',completedAt:behavior==='completed'?1700000002000:null,overallProgress:100,lastActivityAt:1700000002000}],paging:{total:1}})};
    }
    throw new Error('Unexpected provider URL');
  };
  // Bridge requests use real wall-clock in client, fixed provider times for manual test calls.
  const invoke=async(op,payload,patch={})=>{const raw=makeRequest(op,payload,now),sig=signBridge(raw,key,'request');const r=await handleBridge(raw,sig,{...config,...patch},{store,transport,now:()=>now});return r.raw?readReply(r.raw,r.signature,key,raw,now):r;};
  return {input,config,store,transport,records,calls,invoke,advance:()=>{now+=4000;},setBehavior:b=>{behavior=b;},lookup:()=>({dispatchId:input.dispatchId,approvalDigest:digest(JSON.stringify(input))})};
}
test('signed dispatch persists private Academy receipt; exact replay and receipt GET do not call provider',async()=>{
  const f=fixture(),first=await f.invoke('dispatch',f.input);assert.equal(first.code,200);assert.equal(first.payload.receipt.status,'invitation_created');
  assert.equal(f.calls.length,2);assert.ok(!JSON.stringify([...f.records.values()]).includes(f.input.email));
  const replay=await f.invoke('dispatch',f.input);assert.deepEqual(replay.payload,first.payload);
  const receipt=await f.invoke('receipt',f.lookup());assert.deepEqual(receipt.payload,first.payload);assert.equal(f.calls.length,2);
  assert.equal(validateBridgeReceipt(receipt.payload,{...f.lookup(),programId:f.input.programId,externalId:f.input.externalId}).status,'invitation_created');
});
test('changed approval digest or separate dispatch same identity cannot resend',async()=>{
  const f=fixture();await f.invoke('dispatch',f.input);
  assert.equal((await f.invoke('dispatch',{...f.input,fullName:'Synthetic Other'})).code,409);
  assert.equal((await f.invoke('dispatch',{...f.input,dispatchId:randomUUID()})).code,409);
  assert.equal((await f.invoke('receipt',{...f.lookup(),approvalDigest:'0'.repeat(64)})).code,409);assert.equal(f.calls.length,2);
});
test('wrong project, mismatched keys and real identities blocked',async()=>{
  const f=fixture();assert.equal((await f.invoke('dispatch',f.input,{projectId:'leadwise-foundation-academy'})).code,404);
  assert.equal((await f.invoke('dispatch',f.input,{lockKey:key})).code,404);
  assert.equal((await f.invoke('dispatch',{...f.input,email:'person@example.com'})).code,400);assert.equal(f.calls.length,0);
});
test('tampered request, response or request correlation fails',async()=>{
  const f=fixture(),raw=makeRequest('dispatch',f.input);
  const r=await handleBridge(raw+' ',signBridge(raw,key,'request'),f.config,{store:f.store,transport:f.transport});assert.equal(r.code,401);
  const good=await handleBridge(raw,signBridge(raw,key,'request'),f.config,{store:f.store,transport:f.transport});
  assert.throws(()=>readReply(good.raw+' ',good.signature,key,raw));
  assert.throws(()=>readReply(good.raw,good.signature,key,makeRequest('dispatch',f.input)));
});
test('ambiguous provider send stays review required and replay never sends',async()=>{
  const f=fixture();f.setBehavior('timeout');const a=await f.invoke('dispatch',f.input);assert.equal(a.payload.receipt.status,'review_required');
  await f.invoke('dispatch',f.input);await f.invoke('receipt',f.lookup());assert.equal(f.calls.length,2);
  assert.equal((await f.invoke('progress',f.lookup())).code,409);
});
test('progress uses exact approved mapped credential, no identity PII, 100% is not completion',async()=>{
  const f=fixture();await f.invoke('dispatch',f.input);f.advance();
  const r=await f.invoke('progress',f.lookup());assert.equal(r.code,200);
  assert.equal(r.payload.observations[0].progress,100);assert.equal(r.payload.observations[0].isCompleted,false);assert.ok(!JSON.stringify(r.payload).includes(f.input.email));
  assert.equal(f.calls.filter(c=>c.url.includes('/invitations')).length,1);
  f.setBehavior('completed');const done=await f.invoke('progress',f.lookup());assert.equal(done.payload.observations[0].isCompleted,true);assert.equal(done.payload.observations[0].completedAt,1700000002000);
});
test('client requires loopback, validates signed response and rejects HTTP mismatch',async()=>{
  const f=fixture(),transport=async(url,opts)=>{
    const r=await handleBridge(opts.body,opts.headers['x-intel-bridge-signature'],f.config,{store:f.store,transport:f.transport});
    return new Response(r.raw,{status:r.code,headers:{'x-intel-bridge-signature':r.signature||''}});
  };
  const config={url:'http://127.0.0.1:3190/previewAcademyBridge',key};
  const r=await callBridge('dispatch',f.input,config,transport);assert.equal(r.code,200);
  await assert.rejects(callBridge('receipt',f.lookup(),{...config,url:'https://api.coursera.com'},transport));
  const mismatch=async(url,opts)=>{const r=await transport(url,opts);return new Response(await r.text(),{status:409,headers:r.headers});};
  await assert.rejects(callBridge('receipt',f.lookup(),config,mismatch));
});
