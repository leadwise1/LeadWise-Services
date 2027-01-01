// Private production bridge candidate; all real operations are gated.
// All I/O is injected; no access until explicit scoped production config and OIDC.
import {createHmac,randomUUID} from 'node:crypto';
import {digest,uuid,digestValid,object} from './bridge-protocol';
import {organizationId,approvedBinding,verifiedProgram,type Allocations,type AdditionalMapping} from './verified-catalog';
import {createInvitationWithToken,getToken,getMappedLearningEvidence,validateCatalogBindings,type CatalogRecord,type CatalogBinding,type Credentials,type Transport,type Receipt} from './coursera-contract';
import {academyProject,productionBridgeIdentity,verifyGoogleIdentity,mintIdentityToken,type FederationConfig} from './production-identity';
import {checkProgramHistory} from './production-history';
import type {BridgeStore,RecordState} from './academy-bridge';

const exact=(o:Record<string,unknown>,keys:string)=>Object.keys(o).sort().join(',')===keys;
const keyValid=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{43,128}$/.test(v)&&!v.startsWith('synthetic-test-');
const learnerId=(v:unknown):v is string=>typeof v==='string'&&v.startsWith('leadwise-learner-')&&uuid(v.slice('leadwise-learner-'.length));
const name=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const mail=(v:unknown):v is string=>typeof v==='string'&&v.length<=254&&v===v.trim().toLowerCase()&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const sameBinding=(a:CatalogBinding,b:CatalogBinding)=>a.courseKey===b.courseKey&&a.organizationId===b.organizationId&&a.programId===b.programId&&a.contentId===b.contentId&&a.contentType===b.contentType&&a.contractId===b.contractId;
type Approval={enrollmentKey:string;dispatchId:string;courseKey:string;organizationId:string;programId:string;contentId:string;contentType:string;contractId?:string;externalId:string;email:string;fullName:string;approved:true;approvedAt:number};
export type Operation='dispatch'|'receipt'|'progress'|'history';
type Envelope={version:2;operation:Operation;requestId:string;issuedAt:number;payload:unknown};
export type Config={projectId:string;env:NodeJS.ProcessEnv;allocations:Allocations;additionalMappings?:readonly AdditionalMapping[];catalog:CatalogRecord[];programIds:string[];lockKey:string};
type Dependencies={store:BridgeStore;reserveSeat:(dispatchId:string,approvalDigest:string)=>Promise<boolean>;credentials:()=>Credentials;providerTransport:Transport;identityTransport:typeof fetch;now?:()=>number;loadCatalog?: (binding:CatalogBinding)=>Promise<{catalog:CatalogRecord[];programIds:string[]}>};
export function makeProductionRequest(operation:Operation,payload:unknown,now=Date.now()){
  return JSON.stringify({version:2,operation,requestId:randomUUID(),issuedAt:now,payload});
}
function parseRequest(raw:string,now:number):Envelope{
  if(Buffer.byteLength(raw)>16384)throw new Error('Invalid size');
  const r=object(JSON.parse(raw));
  if(!r||!exact(r,'issuedAt,operation,payload,requestId,version')||r.version!==2||!['dispatch','receipt','progress','history'].includes(String(r.operation))||
    !uuid(r.requestId)||typeof r.issuedAt!=='number'||!Number.isSafeInteger(r.issuedAt)||Math.abs(now-r.issuedAt)>300000)throw new Error('Invalid request');
  return r as Envelope;
}
function readApproval(payload:unknown,now:number):Approval{
  const d=object(payload);
  if(!d||!exact(d,Object.prototype.hasOwnProperty.call(d,'contractId')?
    'approved,approvedAt,contentId,contentType,contractId,courseKey,dispatchId,email,enrollmentKey,externalId,fullName,organizationId,programId':
    'approved,approvedAt,contentId,contentType,courseKey,dispatchId,email,enrollmentKey,externalId,fullName,organizationId,programId')||
    (Object.prototype.hasOwnProperty.call(d,'contractId')&&(typeof d.contractId!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(d.contractId)))||
    d.approved!==true||typeof d.approvedAt!=='number'||!Number.isSafeInteger(d.approvedAt)||Math.abs(now-d.approvedAt)>300000||
    !uuid(d.dispatchId)||!uuid(d.enrollmentKey)||!learnerId(d.externalId)||!mail(d.email)||!name(d.fullName)||d.organizationId!==organizationId)throw new Error('Invalid approval');
  return d as Approval;
}
// Canonical digest insensitive to JSON key order, shared with the Services caller.
export function approvalDigest(value:Approval){
  return digest(JSON.stringify([value.enrollmentKey,value.dispatchId,value.courseKey,value.organizationId,value.programId,value.contentId,value.contentType,value.contractId,value.externalId,value.email,value.fullName,value.approved,value.approvedAt]));
}
// Pure construction from server-resolved identity, exact reviewed mapping and allocation.
export function makeMappedApproval(input:Pick<Approval,'enrollmentKey'|'dispatchId'|'courseKey'|'externalId'|'email'|'fullName'|'approvedAt'>,allocations:Config['allocations'],additionalMappings:Config['additionalMappings']=[]){
  const binding=approvedBinding(input.courseKey,allocations,additionalMappings);
  return readApproval({...input,...binding,approved:true},input.approvedAt);
}
const view=(r:RecordState)=>({dispatchId:r.dispatchId,approvalDigest:r.approvalDigest,status:r.status,...(r.receipt?{receipt:r.receipt}:{})});
const lookup=(v:unknown)=>{
  const o=object(v);
  if(!o||!exact(o,'approvalDigest,dispatchId')||!uuid(o.dispatchId)||!digestValid(o.approvalDigest))throw new Error('Invalid lookup');
  return {dispatchId:o.dispatchId,approvalDigest:o.approvalDigest};
};
async function currentBinding(key:string,c:Config,deps:Dependencies){
  const binding=approvedBinding(key,c.allocations,c.additionalMappings);
  // Check actual server-owned snapshot before any provider request: no title inference.
  const snapshot=deps.loadCatalog?await deps.loadCatalog(binding):c;
  validateCatalogBindings([binding],snapshot.catalog,snapshot.programIds,organizationId);
  return binding;
}
export async function handleProductionBridge(raw:string,authorization:string,config:Config,deps:Dependencies){
  const clock=deps.now||Date.now;
  let identity;
  try{
    identity=productionBridgeIdentity(config.projectId,'academy',config.env);
    if(!keyValid(config.lockKey))throw new Error('Lock key required');
  }catch{return {code:404,body:{error:'Bridge disabled'}};}
  if(Buffer.byteLength(raw)>16384)return {code:400,body:{error:'Invalid request'}};
  try{await verifyGoogleIdentity(authorization,identity,deps.identityTransport,clock());}catch{return {code:403,body:{error:'Not authorized'}};}
  let req:Envelope;
  try{req=parseRequest(raw,clock());}catch{return {code:400,body:{error:'Invalid request'}};}
  const reply=(code:number,payload:unknown)=>({code,body:{version:2,academyProject,operation:req.operation,requestId:req.requestId,requestHash:digest(raw),code,payload}});
  try{
    if(req.operation==='history'){
      if(config.env.INTEL_ACADEMY_LIVE_HISTORY_ENABLED!=='true')return reply(409,{error:'History review disabled'});
      const d=readApproval(req.payload,clock()),binding=await currentBinding(d.courseKey,config,deps);
      if(!sameBinding(binding,d as CatalogBinding))return reply(400,{error:'Mapping mismatch'});
      const token=await getToken(deps.credentials(),deps.providerTransport);
      const history=await checkProgramHistory(binding,d,token,deps.providerTransport);
      return reply(200,{dispatchId:d.dispatchId,approvalDigest:approvalDigest(d),history});
    }
    if(req.operation==='dispatch'){
      if(config.env.INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED!=='true')return reply(409,{error:'Invitation dispatch disabled'});
      let d:Approval,binding:CatalogBinding;
      try{d=readApproval(req.payload,clock());binding=await currentBinding(d.courseKey,config,deps);
        if(!sameBinding(binding,d as CatalogBinding))throw new Error('Mapping mismatch');
      }catch{return reply(400,{error:'Approval, catalog or contract requires review'});}
      const hash=approvalDigest(d);
      const lock=(s:string)=>createHmac('sha256',config.lockKey).update(JSON.stringify([organizationId,d.programId,s])).digest('hex');
      const record:RecordState={dispatchId:d.dispatchId,approvalDigest:hash,enrollmentKey:d.enrollmentKey,externalId:d.externalId,binding,createdAt:clock(),status:'sending'};
      const claim=await deps.store.claim(record,[lock('external:'+d.externalId),lock('email:'+d.email)]);
      if(claim.kind==='conflict')return reply(409,{error:'Dispatch requires review'});
      if(claim.kind==='existing')return claim.record?.receipt?reply(200,view(claim.record)):reply(409,{error:'Dispatch unresolved'});
      let receipt:Receipt;
      const finish=async(value:Receipt)=>{
        await deps.store.finish(d.dispatchId,hash,value);
        return reply(200,view({...record,receipt:value,status:value.status}));
      };
      let token:string;
      try{token=await getToken(deps.credentials(),deps.providerTransport);}
      catch{return await finish({status:'not_sent',stage:'authentication'});}
      // A durable claim and program locks fence concurrent approvals before
      // any history reads. Never infer absence from just one report or ID.
      let history;
      try{history=await checkProgramHistory(binding,d,token,deps.providerTransport);}
      catch{return await finish({status:'review_required',stage:'invitation',reason:'history_unverified'});}
      if(history!=='clear')return await finish({status:'review_required',stage:'invitation',reason:'duplicate'});
      // Reserve the shared agreement budget atomically across all programs.
      // Failed/uncertain reservations never lead to a provider POST.
      let reserved=false;
      try{reserved=await deps.reserveSeat(d.dispatchId,hash);}
      catch{/* unknown reservation outcome: never dispatch */}
      if(!reserved)return await finish({status:'review_required',stage:'invitation',reason:'capacity'});
      try{receipt=await createInvitationWithToken(binding,{externalId:d.externalId,email:d.email,fullName:d.fullName},token,deps.providerTransport);}
      catch{receipt={status:'review_required',stage:'invitation',reason:'uncertain'};}
      await deps.store.finish(d.dispatchId,hash,receipt);
      return reply(200,view({...record,receipt,status:receipt.status}));
    }
    const request=lookup(req.payload),record=await deps.store.get(request.dispatchId);
    if(!record)return reply(404,{error:'No matching receipt'});
    if(record.approvalDigest!==request.approvalDigest)return reply(409,{error:'Receipt mismatch'});
    if(req.operation==='receipt')return record.receipt?reply(200,view(record)):reply(409,{error:'Dispatch unresolved'});
    if(config.env.INTEL_ACADEMY_LIVE_PROGRESS_ENABLED!=='true')return reply(409,{error:'Learning evidence disabled'});
    if(record.status!=='invitation_created'||record.receipt?.providerInvitationId!==record.binding.programId+'~'+record.externalId)return reply(409,{error:'Invitation not verified'});
    const binding=await currentBinding(record.binding.courseKey,config,deps);
    if(!sameBinding(binding,record.binding))return reply(409,{error:'Mapping changed'});
    const token=await getToken(deps.credentials(),deps.providerTransport);
    const rows=await getMappedLearningEvidence(binding,record.externalId,token,deps.providerTransport,record.createdAt,clock());
    // Provider-native IDs are returned privately, NOT synthetic attempt IDs.
    // An invitation is not an enrollment; Intel separately validates and binds exact evidence.
    return reply(200,{dispatchId:record.dispatchId,approvalDigest:record.approvalDigest,courseKey:binding.courseKey,
      organizationId,programId:binding.programId,externalId:record.externalId,observations:rows});
  }catch{return reply(503,{error:'Bridge review required'});}
}
// Strict correlated caller. Token supply is isolated from learner input; not wired to live routes.
export async function callProductionBridge(operation:Operation,payload:unknown,config:FederationConfig,getSubjectToken:()=>Promise<string>,transport:typeof fetch){
  if(!config.audience.startsWith('https://academyproductionbridge-'))throw new Error('Bridge audience required');
  const raw=makeProductionRequest(operation,payload),req=JSON.parse(raw);
  const identity=await mintIdentityToken(config,await getSubjectToken(),transport);
  const response=await transport(config.audience,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+identity,'X-Serverless-Authorization':'Bearer '+identity},body:raw,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(60000)});
  const text=await response.text();if(Buffer.byteLength(text)>65536)throw new Error('Oversize response');
  const r=object(JSON.parse(text));
  if(!r||!exact(r,'academyProject,code,operation,payload,requestHash,requestId,version')||r.version!==2||r.academyProject!==academyProject||r.operation!==operation||
    r.requestId!==req.requestId||r.requestHash!==digest(raw)||r.code!==response.status||![200,400,404,409,503].includes(response.status))throw new Error('Bridge correlation failed');
  return {code:response.status,payload:r.payload};
}
export function exactMappedProgram(key:string){return verifiedProgram(key);}

