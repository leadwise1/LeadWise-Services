// Emulator-only Academy endpoint. No live transport is provided or imported.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { createInvitation, type Receipt, type Transport } from './coursera-contract';
export type { Receipt, Transport } from './coursera-contract';

export const invitationPath = '/previewCourseraInvitation';
export function invitationSignature(raw:string, timestamp:string, secret:string) {
  return 'v1='+createHmac('sha256',secret).update('POST\n'+invitationPath+'\n'+timestamp+'\n'+raw).digest('hex');
}
export type Input = { enrollmentKey:string; dispatchId:string; organizationId:string; programId:string; externalId:string; email:string; fullName:string; approved:true };
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const programs=['synthetic-data-path-v1','synthetic-security-path-v1','synthetic-ai-path-v1'];
export function emulatorGate(project:string|undefined,env=process.env){
  return project==='demo-intel'&&env.INTEL_V2_EXPECTED_PROJECT_ID===project&&env.INTEL_V2_INVITATIONS_ENABLED==='true'&&
    /^(127\.0\.0\.1|localhost):\d+$/.test(env.FIRESTORE_EMULATOR_HOST||'')&&
    /^(127\.0\.0\.1|localhost):\d+$/.test(env.FIREBASE_AUTH_EMULATOR_HOST||'');
}
function parseInput(raw:string):Input|null {
  try {
    const b=JSON.parse(raw);
    if(!b||Object.keys(b).sort().join(',')!=='approved,dispatchId,email,enrollmentKey,externalId,fullName,organizationId,programId')return null;
    if(b.approved!==true||!uuid.test(b.enrollmentKey)||!uuid.test(b.dispatchId)||(typeof b.externalId!=='string'||!b.externalId.startsWith('synthetic-learner-')||!uuid.test(b.externalId.slice('synthetic-learner-'.length)))||
      b.organizationId!=='synthetic-org'||!programs.includes(b.programId)||
      !/^[a-z0-9._+-]{1,100}@(?:synthetic\.invalid|example\.invalid)$/.test(b.email)||
      !/^Synthetic [A-Za-z ]{1,80}$/.test(b.fullName))return null;
    return b;
  }catch{return null;}
}
export async function previewInvitation(input:Input,transport:Transport):Promise<Receipt>{
  return createInvitation({organizationId:input.organizationId,programId:input.programId},
    {externalId:input.externalId,fullName:input.fullName,email:input.email},
    {clientId:'synthetic-client',clientSecret:'synthetic-secret'},transport);
}
export async function handleInvitation(db:Firestore,project:string,raw:string,timestamp:string,signature:string,secret:string|undefined,transport:Transport){
  if(!emulatorGate(project))return {code:404,body:{error:'Preview disabled'}};
  if(!secret||!/^synthetic-test-[A-Za-z0-9_-]{32,128}$/.test(secret)||raw.length>4096||!/^\d{13}$/.test(timestamp)||Math.abs(Date.now()-Number(timestamp))>300000||!/^v1=[a-f0-9]{64}$/.test(signature)||!timingSafeEqual(Buffer.from(signature),Buffer.from(invitationSignature(raw,timestamp,secret))))return {code:401,body:{error:'Invalid signature'}};
  const input=parseInput(raw);if(!input)return {code:400,body:{error:'Synthetic approved input required'}};
  const digest=createHash('sha256').update(raw).digest('hex');
  const ref=db.collection('intel_academy_invitation_dispatches').doc(input.dispatchId);
  const approval=db.collection('intel_enrollments').doc(input.enrollmentKey).collection('invitation').doc('record');
  const claim=await db.runTransaction(async tx=>{
    const [prior,approved]=await Promise.all([tx.get(ref),tx.get(approval)]);
    if(prior.exists){
      if(prior.get('digest')!==digest)return {kind:'conflict'} as const;
      return {kind:'existing',receipt:prior.get('receipt') as Receipt|undefined} as const;
    }
    if(approved.get('dispatchId')!==input.dispatchId||approved.get('digest')!==digest||approved.get('status')!=='sending'||approved.get('externalId')!==input.externalId||approved.get('providerProgramId')!==input.programId||!approved.get('approvedBy'))return {kind:'conflict'} as const;
    tx.create(ref,{digest,enrollmentKey:input.enrollmentKey,status:'sending',createdAt:new Date().toISOString()});
    return {kind:'claimed'} as const;
  });
  if(claim.kind==='conflict')return {code:409,body:{error:'Approval or request conflict'}};
  if(claim.kind==='existing')return claim.receipt?{code:200,body:claim.receipt}:{code:409,body:{error:'Dispatch in progress; review required'}};
  const receipt=await previewInvitation(input,transport);
  await ref.update({status:receipt.status,receipt,finishedAt:new Date().toISOString()});
  return {code:200,body:receipt};
}
// No network calls. Fixture scenario is selected solely by synthetic email prefix.
export const syntheticTransport:Transport=async(url,init)=>{
  if(init.method!=='POST')throw new Error('Unexpected method');
  if(url==='https://api.coursera.com/oauth2/client_credentials/token')return {status:200,json:async()=>({access_token:'synthetic-token'})};
  if(!/^https:\/\/api\.coursera\.com\/ent\/api\/businesses\.v1\/synthetic-org\/programs\/synthetic-[a-z-0-9]+\/invitations$/.test(url))throw new Error('Unexpected route');
  const body=JSON.parse(String(init.body));
  if(body.email.startsWith('timeout-'))throw new Error('Synthetic ambiguous timeout');
  if(body.email.startsWith('conflict-'))return {status:409,json:async()=>({})};
  const parts=url.split('/'),programId=parts[parts.length-2];
  return {status:201,json:async()=>({id:programId+'~'+body.externalId,programId,externalId:body.externalId,fullName:body.fullName,email:body.email})};
};
