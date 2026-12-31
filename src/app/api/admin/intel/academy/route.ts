import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { authorizeIntel, intelFlag } from '@/lib/intel/authorization';
import { academyActionSchema, bindAcademyAttempt, getAcademyLinkState, importAcademyBatch, reconcileNotificationReceipt } from '@/lib/intel/academy';
import { isEnrollmentKey } from '@/lib/intel/domain';
import { bridgeConfig } from '@/lib/intel/academy-bridge-client';
import { syncBridgeProgress } from '@/lib/intel/academy-bridge-progress';
import { IntelConflict } from '@/lib/intel/repository';

export const runtime='nodejs';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const enabled=()=>intelFlag('INTEL_V2_REPORT_ENABLED')&&intelFlag('INTEL_V2_ACADEMY_ENABLED');
export async function GET(req:NextRequest){
  if(!enabled())return reply({error:'Academy integration disabled.'},404);
  const role=await authorizeIntel(req);
  if(role.status!==200)return reply({error:'Authorized administrator required.'},role.status);
  if(!adminDb)return reply({error:'Service unavailable.'},503);
  const key=req.nextUrl.searchParams.get('enrollmentKey');
  if(!isEnrollmentKey(key))return reply({error:'Invalid enrollment.'},400);
  try{
    const state=await getAcademyLinkState(adminDb,key);
    let bridgeAvailable=false;
    if(role.canVerify&&state.linked&&intelFlag('INTEL_V2_ACADEMY_SYNC_ENABLED')){
      try{bridgeConfig();const approval=await adminDb.collection('intel_enrollments').doc(key).collection('invitation').doc('record').get();
        bridgeAvailable=approval.get('bridgeVersion')===1&&approval.get('status')==='invitation_created';
      }catch{/* Fail closed */}
    }
    return reply({...state,...(bridgeAvailable?{bridgeAvailable:true}:{})});
  }catch{return reply({error:'Enrollment unavailable.'},404);}
}
export async function POST(req:NextRequest){
  if(!enabled()||!intelFlag('INTEL_V2_ADMIN_WRITES'))return reply({error:'Academy integration writes disabled.'},404);
  const role=await authorizeIntel(req);
  if(role.status!==200)return reply({error:'Authorized administrator required.'},role.status);
  if(!role.canVerify)return reply({error:'Verifier access required.'},403);
  if(!adminDb)return reply({error:'Service unavailable.'},503);
  try{
    const raw=await req.text();
    if(raw.length>100_000)return reply({error:'Evidence import too large.'},413);
    const input=academyActionSchema.safeParse(JSON.parse(raw));
    if(!input.success)return reply({error:'Invalid synthetic Academy evidence.'},400);
    switch(input.data.kind){
      case 'bind':return reply(await bindAcademyAttempt(adminDb,role,input.data));
      case 'import':return reply(await importAcademyBatch(adminDb,role,input.data.batch));
      case 'outbox':return reply(await reconcileNotificationReceipt(adminDb,role,input.data.enrollmentKey));
      case 'bridge-progress':if(!intelFlag('INTEL_V2_ACADEMY_SYNC_ENABLED'))return reply({error:'Academy sync disabled.'},404);return reply(await syncBridgeProgress(adminDb,role,input.data.enrollmentKey,input.data.expectedRevision));
    }
  }catch(e){
    if(e instanceof IntelConflict)return reply({error:'Link or enrollment conflict. Review and reload.'},409);
    return reply({error:'Evidence request stopped. Reload before retrying; no invitation was sent.'},400);
  }
}