// Call before persisting the response to a private Services ledger. Never treat
// a 201 as acceptance, enrollment, completion, email delivery or employment.
export function validateMappedReceipt(payload:unknown,expected:{dispatchId:string;approvalDigest:string;programId:string;externalId:string}):Receipt{
  const v=object(payload),r=object(v?.receipt);
  if(!v||!r||v.dispatchId!==expected.dispatchId||v.approvalDigest!==expected.approvalDigest||v.status!==r.status)throw new Error('Receipt mismatch');
  if(r.status==='invitation_created'&&r.stage==='invitation'&&r.httpStatus===201&&r.providerInvitationId===expected.programId+'~'+expected.externalId)
    return {status:'invitation_created',stage:'invitation',httpStatus:201,providerInvitationId:expected.programId+'~'+expected.externalId};
  if(r.status==='not_sent'&&r.stage==='authentication')return {status:'not_sent',stage:'authentication'};
  if(r.status!=='review_required'||r.stage!=='invitation')throw new Error('Receipt invalid');
  const reason=typeof r.reason==='string'&&['duplicate','permission','invalid_response','uncertain','capacity','history_unverified'].includes(r.reason)?r.reason as Receipt['reason']:undefined;
  return {status:'review_required',stage:'invitation',...(reason?{reason}:{}),...(typeof r.httpStatus==='number'&&Number.isInteger(r.httpStatus)&&r.httpStatus>=100&&r.httpStatus<=599?{httpStatus:r.httpStatus}:{})};
}
