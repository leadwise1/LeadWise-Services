const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm');
function fixture({enabled=true,report=true,role={status:200,canVerify:true},failure=false,upstream}={}){
 const calls=[],exports={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/app/api/admin/intel/academy/probe/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
 exports,Uint8Array,URL,fetch:async()=>({status:upstream?.status??200}),process:{env:{INTEL_ACADEMY_IDENTITY_PROBE_ENABLED:String(enabled)}},require:name=>{
  if(name==='next/server')return {NextResponse:{json:(data,opts)=>({data,...opts})}};
  if(name==='@/lib/firebase-admin')return {admin:{app:()=>({options:{projectId:'leadwise-services-rule'}})}};
  if(name==='@/lib/intel/authorization')return {authorizeIntel:async()=>role,intelProductionFlag:()=>report};
  if(name==='@/lib/intel/production-invitation-connection')return {productionInvitationReadiness:()=>({routeEnabled:true,releaseScopeApproved:true,bridgeIdentityValid:true,allocationReviewed:true,lockKeyValid:false,ready:false,liveInvitationsEnabled:false})};
  if(name==='@/lib/intel/academy-production-auth')return {verifyAcademyServiceIdentity:async(project,token,transport)=>{calls.push([project,await token()]);if(upstream)await transport(upstream.url);if(failure)throw Error('secret token');return {authenticated:true,academyProject:'leadwise-foundation-academy'};}};
  throw Error('Unexpected dependency '+name);
 }});
 const req=(patch={})=>({nextUrl:{search:''},headers:new Headers({'x-vercel-oidc-token':'synthetic.token.fixture'}),body:null,...patch});
 return {post:exports.POST,calls,req};
}
test('probe fails closed before contacting identity service when disabled or unauthorized',async()=>{
 for(const [config,status] of [[{enabled:false},404],[{report:false},404],[{role:{status:401}},401],[{role:{status:403}},403],[{role:{status:200,canVerify:false}},403]]){
 const f=fixture(config);assert.equal((await f.post(f.req())).status,status);assert.equal(f.calls.length,0);
 }
});
test('probe rejects payload, query and absent workload token; successful response contains no credentials',async()=>{
 const f=fixture();
 for(const patch of [{body:{}},{nextUrl:{search:'?email=synthetic'}},{headers:new Headers({'content-length':'1'})}])assert.equal((await f.post(f.req(patch))).status,400);
 assert.equal((await f.post(f.req({headers:new Headers()}))).status,503);assert.equal(f.calls.length,0);
 const r=await f.post(f.req());assert.equal(r.status,200);assert.equal(r.headers['Cache-Control'],'private, no-store');
 assert.equal(r.data.authenticated,true);assert.equal(r.data.invitationReadiness.lockKeyValid,false);assert.equal(r.data.invitationReadiness.liveInvitationsEnabled,false);assert.equal(JSON.stringify(r).includes('synthetic.token.fixture'),false);assert.equal(f.calls.length,1);
});
test('provider failures reveal no token or details',async()=>{
 const f=fixture({failure:true});const r=await f.post(f.req());assert.equal(r.status,503);assert.equal(r.data.error,'Academy identity test failed.');
});

test('production-style bodyless POST accepts empty streams, including explicit zero length',async()=>{
 const f=fixture();
 for(const headers of [new Headers({'x-vercel-oidc-token':'synthetic.token.fixture'}),new Headers({'content-length':'0','x-vercel-oidc-token':'synthetic.token.fixture'})]){
  const body=new Request('https://synthetic.invalid/probe',{method:'POST',body:''}).body;
  assert.ok(body);
  assert.equal((await f.post(f.req({body,headers}))).status,200);
 }
 assert.equal(f.calls.length,2);
});
test('nonempty and failing streams remain rejected, even with zero or absent content-length',async()=>{
 const f=fixture();
 for(const headers of [new Headers({'x-vercel-oidc-token':'synthetic.token.fixture'}),new Headers({'content-length':'0','x-vercel-oidc-token':'synthetic.token.fixture'})]){
  const body=new Request('https://synthetic.invalid/probe',{method:'POST',body:'{}'}).body;
  assert.equal((await f.post(f.req({body,headers}))).status,400);
 }
 const body=new ReadableStream({start(c){c.error(new Error('bad stream'));}});
 assert.equal((await f.post(f.req({body}))).status,400);
 assert.equal(f.calls.length,0);
});
test('failure diagnostics expose only fixed stage and HTTP code to an authorized verifier',async()=>{
 for(const [url,stage,status] of [['https://sts.googleapis.com/v1/token','federation',400],['https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/synthetic:generateIdToken','identity-token',403],['https://academyidentityprobe-synthetic.a.run.app','academy',403]]){
  const f=fixture({failure:true,upstream:{url,status}}),r=await f.post(f.req());
  assert.equal(r.status,503);assert.equal(r.data.stage,stage);assert.equal(r.data.upstreamStatus,status);
  assert.equal(JSON.stringify(r).includes('secret token'),false);assert.equal(JSON.stringify(r).includes(url),false);
 }
});
