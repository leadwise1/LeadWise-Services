import { NextRequest, NextResponse } from 'next/server';
import { admin } from '@/lib/firebase-admin';
import { authorizeIntel, intelProductionFlag } from '@/lib/intel/authorization';
import { verifyAcademyServiceIdentity } from '@/lib/intel/academy-production-auth';

export const runtime = 'nodejs';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});

// A nonce-only identity check. No learner data, writes, seat reservations or Coursera calls.
export async function POST(req:NextRequest){
  if(process.env.INTEL_ACADEMY_IDENTITY_PROBE_ENABLED!=='true'||!intelProductionFlag('INTEL_PRODUCTION_REPORT_ENABLED'))
    return reply({error:'Academy connection test disabled.'},404);
  const role=await authorizeIntel(req);
  if(role.status!==200)return reply({error:'Authorized administrator required.'},role.status);
  if(!role.canVerify)return reply({error:'Verifier access required.'},403);
  if(req.nextUrl.search||req.headers.get('content-length')&&req.headers.get('content-length')!=='0'||req.body)
    return reply({error:'Probe accepts no input.'},400);
  const jwt=req.headers.get('x-vercel-oidc-token')||'';
  if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jwt))return reply({error:'Service identity unavailable.'},503);
  try{
    return reply(await verifyAcademyServiceIdentity(admin.app().options.projectId||'',async()=>jwt));
  }catch{return reply({error:'Academy identity test failed.'},503);}
}
