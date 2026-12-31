// Server-only demo bridge client. A production OIDC/IAM transport is not enabled.
import { makeRequest,readReply,signBridge,demoKey,digest,object,type Operation } from '../../../integrations/leadwise-academy/functions/src/bridge-protocol';
import { intelMode } from './flags';
export function bridgeConfig(env:NodeJS.ProcessEnv=process.env){
  const url=env.INTEL_ACADEMY_BRIDGE_URL||'',key=env.INTEL_ACADEMY_BRIDGE_KEY;
  if(env.INTEL_ACADEMY_BRIDGE_PREVIEW!=='true'||!intelMode('INTEL_V2_INVITATIONS_ENABLED','demo-intel',env)||!demoKey(key)||
    !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/previewAcademyBridge$/.test(url))throw new Error('Academy bridge is disabled');
  return {url,key};
}
export async function callBridge(operation:Operation,payload:unknown,config:ReturnType<typeof bridgeConfig>,transport:typeof fetch=fetch){
  // Guard again for injected configs; never permit an external URL.
  if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/previewAcademyBridge$/.test(config.url)||!demoKey(config.key))throw new Error('Local bridge only');
  const raw=makeRequest(operation,payload);
  const response=await transport(config.url,{method:'POST',headers:{'Content-Type':'application/json','x-intel-bridge-signature':signBridge(raw,config.key,'request')},body:raw,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(40000)});
  const body=await response.text();
  const reply=readReply(body,response.headers.get('x-intel-bridge-signature')||'',config.key,raw);
  if(reply.code!==response.status)throw new Error('Bridge HTTP correlation failed');
  return reply;
}
export function validateBridgeReceipt(payload:unknown,expected:{dispatchId:string;approvalDigest:string;programId:string;externalId:string}){
  const v=object(payload),r=object(v?.receipt);
  if(!v||!r||v.dispatchId!==expected.dispatchId||v.approvalDigest!==expected.approvalDigest||v.status!==r.status)throw new Error('Receipt correlation failed');
  if(r.status==='invitation_created'&&r.stage==='invitation'&&r.httpStatus===201&&r.providerInvitationId===expected.programId+'~'+expected.externalId)
    return {status:'invitation_created' as const,stage:'invitation' as const,httpStatus:201,providerInvitationId:expected.programId+'~'+expected.externalId};
  if(r.status==='not_sent'&&r.stage==='authentication')return {status:'not_sent' as const,stage:'authentication' as const};
  if(r.status!=='review_required')throw new Error('Invalid receipt state');
  const reason=typeof r.reason==='string'&&['duplicate','permission','invalid_response','uncertain'].includes(r.reason)?r.reason as 'duplicate'|'permission'|'invalid_response'|'uncertain':undefined;
  return {status:'review_required' as const,stage:'invitation' as const,...(reason?{reason}:{}),...(typeof r.httpStatus==='number'&&Number.isInteger(r.httpStatus)&&r.httpStatus>=100&&r.httpStatus<=599?{httpStatus:r.httpStatus}:{})};
}
export async function bridgeDispatch(raw:string){
  const payload=JSON.parse(raw),config=bridgeConfig();
  const reply=await callBridge('dispatch',payload,config);
  if(reply.code!==200)return {status:'review_required' as const};
  const receipt=validateBridgeReceipt(reply.payload,{dispatchId:payload.dispatchId,approvalDigest:digest(raw),programId:payload.programId,externalId:payload.externalId});
  // Keep provider receipt details private, not in the report projection.
  return receipt;
}
export async function bridgeReceipt(expected:{dispatchId:string;approvalDigest:string;programId:string;externalId:string}){
  const reply=await callBridge('receipt',{dispatchId:expected.dispatchId,approvalDigest:expected.approvalDigest},bridgeConfig());
  if(reply.code!==200)throw new Error('No verified Academy receipt');
  return validateBridgeReceipt(reply.payload,expected);
}
