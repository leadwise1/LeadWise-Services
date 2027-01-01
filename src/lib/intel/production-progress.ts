// Server-only: bind evidence to a durable, newly issued invitation, never an email search.
import type * as firestore from 'firebase-admin/firestore';
import { z } from 'zod';
import { changeStatus, isEnrollmentKey, isReportingId, privateSourceKey, projectEnrollment, type IntelEnrollment, type StatusEvidence } from './domain';
import { IntelConflict } from './repository';
import type { ProductionInvitationConnection } from './production-invitation-connection';

const time=z.number().int().positive().max(8640000000000000);
const observation=z.object({contentId:z.string().max(321),contentType:z.enum(['LearningPath','Specialization']),providerRecordId:z.string().max(700),enrolledAt:time,isCompleted:z.boolean(),completedAt:time.optional(),progress:z.number().int().min(0).max(100).optional(),lastActivityAt:time.optional()}).strict();
const response=z.object({dispatchId:z.string().uuid(),approvalDigest:z.string().regex(/^[a-f0-9]{64}$/),courseKey:z.string(),organizationId:z.string(),programId:z.string(),externalId:z.string(),observations:z.array(observation).max(1)}).strict();
export const productionProgressAction=z.object({kind:z.literal('production-progress'),enrollmentKey:z.string().uuid(),expectedRevision:z.number().int().nonnegative()}).strict();
type Connection=Pick<ProductionInvitationConnection,'binding'|'progress'|'organizationId'>;
type Snapshot=firestore.DocumentSnapshot;
function bound(record:Snapshot,receipt:Snapshot,connection:Connection){
  if(!record.exists||receipt.get('bridgeVersion')!==2||receipt.get('status')!=='invitation_created'||receipt.get('httpStatus')!==201)throw new IntelConflict('Verified invitation required');
  const r=record.data() as IntelEnrollment;
  const mapping=connection.binding(r.programKey);
  const dispatchId=receipt.get('dispatchId'),approvalDigest=receipt.get('digest'),externalId=receipt.get('externalId'),approvedAt=Date.parse(receipt.get('approvedAt'));
  if(!isEnrollmentKey(r.enrollmentKey)||!isReportingId(r.reportingId)||!isEnrollmentKey(dispatchId)||!/^[a-f0-9]{64}$/.test(approvalDigest||'')||
    !/^leadwise-learner-[0-9a-f-]{36}$/.test(externalId||'')||!Number.isFinite(approvedAt)||mapping.organizationId!==connection.organizationId||
    mapping.programId!==receipt.get('providerProgramId')||receipt.get('providerInvitationId')!==mapping.programId+'~'+externalId)throw new IntelConflict('Invitation correlation requires review');
  return {dispatchId,approvalDigest,externalId,approvedAt,mapping};
}
export async function productionProgressState(db:firestore.Firestore,key:string,connection:Connection){
  const ref=db.collection('intel_enrollments').doc(key);
  const [r,receipt,link]=await Promise.all([ref.get(),ref.collection('invitation').doc('record').get(),ref.collection('academy').doc('production-link').get()]);
  if(!r.exists)throw new IntelConflict('Enrollment unavailable');
  let bridgeAvailable=false;
  try{bound(r,receipt,connection);bridgeAvailable=true;}catch{/* no verified invitation */}
  const p=link.get('progress');
  return {mode:'production',linked:link.exists,notificationLinked:typeof r.get('notificationEventId')==='string',bridgeAvailable,...(bridgeAvailable&&Number.isInteger(p)&&p>=0&&p<=100?{progress:p}:{})};
}
export async function syncProductionProgress(db:firestore.Firestore,role:{uid:string;canVerify:boolean},key:string,expectedRevision:number,connection:Connection){
  if(!role.uid||!role.canVerify||!isEnrollmentKey(key))throw new IntelConflict('Verifier required');
  const ref=db.collection('intel_enrollments').doc(key),receipt=ref.collection('invitation').doc('record'),reverse=ref.collection('academy').doc('production-link');
  const [initial,approval]=await Promise.all([ref.get(),receipt.get()]);
  if(initial.get('revision')!==expectedRevision)throw new IntelConflict('Reload enrollment');
  const b=bound(initial,approval,connection);
  const reply=await connection.progress({dispatchId:b.dispatchId,approvalDigest:b.approvalDigest});
  const result=response.parse(reply);
  if(result.dispatchId!==b.dispatchId||result.approvalDigest!==b.approvalDigest||result.externalId!==b.externalId||result.organizationId!==connection.organizationId||
    result.programId!==b.mapping.programId||result.courseKey!==b.mapping.courseKey)throw new IntelConflict('Provider evidence mismatch');
  if(!result.observations.length)return {received:0,message:'No verified program-level learning evidence yet.'};
  const o=result.observations[0],now=Date.now();
  if(o.contentId!==b.mapping.contentId||o.contentType!==b.mapping.contentType||o.providerRecordId!==b.externalId+'~'+o.contentType+'~'+o.contentId||
    o.enrolledAt<b.approvedAt||o.enrolledAt>now||o.isCompleted!==(o.completedAt!==undefined)||
    [o.completedAt,o.lastActivityAt].some(v=>v!==undefined&&(v<o.enrolledAt||v>now)))throw new IntelConflict('Evidence scope or dates require review');
  const linkId=privateSourceKey(JSON.stringify([result.organizationId,o.providerRecordId]));
  const link=db.collection('intel_production_learning_links').doc(linkId);
  const fingerprint=privateSourceKey(JSON.stringify(o));
  const evt=ref.collection('status_events').doc(privateSourceKey('production-progress:'+linkId+':'+fingerprint));
  return db.runTransaction(async tx=>{
    const [current,approved,old,rev,event]=await Promise.all([tx.get(ref),tx.get(receipt),tx.get(link),tx.get(reverse),tx.get(evt)]);
    const r=current.data() as IntelEnrollment;
    if(!r||r.revision!==expectedRevision||JSON.stringify(bound(current,approved,connection))!==JSON.stringify(b))throw new IntelConflict('Record changed');
    if(r.statuses.request!=='requested'||['withdrawn','declined'].includes(r.statuses.enrollment)||r.statuses.completion==='withdrawn')throw new IntelConflict('Staff review required');
    if(old.exists!==rev.exists||(old.exists&&(old.get('enrollmentKey')!==key||old.get('dispatchId')!==b.dispatchId||old.get('enrolledAt')!==o.enrolledAt||rev.get('linkId')!==linkId)))throw new IntelConflict('Provider record already bound or changed');
    if(event.exists)return {result:'replayed'};
    if(old.exists&&(old.get('isCompleted')===true&&!o.isCompleted||
      (old.get('lastActivityAt')||0)>(o.lastActivityAt||0)||
      (old.get('progress')!==undefined&&(o.progress===undefined||old.get('progress')>o.progress))||
      (old.get('completedAt')!==undefined&&old.get('completedAt')!==o.completedAt)))throw new IntelConflict('Older or conflicting provider observation');
    const report=db.collection('intel_reporting_v2').doc(r.reportingId),reservation=db.collection('intel_reporting_ids').doc(r.reportingId);
    const [p,res]=await Promise.all([tx.get(report),tx.get(reservation)]);
    if(!p.exists||p.get('enrollmentId')!==r.reportingId||!res.exists||res.get('enrollmentKey')!==key)throw new IntelConflict('Reporting reservation requires review');
    let next=r;
    const changes:StatusEvidence[]=[];
    const apply=(dimension:'enrollment'|'completion',value:string,when:number)=>{
      if(next.statuses[dimension]===value)return;
      // Never overwrite a completed or withdrawn status using weaker provider evidence.
      if(dimension==='completion'&&next.statuses.completion==='completed')throw new IntelConflict('Completion conflict');
      const e:StatusEvidence={dimension,value,observedAt:new Date(when).toISOString(),evidenceType:'provider_verified',evidenceRef:'academy-production:'+linkId,programScope:true};
      next=changeStatus(next,e);changes.push(e);
    };
    apply('enrollment','confirmed',o.enrolledAt);
    if(o.isCompleted)apply('completion','completed',o.completedAt!);
    else if((o.progress??0)>0&&o.lastActivityAt&&next.statuses.completion!=='completed')apply('completion','in_progress',o.lastActivityAt);
    if(next.revision===r.revision)next={...next,revision:r.revision+1};
    const recordedAt=new Date(now).toISOString();
    const privateEvidence={enrollmentKey:key,dispatchId:b.dispatchId,organizationId:result.organizationId,programId:result.programId,...o,recordedAt,actorUid:role.uid};
    tx.set(link,privateEvidence);
    tx.set(reverse,{linkId,...(o.progress!==undefined?{progress:o.progress}:{}),recordedAt});
    tx.create(evt,{kind:'production_learning_evidence',actorUid:role.uid,recordedAt,fingerprint,evidence:changes,revision:next.revision});
    tx.update(ref,{revision:next.revision,statuses:next.statuses,statusObservedAt:next.statusObservedAt});
    tx.set(report,{...projectEnrollment(next),_requestMonth:next.requestMonth});
    return {result:'applied',message:'Verified program-level evidence recorded.'};
  });
}
