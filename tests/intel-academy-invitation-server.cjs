// Local HTTP fixture runs the compiled Academy handler on real Firestore emulator.
const assert=require('node:assert/strict');
const http=require('node:http');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {handleInvitation,syntheticTransport,emulatorGate}=require('../integrations/leadwise-academy/functions/lib/invitation.js');
assert.ok(emulatorGate('demo-intel'));
initializeApp({projectId:'demo-intel'});
const db=getFirestore();
const bridgeMode=process.env.INTEL_ACADEMY_BRIDGE_PREVIEW==='true';
const bridgeDb=bridgeMode?getFirestore(initializeApp({projectId:'demo-academy'},'bridge-test')):null;
const {handleBridge,firestoreBridgeStore,demoBindings,demoCatalog}=require('../integrations/leadwise-academy/functions/lib/academy-bridge.js');
let oauth=0, invitations=0;
http.createServer(async(req,res)=>{
  const reply=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'private, no-store'});res.end(JSON.stringify(body));};
  if(req.url==='/stats'&&req.method==='GET')return reply(200,{oauth,invitations});
  if(bridgeMode&&req.url==='/previewAcademyBridge'&&req.method==='POST'){
    try{
      let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16384)return reply(413,{});}
      const transport=async(url,opts)=>{
        if(url.includes('/enrollmentReports?')){
          const payload=JSON.parse(raw).payload;
          const saved=(await bridgeDb.collection('academy_bridge_dispatches').doc(payload.dispatchId).get()).data();
          assert.ok(saved);const q=new URL(url).searchParams,b=saved.binding;
          assert.equal(q.get('externalId'),saved.externalId);assert.equal(q.get('programId'),b.programId);
          return {status:200,json:async()=>({elements:[{id:saved.externalId+'~'+b.contentType+'~'+b.contentId,externalId:saved.externalId,programId:b.programId,contentId:b.contentId,contentType:b.contentType,membershipState:'MEMBER',enrolledAt:saved.createdAt,isCompleted:true,completedAt:saved.createdAt,overallProgress:100,lastActivityAt:saved.createdAt}],paging:{total:1}})};
        }
        if(url.endsWith('/token'))oauth++;else invitations++;
        return syntheticTransport(url,opts);
      };
      const result=await handleBridge(raw,req.headers['x-intel-bridge-signature']||'',{projectId:'demo-academy',enabled:true,key:process.env.INTEL_ACADEMY_BRIDGE_KEY,lockKey:process.env.INTEL_ACADEMY_BRIDGE_LOCK_KEY,bindings:demoBindings,catalog:demoCatalog,programIds:demoBindings.map(b=>b.programId)},{store:firestoreBridgeStore(bridgeDb),transport});
      res.writeHead(result.code,{'Content-Type':'application/json','Cache-Control':'private, no-store',...(result.signature?{'x-intel-bridge-signature':result.signature}:{})});return res.end(result.raw||'');
    }catch{return reply(503,{error:'Synthetic bridge fixture stopped'});}
  }
  if(req.url!=='/previewCourseraInvitation'||req.method!=='POST')return reply(404,{});
  try{
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>4096)return reply(413,{});}
    const transport=async(url,opts)=>{
      if(url.endsWith('/token')){oauth++;if(JSON.parse(raw).email.startsWith('authfail-'))return {status:401,json:async()=>({})};}
      else {invitations++;if(JSON.parse(raw).email.startsWith('slow-'))await new Promise(r=>setTimeout(r,1500));}
      return syntheticTransport(url,opts);
    };
    const result=await handleInvitation(db,'demo-intel',raw,req.headers['x-intel-timestamp']||'',req.headers['x-intel-signature']||'',process.env.INTEL_V2_INVITATION_SECRET,transport);
    reply(result.code,result.body);
  }catch{reply(503,{error:'Synthetic fixture stopped'});}
}).listen(3190,'127.0.0.1');
