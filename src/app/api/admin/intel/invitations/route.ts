import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminAuth, admin } from '@/lib/firebase-admin';
import { authorizeIntel, intelFlag, intelProductionFlag } from '@/lib/intel/authorization';
import { isEnrollmentKey } from '@/lib/intel/domain';
import { applyInvitation, invitationActionSchema, invitationState } from '@/lib/intel/invitations';
import { productionInvitationConnection,productionInvitationRoute } from '@/lib/intel/production-invitation-connection';
import { IntelConflict } from '@/lib/intel/repository';
export const runtime='nodejs';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const previewEnabled=()=>intelFlag('INTEL_V2_REPORT_ENABLED')&&intelFlag('INTEL_V2_ACADEMY_ENABLED')&&intelFlag('INTEL_V2_INVITATIONS_ENABLED');
const liveProject=()=>admin.apps.length?admin.app().options.projectId||'':'';
const productionEnabled=()=>intelProductionFlag('INTEL_PRODUCTION_REPORT_ENABLED')&&productionInvitationRoute(liveProject());
// Vercel supplies this workload token per request. Google STS independently
// verifies its signature, exact provider audience and configured project/team.
const connection=(req:NextRequest)=>productionEnabled()?productionInvitationConnection(liveProject(),async()=>req.headers.get('x-vercel-oidc-token')||''):undefined;
export async function GET(req:NextRequest){
  if(!previewEnabled()&&!productionEnabled())return reply({error:'Invitation preview disabled.'},404);
  const role=await authorizeIntel(req);if(role.status!==200)return reply({error:'Authorized administrator required.'},role.status);
  const key=req.nextUrl.searchParams.get('enrollmentKey');
  if(!adminDb)return reply({error:'Service unavailable.'},503);
  if(!isEnrollmentKey(key))return reply({error:'Invalid enrollment.'},400);
  try{return reply(await invitationState(adminDb,key,connection(req)));}catch{return reply({error:'Enrollment unavailable.'},404);}
}
export async function POST(req:NextRequest){
  if(!(previewEnabled()&&intelFlag('INTEL_V2_ADMIN_WRITES'))&&!(productionEnabled()&&intelProductionFlag('INTEL_PRODUCTION_ADMIN_WRITES')))return reply({error:'Invitation writes disabled.'},404);
  const role=await authorizeIntel(req);if(role.status!==200)return reply({error:'Authorized administrator required.'},role.status);
  if(!role.canVerify)return reply({error:'Verifier access required.'},403);
  if(!adminDb||!adminAuth)return reply({error:'Service unavailable.'},503);
  try{
    const raw=await req.text();if(raw.length>4096)return reply({error:'Request too large.'},413);
    const parsed=invitationActionSchema.safeParse(JSON.parse(raw));if(!parsed.success)return reply({error:'Invalid approval or manual evidence.'},400);
    const mapped=connection(req);
    if(mapped&&parsed.data.kind==='approve'&&!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(req.headers.get('x-vercel-oidc-token')||''))return reply({error:'Service identity unavailable.'},503);
    return reply(await applyInvitation(adminDb,adminAuth,role,parsed.data,mapped));
  }catch(e){return reply({error:'Request stopped. Reload and review the invitation record before taking action; no automatic resend.'},e instanceof IntelConflict?409:503);}
}
