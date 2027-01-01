import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminDb, admin } from '@/lib/firebase-admin';
import { authorizeIntel, intelFlag, intelProductionFlag } from '@/lib/intel/authorization';
import { academyActionSchema, bindAcademyAttempt, getAcademyLinkState, importAcademyBatch, reconcileNotificationReceipt } from '@/lib/intel/academy';
import { isEnrollmentKey } from '@/lib/intel/domain';
import { bridgeConfig } from '@/lib/intel/academy-bridge-client';
import { syncBridgeProgress } from '@/lib/intel/academy-bridge-progress';
import { IntelConflict } from '@/lib/intel/repository';

import { productionInvitationRoute, productionInvitationConnection } from '@/lib/intel/production-invitation-connection';
import { productionProgressAction, productionProgressState, syncProductionProgress } from '@/lib/intel/production-progress';
export const runtime='nodejs';
const project=()=>admin.apps.length?admin.app().options.projectId||'':'';
const live=()=>intelProductionFlag('INTEL_PRODUCTION_REPORT_ENABLED')&&intelProductionFlag('INTEL_PRODUCTION_ACADEMY_PROGRESS_ENABLED')&&productionInvitationRoute(project());
const connection=(req:NextRequest)=>productionInvitationConnection(project(),async()=>req.headers.get('x-vercel-oidc-token')||'');
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const enabled=()=>intelFlag('INTEL_V2_REPORT_ENABLED')&&intelFlag('INTEL_V2_ACADEMY_ENABLED');
export async function GET(req:NextRequest){
  if(!enabled()&&!live())return reply({error:'Academy integration disabled.'},404);
  const role=await authorizeIntel(req);
  if(role.status!==200)return reply({error:'Authorized administrator required.'},role.status);
  if(!adminDb)return reply({error:'Service unavailable.'},503);
  const key=req.nextUrl.searchParams.get('enrollmentKey');
  if(!isEnrollmentKey(key))return reply({error:'Invalid enrollment.'},400);
  try{
    if(live()){
      const state=await productionProgressState(adminDb,key,connection(req));
      return reply({...state,bridgeAvailable:state.bridgeAvailable&&role.canVerify&&process.env.INTEL_ACADEMY_LIVE_PROGRESS_ENABLED==='true'});
    }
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
  if(!(enabled()&&intelFlag('INTEL_V2_ADMIN_WRITES'))&&!(live()&&intelProductionFlag('INTEL_PRODUCTION_ADMIN_WRITES')))return reply({error:'Academy integration writes disabled.'},404);
  const role=await authorizeIntel(req);
  if(role.status!==200)return reply({error:'Authorized administrator required.'},role.status);
  if(!role.canVerify)return reply({error:'Verifier access required.'},403);
  if(!adminDb)return reply({error:'Service unavailable.'},503);
  try{
    const raw=await req.text();
    if(raw.length>100_000)return reply({error:'Evidence import too large.'},413);
    if(live()){
      const body=JSON.parse(raw);
      const outbox=z.object({kind:z.literal('outbox'),enrollmentKey:z.string().uuid()}).strict().safeParse(body);
      if(outbox.success)return reply(await reconcileNotificationReceipt(adminDb,role,outbox.data.enrollmentKey));
      const input=productionProgressAction.safeParse(body);
      if(!input.success)return reply({error:'Invalid progress request.'},400);
      if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(req.headers.get('x-vercel-oidc-token')||''))return reply({error:'Service identity unavailable.'},503);
      return reply(await syncProductionProgress(adminDb,role,input.data.enrollmentKey,input.data.expectedRevision,connection(req)));
    }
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
