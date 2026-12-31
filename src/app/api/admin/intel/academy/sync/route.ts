// Isolated server-to-server adapter receiver. No forwarding of emails or secrets.
import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { intelFlag } from '@/lib/intel/authorization';
import { academyBatchSchema, importAcademyBatch } from '@/lib/intel/academy';
import { validSyntheticSecret, verifyAcademySignature } from '@/lib/intel/academy-signature';
export const runtime='nodejs';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export async function POST(req:NextRequest){
  if(!intelFlag('INTEL_V2_REPORT_ENABLED')||!intelFlag('INTEL_V2_ACADEMY_ENABLED')||!intelFlag('INTEL_V2_ADMIN_WRITES')||!intelFlag('INTEL_V2_ACADEMY_SYNC_ENABLED'))return reply({error:'Synthetic evidence receiver disabled.'},404);
  const secret=process.env.INTEL_V2_ACADEMY_SYNC_SECRET;
  if(!adminDb||!validSyntheticSecret(secret))return reply({error:'Synthetic receiver unavailable.'},503);
  try{
    const raw=await req.text();
    if(raw.length>100_000)return reply({error:'Evidence import too large.'},413);
    if(!verifyAcademySignature(raw,req.headers.get('x-intel-timestamp'),req.headers.get('x-intel-signature'),secret))return reply({error:'Invalid synthetic adapter signature.'},401);
    const batch=academyBatchSchema.safeParse(JSON.parse(raw));
    if(!batch.success)return reply({error:'Invalid synthetic Academy evidence.'},400);
    return reply(await importAcademyBatch(adminDb,{uid:'synthetic-academy-adapter',canVerify:true},batch.data));
  }catch{return reply({error:'Synthetic evidence request stopped. No message or invitation was sent.'},400);}
}
