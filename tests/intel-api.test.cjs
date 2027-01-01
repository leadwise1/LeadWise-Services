const {test,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const reportId='enr_'+crypto.randomUUID(), key=crypto.randomUUID();
let enabled=true, role={status:200,uid:'ADMIN',canVerify:true}, writes=[],queries=[];
const domain={ isEnrollmentKey:x=>x===key, isReportingId:x=>x===reportId,
  incomeBands:['0-25k','25-50k','50-75k','75k+','unknown'], outcomeTypes:['hired','still_seeking'], safeProjection:(row,id)=>({enrollmentId:id,zipCode:row.zipCode,incomeBracket:'0-25k',baselineEmploymentStatus:'unemployed',program:'Google Cybersecurity',learningStatus:'not_confirmed',employmentOutcome:{type:'not_assessed',verificationStatus:'not_assessed'}}) };
function dbCollection(name){
  return {orderBy(){return this},limit(){return this},startAfter(){return this},get:async()=>{queries.push(name);return {docs:[{id:reportId,data:()=>({zipCode:'12345',email:'DO_NOT_LEAK'})}]}}};
}
function load(){
 const exports={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/app/api/admin/intel/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
 exports, require:name=>{
  if(name==='next/server') return {NextResponse:{json:(data,opts)=>({data,...opts})}};
  if(name==='@/lib/firebase-admin')return {admin:{firestore:{FieldPath:{documentId:()=>''}}},adminDb:{collection:dbCollection}};
  if(name==='@/lib/intel/authorization')return {authorizeIntel:async()=>role,intelFlag:()=>enabled,intelReleaseFlag:()=>enabled,intelProductionFlag:()=>false,intelProspectiveCutover:()=>null};
  if(name==='@/lib/intel/production-invitation-connection')return {productionInvitationRoute:()=>false};
  if(name==='@/lib/intel/domain')return domain;
  if(name==='@/lib/intel/repository')return {applyAdminAction:async(db,actor,action)=>{writes.push({actor,action});return {revision:1}}, IntelConflict:class extends Error{}};
  return require(name);
 }});
 return exports;
}
const api=load(), get=(view)=>({nextUrl:{searchParams:new URLSearchParams({view})}}), post=body=>({json:async()=>body});
const action={kind:'note',enrollmentKey:key,clientActionId:crypto.randomUUID(),expectedRevision:0,occurredOn:'2026-10-20',noteText:'synthetic'};
beforeEach(()=>{enabled=true;role={status:200,uid:'ADMIN',canVerify:true};writes=[];queries=[]});
test('disabled and unauthorized requests cannot query report or private views, or write',async()=>{
 enabled=false;assert.equal((await api.GET(get('report'))).status,404);assert.equal((await api.POST(post(action))).status,404);
 enabled=true;for(const status of [401,403]){role={status}; assert.equal((await api.GET(get('private'))).status,status);assert.equal((await api.POST(post(action))).status,status);}
 assert.equal(queries.length,0);assert.equal(writes.length,0);
});
test('report only reads safe projection collection and uses no-store',async()=>{
 const result=await api.GET(get('report'));assert.equal(result.status,200);assert.deepEqual(queries,['intel_reporting_v2']);
 assert.equal(JSON.stringify(result).includes('DO_NOT_LEAK'),false);assert.equal(result.headers['Cache-Control'],'private, no-store');
});
test('reject client-author spoof and non-verifier status mutation',async()=>{
 assert.equal((await api.POST(post({...action,authorUid:'SPOOF'}))).status,400);
 role.canVerify=false;
 assert.equal((await api.POST(post({kind:'status',enrollmentKey:key,clientActionId:crypto.randomUUID(),expectedRevision:0,evidence:{dimension:'enrollment',value:'confirmed',observedAt:'2026-10-20T00:00:00Z',evidenceRef:'X'}}))).status,403);
 assert.equal(writes.length,0);
 const response=await api.POST(post(action)); assert.equal(response.status,200);assert.equal(writes[0].actor.uid,'ADMIN');
});
