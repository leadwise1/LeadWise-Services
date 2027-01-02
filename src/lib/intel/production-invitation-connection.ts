// Server-only connection. Production flags and independently verified WIF are
// required; nothing in request JSON can select the project or allocation.
import {createHmac} from 'node:crypto';
import {approvedReleaseScope} from './flags';
import {productionBridgeFederation} from '../../../integrations/leadwise-academy/functions/src/production-identity';
import {approvedBinding,reviewedRuntimeMappings,organizationId} from '../../../integrations/leadwise-academy/functions/src/verified-catalog';
import {makeMappedApproval,approvalDigest,validateMappedReceipt} from '../../../integrations/leadwise-academy/functions/src/production-bridge';
import {callMappedAcademy} from './academy-mapped-client';

// Fixed diagnostic booleans only: never return environment values or exception strings.
export function productionInvitationReadiness(project:string,env:NodeJS.ProcessEnv=process.env){
  const routeEnabled=env.VERCEL==='1'&&env.INTEL_PRODUCTION_INVITATION_ROUTE_ENABLED==='true';
  const releaseScopeApproved=approvedReleaseScope(env);
  let bridgeIdentityValid=false,allocationReviewed=false;
  try{productionBridgeFederation(project,env);bridgeIdentityValid=true;}catch{}
  try{reviewedRuntimeMappings(env);allocationReviewed=true;}catch{}
  const lockKeyValid=/^[A-Za-z0-9_-]{43,128}$/.test(env.INTEL_SERVICES_INVITATION_LOCK_KEY||'')&&!env.INTEL_SERVICES_INVITATION_LOCK_KEY?.startsWith('synthetic-test-');
  return {routeEnabled,releaseScopeApproved,bridgeIdentityValid,allocationReviewed,lockKeyValid,ready:routeEnabled&&releaseScopeApproved&&bridgeIdentityValid&&allocationReviewed&&lockKeyValid,liveInvitationsEnabled:env.INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED==='true'};
}
export function productionInvitationRoute(project:string,env:NodeJS.ProcessEnv=process.env){
  return productionInvitationReadiness(project,env).ready;
}
type ApprovalInput={enrollmentKey:string;dispatchId:string;courseKey:string;externalId:string;email:string;fullName:string;approvedAt:number};
type Expected={dispatchId:string;approvalDigest:string;programId:string;externalId:string};
export function productionInvitationConnection(project:string,workloadToken:()=>Promise<string>,env:NodeJS.ProcessEnv=process.env,transport:typeof fetch=fetch){
  if(!productionInvitationRoute(project,env))throw new Error('Production invitation route disabled');
  const {allocations,additionalMappings}=reviewedRuntimeMappings(env);
  const binding=(key:string)=>approvedBinding(key,allocations,additionalMappings);
  const call=async(operation:'dispatch'|'receipt',payload:unknown,expected:Expected)=>{
    const reply=await callMappedAcademy(project,operation,payload,workloadToken,transport,env);
    if(reply.code!==200)throw new Error('Provider review required');
    return validateMappedReceipt(reply.payload,expected);
  };
  return {
    version:2 as const,organizationId,
    dispatchEnabled:env.INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED==='true',
    binding,
    lock:(value:string)=>createHmac('sha256',env.INTEL_SERVICES_INVITATION_LOCK_KEY!).update(value).digest('hex'),
    prepare(input:ApprovalInput){const approval=makeMappedApproval(input,allocations,additionalMappings);return {raw:JSON.stringify(approval),digest:approvalDigest(approval)};},
    async dispatch(raw:string){const a=JSON.parse(raw);return call('dispatch',a,{dispatchId:a.dispatchId,approvalDigest:approvalDigest(a),programId:a.programId,externalId:a.externalId});},
    async history(input:ApprovalInput){
      const a=makeMappedApproval(input,allocations,additionalMappings);
      const result=await callMappedAcademy(project,'history',a,workloadToken,transport,env);
      const v=result.payload as Record<string,unknown>|undefined;
      if(result.code!==200||!v||v.dispatchId!==a.dispatchId||v.approvalDigest!==approvalDigest(a)||
        !['clear','pending_invitation','active_membership','past_membership','identity_conflict'].includes(String(v.history)))throw new Error('History review unavailable');
      return String(v.history);
    },
    async progress(expected:Pick<Expected,'dispatchId'|'approvalDigest'>){
      const result=await callMappedAcademy(project,'progress',expected,workloadToken,transport,env);
      if(result.code!==200)throw new Error('Learning evidence requires review');
      return result.payload;
    },
    receipt(expected:Expected){return call('receipt',{dispatchId:expected.dispatchId,approvalDigest:expected.approvalDigest},expected);}
  };
}
export type ProductionInvitationConnection=ReturnType<typeof productionInvitationConnection>;
