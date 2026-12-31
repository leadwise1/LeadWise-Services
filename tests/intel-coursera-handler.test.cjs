// Contract/handler tests using an in-memory transaction fixture, not Firebase.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');
const {registerHooks}=require('node:module');
registerHooks({resolve(s,c,n){if(s==='./coursera-contract')return n(s+'.ts',c);return n(s,c);}});
const {handleInvitation,invitationSignature,syntheticTransport}=require('../integrations/leadwise-academy/functions/src/invitation.ts');
const env={INTEL_V2_EXPECTED_PROJECT_ID:'demo-intel',INTEL_V2_INVITATIONS_ENABLED:'true',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'};
const secret='synthetic-test-'+'a'.repeat(40);
function fixture(overrides={}){
  Object.assign(process.env,env);
  const input={enrollmentKey:randomUUID(),dispatchId:randomUUID(),organizationId:'synthetic-org',programId:'synthetic-data-path-v1',externalId:'synthetic-learner-'+randomUUID(),email:'learner@synthetic.invalid',fullName:'Synthetic Learner',approved:true,...overrides};
  const raw=JSON.stringify(input),hash=createHash('sha256').update(raw).digest('hex');
  const approval='intel_enrollments/'+input.enrollmentKey+'/invitation/record';
  const dispatch='intel_academy_invitation_dispatches/'+input.dispatchId;
  const data=new Map([[approval,{dispatchId:input.dispatchId,digest:hash,status:'sending',approvedBy:'synthetic-admin',externalId:input.externalId,providerProgramId:input.programId}]]);
  const ref=path=>({path,collection:n=>ref(path+'/'+n),doc:n=>ref(path+'/'+n),update:async v=>data.set(path,{...data.get(path),...v})});
  const db={collection:n=>ref(n),runTransaction:async fn=>fn({get:async r=>({exists:data.has(r.path),get:k=>data.get(r.path)?.[k]}),create:(r,v)=>{assert.ok(!data.has(r.path));data.set(r.path,v);}})};
  let calls=0;
  const invoke=(body=raw,project='demo-intel',transport=syntheticTransport)=>{
    const timestamp=String(Date.now());
    return handleInvitation(db,project,body,timestamp,invitationSignature(body,timestamp,secret),secret,async(...a)=>{calls++;return transport(...a);});
  };
  return {input,raw,invoke,data,dispatch,approval,calls:()=>calls};
}
test('signed approval persists validated provider ID and replays without send',async()=>{
  const f=fixture(),x=await f.invoke();
  assert.equal(x.code,200);assert.equal(x.body.status,'invitation_created');
  assert.equal(x.body.providerInvitationId,f.input.programId+'~'+f.input.externalId);
  assert.equal(f.data.get(f.dispatch).receipt.providerInvitationId,x.body.providerInvitationId);
  assert.ok(!JSON.stringify(f.data.get(f.dispatch)).includes(f.input.email));
  assert.deepEqual(await f.invoke(),x);assert.equal(f.calls(),2);
});
test('wrong project blocked and no transport',async()=>{const f=fixture();assert.equal((await f.invoke(f.raw,'leadwise-services-rule')).code,404);assert.equal(f.calls(),0);});
test('tampered approval identity blocked',async()=>{const f=fixture();f.data.get(f.approval).externalId='other';assert.equal((await f.invoke()).code,409);assert.equal(f.calls(),0);});
test('malformed provider 201 durable review, no retry',async()=>{const f=fixture();const bad=async(url,opts)=>url.endsWith('/token')?syntheticTransport(url,opts):{status:201,json:async()=>({})};const x=await f.invoke(f.raw,'demo-intel',bad);assert.equal(x.body.status,'review_required');assert.equal(x.body.reason,'invalid_response');assert.deepEqual(await f.invoke(),x);assert.equal(f.calls(),2);});
test('synthetic identity gate excludes real emails',async()=>{const f=fixture({email:'person@example.com'});assert.equal((await f.invoke()).code,400);assert.equal(f.calls(),0);});
