import { NextRequest, NextResponse } from 'next/server';
import { admin } from '@/lib/firebase-admin';
import { authorizeIntel, intelProductionFlag } from '@/lib/intel/authorization';
import { verifyAcademyServiceIdentity } from '@/lib/intel/academy-production-auth';
import { productionInvitationReadiness } from '@/lib/intel/production-invitation-connection';

export const runtime = 'nodejs';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});

// Some production runtimes expose an empty ReadableStream for a bodyless POST.
// Inspect at most four chunks and reject as soon as any bytes are present.
async function noProbeInput(req:NextRequest){
  const length=req.headers.get('content-length');
  if(req.nextUrl.search||(length!==null&&length!=='0'))return false;
  if(!req.body)return true;
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  try{
    reader=req.body.getReader();
    for(let i=0;i<4;i++){
      const {done,value}=await reader.read();
      if(done)return true;
      if(!(value instanceof Uint8Array)||value.byteLength!==0)return false;
    }
    return false;
  }catch{return false;}
  finally{if(reader){void reader.cancel().catch(()=>{});reader.releaseLock();}}
}

// A nonce-only identity check. No learner data, writes, seat reservations or Coursera calls.
export async function POST(req:NextRequest){
  if(process.env.INTEL_ACADEMY_IDENTITY_PROBE_ENABLED!=='true'||!intelProductionFlag('INTEL_PRODUCTION_REPORT_ENABLED'))
    return reply({error:'Academy connection test disabled.'},404);
  const role=await authorizeIntel(req);
  if(role.status!==200)return reply({error:'Authorized administrator required.'},role.status);
  if(!role.canVerify)return reply({error:'Verifier access required.'},403);
  if(!await noProbeInput(req))
    return reply({error:'Probe accepts no input.'},400);
  const jwt=req.headers.get('x-vercel-oidc-token')||'';
  if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jwt))return reply({error:'Service identity unavailable.'},503);
  let stage='configuration',upstreamStatus:number|undefined;
  const transport:typeof fetch=async(input,init)=>{
    const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    stage=url==='https://sts.googleapis.com/v1/token'?'federation':
      url.startsWith('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/')?'identity-token':'academy';
    upstreamStatus=undefined;
    const response=await fetch(input,init);upstreamStatus=response.status;return response;
  };
  try{
    const project=admin.app().options.projectId||'';
    const identity=await verifyAcademyServiceIdentity(project,async()=>jwt,transport);
    return reply({...identity,invitationReadiness:productionInvitationReadiness(project)});
  }catch{return reply({error:'Academy identity test failed.',stage,...(upstreamStatus!==undefined?{upstreamStatus}:{})},503);}
}
