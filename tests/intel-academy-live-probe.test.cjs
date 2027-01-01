const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm');
function fixture({enabled=true,report=true,role={status:200,canVerify:true},failure=false}={}){
 const calls=[],exports={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/app/api/admin/intel/academy/probe/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
 exports,process:{env:{INTEL_ACADEMY_IDENTITY_PROBE_ENABLED:String(enabled)}},require:name=>{
  if(name==='next/server')return {NextResponse:{json:(data,opts)=>({data,...opts})}};
  if(name==='@/lib/firebase-admin')return {admin:{app:()=>({options:{projectId:'leadwise-services-rule'}})}};
  if(name==='@/lib/intel/authorization')return {authorizeIntel:async()=>role,intelProductionFlag:()=>report};
  if(name==='@/lib/intel/academy-production-auth')return {verifyAcademyServiceIdentity:async(project,token)=>{calls.push([project,await token()]);if(failure)throw Error('secret token');return {authenticated:true,academyProject:'leadwise-foundation-academy'};}};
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
 assert.equal(r.data.authenticated,true);assert.equal(JSON.stringify(r).includes('synthetic.token.fixture'),false);assert.equal(f.calls.length,1);
});
test('provider failures reveal no token or details',async()=>{
 const f=fixture({failure:true});const r=await f.post(f.req());assert.equal(r.status,503);assert.equal(r.data.error,'Academy identity test failed.');
});
