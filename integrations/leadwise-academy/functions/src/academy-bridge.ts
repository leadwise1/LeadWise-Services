// Academy-owned service: no access to the Services database. Preview only.
import { createHmac } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { createInvitation,getToken,getMappedLearningEvidence,validateCatalogBindings,type CatalogBinding,type CatalogRecord,type Transport,type Receipt,type LearningObservation } from './coursera-contract';
import { demoKey,digest,digestValid,uuid,object,readRequest,makeReply,signBridge,type Envelope } from './bridge-protocol';
export type Dispatch={enrollmentKey:string;dispatchId:string;organizationId:string;programId:string;externalId:string;email:string;fullName:string;approved:true};
export type RecordState={approvalDigest:string;dispatchId:string;enrollmentKey:string;externalId:string;binding:CatalogBinding;createdAt:number;status:'sending'|Receipt['status'];receipt?:Receipt};
export type BridgeStore={
  claim(record:RecordState,locks:string[]):Promise<{kind:'claimed'|'conflict'|'existing';record?:RecordState}>;
  get(dispatchId:string):Promise<RecordState|undefined>;
  finish(dispatchId:string,approvalDigest:string,receipt:Receipt):Promise<void>;
};
// Academy writes only its own private collections. Locks are never released automatically.
export function firestoreBridgeStore(db:Firestore):BridgeStore{
  const ref=(id:string)=>db.collection('academy_bridge_dispatches').doc(id);
  return {
    async claim(record,locks){return db.runTransaction(async tx=>{
      const r=ref(record.dispatchId),prior=await tx.get(r);
      if(prior.exists){
        const old=prior.data() as RecordState;
        return old.approvalDigest===record.approvalDigest?{kind:'existing',record:old}:{kind:'conflict'};
      }
      const refs=locks.map(id=>db.collection('academy_bridge_locks').doc(id));
      const existing=await Promise.all(refs.map(l=>tx.get(l)));
      if(existing.some(d=>d.exists))return {kind:'conflict'};
      tx.create(r,record);refs.forEach(l=>tx.create(l,{dispatchId:record.dispatchId,createdAt:record.createdAt}));
      return {kind:'claimed'};
    });},
    async get(id){return (await ref(id).get()).data() as RecordState|undefined;},
    async finish(id,approvalDigest,receipt){await db.runTransaction(async tx=>{
      const r=ref(id),snap=await tx.get(r);
      if(!snap.exists||snap.get('approvalDigest')!==approvalDigest||snap.get('status')!=='sending')throw new Error('Dispatch state changed');
      tx.update(r,{status:receipt.status,receipt});
    });}
  };
}
const synthetic=(v:unknown):v is string=>typeof v==='string'&&/^synthetic-[A-Za-z0-9_-]{1,120}$/.test(v);
type Config={projectId:string;enabled:boolean;key:string;lockKey:string;bindings:CatalogBinding[];catalog:CatalogRecord[];programIds:string[]};
type Dependencies={store:BridgeStore;transport:Transport;now?:()=>number};
const exact=(v:Record<string,unknown>,keys:string)=>Object.keys(v).sort().join(',')===keys;
export function bridgePreviewEnabled(projectId:string,env:NodeJS.ProcessEnv=process.env){
  return projectId==='demo-academy'&&env.INTEL_ACADEMY_BRIDGE_PREVIEW==='true'&&
    /^(127\.0\.0\.1|localhost):\d+$/.test(env.FIRESTORE_EMULATOR_HOST||'')&&
    /^(127\.0\.0\.1|localhost):\d+$/.test(env.FIREBASE_AUTH_EMULATOR_HOST||'');
}
function dispatchInput(v:unknown):Dispatch{
  const d=object(v);
  if(!d||!exact(d,'approved,dispatchId,email,enrollmentKey,externalId,fullName,organizationId,programId')||d.approved!==true||!uuid(d.dispatchId)||!uuid(d.enrollmentKey)||d.organizationId!=='synthetic-org'||!synthetic(d.programId)||typeof d.externalId!=='string'||!d.externalId.startsWith('synthetic-learner-')||!uuid(d.externalId.slice('synthetic-learner-'.length))||typeof d.email!=='string'||!/^[a-z0-9._+-]{1,100}@(?:synthetic\.invalid|example\.invalid)$/.test(d.email)||typeof d.fullName!=='string'||!/^Synthetic [A-Za-z ]{1,80}$/.test(d.fullName))throw new Error('Invalid dispatch');
  return d as Dispatch;
}
function lookupInput(value:unknown){
  const v=object(value);
  if(!v||!exact(v,'approvalDigest,dispatchId')||!uuid(v.dispatchId)||!digestValid(v.approvalDigest))throw new Error('Invalid receipt lookup');
  return {dispatchId:v.dispatchId,approvalDigest:v.approvalDigest};
}
// Explicit fixture mapping, never based on titles or broad program membership.
export const demoBindings:CatalogBinding[]=[
  ['data-analytics','synthetic-data-path-v1'],['google-cybersecurity-cert','synthetic-security-path-v1'],['google-ai-cert','synthetic-ai-path-v1']
].map(([courseKey,programId])=>({courseKey,organizationId:'synthetic-org',programId,contentType:'LearningPath',contentId:programId+'~synthetic-credential'}));
export const demoCatalog=demoBindings.map(b=>({contentId:b.contentId,contentType:b.contentType,programIds:[b.programId]}));
const credentials={clientId:'synthetic-client',clientSecret:'synthetic-secret'};
function receiptView(record:RecordState){
  return {dispatchId:record.dispatchId,approvalDigest:record.approvalDigest,status:record.status,...(record.receipt?{receipt:record.receipt}:{})};
}
function progressView(record:RecordState,rows:LearningObservation[]){
  return {dispatchId:record.dispatchId,approvalDigest:record.approvalDigest,
    attempt:{organizationId:record.binding.organizationId,providerLearnerId:record.externalId,providerProgramId:record.binding.programId,providerAttemptId:'synthetic-attempt-'+record.dispatchId},
    courseKey:record.binding.courseKey,observations:rows.map(r=>({evidenceId:'synthetic-evidence-'+digest(JSON.stringify([record.dispatchId,r.providerRecordId,r.enrolledAt,r.completedAt??null,r.progress??null,r.isCompleted])).slice(0,40),enrolledAt:r.enrolledAt,isCompleted:r.isCompleted,...(r.completedAt?{completedAt:r.completedAt}:{}),...(r.progress!==undefined?{progress:r.progress}:{}),...(r.lastActivityAt?{lastActivityAt:r.lastActivityAt}:{})}))};
}
export async function handleBridge(raw:string,signature:string,config:Config,deps:Dependencies):Promise<{code:number;raw?:string;signature?:string}>{
  if(!config.enabled||!bridgePreviewEnabled(config.projectId)||!demoKey(config.key)||!demoKey(config.lockKey)||config.key===config.lockKey)return {code:404};
  const now=deps.now||Date.now;
  let request:Envelope;
  try{request=readRequest(raw,signature,config.key,now());}catch{return {code:401};}
  const answer=(code:number,payload:unknown)=>{const body=makeReply(request,raw,code,payload,now());return {code,raw:body,signature:signBridge(body,config.key,'reply')};};
  try{
    const bindings=validateCatalogBindings(config.bindings,config.catalog,config.programIds,'synthetic-org');
    if([...bindings.values()].some(b=>!synthetic(b.programId)||!synthetic(b.contentId.split('~')[1])))return answer(400,{error:'Mapping rejected'});
    if(request.operation==='dispatch'){
      let d:Dispatch;try{d=dispatchInput(request.payload);}catch{return answer(400,{error:'Invalid dispatch'});}
      const targets=[...bindings.values()].filter(b=>b.programId===d.programId);
      if(targets.length!==1)return answer(400,{error:'Program mapping requires review'});
      const binding=targets[0],approvalDigest=digest(JSON.stringify(d));
      // Canonicalize in sender order to avoid correlating to a reordered/replaced approval.
      const lock=(s:string)=>createHmac('sha256',config.lockKey).update(JSON.stringify([d.organizationId,d.programId,s])).digest('hex');
      const rec:RecordState={approvalDigest,dispatchId:d.dispatchId,enrollmentKey:d.enrollmentKey,externalId:d.externalId,binding,createdAt:now(),status:'sending'};
      const claimed=await deps.store.claim(rec,[lock('external:'+d.externalId),lock('email:'+d.email.toLowerCase())]);
      if(claimed.kind==='conflict')return answer(409,{error:'Dispatch requires review'});
      if(claimed.kind==='existing')return claimed.record?.receipt?answer(200,receiptView(claimed.record)):answer(409,{error:'Dispatch unresolved'});
      const receipt=await createInvitation(binding,{externalId:d.externalId,email:d.email,fullName:d.fullName},credentials,deps.transport);
      await deps.store.finish(d.dispatchId,approvalDigest,receipt);
      return answer(200,receiptView({...rec,receipt,status:receipt.status}));
    }
    let lookup:ReturnType<typeof lookupInput>;try{lookup=lookupInput(request.payload);}catch{return answer(400,{error:'Invalid lookup'});}
    const record=await deps.store.get(lookup.dispatchId);
    if(!record)return answer(404,{error:'No durable receipt'});
    if(record.approvalDigest!==lookup.approvalDigest)return answer(409,{error:'Dispatch mismatch'});
    if(request.operation==='receipt')return record.receipt?answer(200,receiptView(record)):answer(409,{error:'Dispatch unresolved'});
    if(record.status!=='invitation_created'||record.receipt?.providerInvitationId!==record.binding.programId+'~'+record.externalId)return answer(409,{error:'Invitation requires review'});
    // Progress is read-only, exact credential/program/identity, never inferred from invitation.
    const current=bindings.get(record.binding.courseKey);
    if(!current||(['courseKey','organizationId','programId','contractId','contentId','contentType'] as const).some(k=>current[k]!==record.binding[k]))return answer(409,{error:'Mapping changed'});
    const token=await getToken(credentials,deps.transport);
    const evidence=await getMappedLearningEvidence(record.binding,record.externalId,token,deps.transport,record.createdAt,now());
    return answer(200,progressView(record,evidence));
  }catch{return answer(503,{error:'Bridge review required'});}
}
