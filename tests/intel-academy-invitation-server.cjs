// Local HTTP fixture runs the compiled Academy handler on real Firestore emulator.
const assert=require('node:assert/strict');
const http=require('node:http');
const admin=require('firebase-admin');
const {handleInvitation,syntheticTransport,emulatorGate}=require('../integrations/leadwise-academy/functions/lib/invitation.js');
assert.ok(emulatorGate('demo-intel'));
admin.initializeApp({projectId:'demo-intel'});
const db=admin.firestore();
let oauth=0, invitations=0;
http.createServer(async(req,res)=>{
  const reply=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'private, no-store'});res.end(JSON.stringify(body));};
  if(req.url==='/stats'&&req.method==='GET')return reply(200,{oauth,invitations});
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
