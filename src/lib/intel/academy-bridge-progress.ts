// Explicit verifier-triggered import of authenticated, exact-mapped synthetic evidence.
// No invitation call, automatic matching, or employment inference.
import type * as firestore from 'firebase-admin/firestore';
import { z } from 'zod';
import { digest } from '../../../integrations/leadwise-academy/functions/src/bridge-protocol';
import { bridgeConfig,callBridge } from './academy-bridge-client';
import { academyAttemptSchema,importAcademyBatch,type AcademyEvent } from './academy';
import { privateSourceKey } from './domain';
import { IntelConflict } from './repository';
const observation=z.object({evidenceId:z.string().regex(/^synthetic-evidence-[a-f0-9]{40}$/),enrolledAt:z.number().int().positive(),isCompleted:z.boolean(),completedAt:z.number().int().positive().optional(),progress:z.number().int().min(0).max(100).optional(),lastActivityAt:z.number().int().positive().optional()}).strict();
const result=z.object({dispatchId:z.string().uuid(),approvalDigest:z.string().regex(/^[a-f0-9]{64}$/),attempt:academyAttemptSchema,courseKey:z.string(),observations:z.array(observation).max(1)}).strict();
export async function syncBridgeProgress(db:firestore.Firestore,role:{uid:string;canVerify:boolean},key:string,expectedRevision:number){
  if(!role.canVerify||!role.uid)throw new Error('Verifier required');
  const ref=db.collection('intel_enrollments').doc(key);
  const [enrollment,approval,reverse]=await Promise.all([ref.get(),ref.collection('invitation').doc('record').get(),ref.collection('academy').doc('link').get()]);
  if(!enrollment.exists||enrollment.get('revision')!==expectedRevision||approval.get('bridgeVersion')!==1||approval.get('status')!=='invitation_created'||!reverse.exists)throw new IntelConflict('Verified attempt binding and current record required');
  const dispatchId=approval.get('dispatchId'),approvalDigest=approval.get('digest'),approvedAt=Date.parse(approval.get('approvedAt'));
  const attempt=academyAttemptSchema.parse({organizationId:'synthetic-org',providerLearnerId:approval.get('externalId'),providerProgramId:approval.get('providerProgramId'),providerAttemptId:'synthetic-attempt-'+dispatchId});
  const linkId=privateSourceKey(JSON.stringify(['coursera',attempt.organizationId,attempt.providerAttemptId]));
  if(reverse.get('attemptKey')!==linkId)throw new IntelConflict('Provider link mismatch');
  const bound=await db.collection('intel_academy_links').doc(linkId).get();
  const linked=academyAttemptSchema.safeParse(bound.get('attempt'));
  if(!linked.success||bound.get('enrollmentKey')!==key||JSON.stringify(linked.data)!==JSON.stringify(attempt))throw new IntelConflict('Provider link mismatch');
  const reply=await callBridge('progress',{dispatchId,approvalDigest},bridgeConfig());
  if(reply.code!==200)throw new IntelConflict('Academy evidence unavailable');
  const data=result.parse(reply.payload);
  if(data.dispatchId!==dispatchId||data.approvalDigest!==approvalDigest||data.courseKey!==enrollment.get('programKey')||JSON.stringify(data.attempt)!==JSON.stringify(attempt)||!Number.isFinite(approvedAt))throw new IntelConflict('Academy evidence mismatch');
  const events:AcademyEvent[]=[];
  const append=(dimension:'enrollment'|'completion',value:string,when:number)=>{
    if(when<approvedAt||when>reply.issuedAt||when>Date.now())throw new IntelConflict('Evidence timestamp requires review');
    const eventId='synthetic-event-'+digest(JSON.stringify([dispatchId,dimension,value,when])).slice(0,48);
    events.push({eventId,attempt,observedAt:new Date(when).toISOString(),scope:'program',dimension,value});
  };
  for(const r of data.observations){
    append('enrollment','confirmed',r.enrolledAt);
    if(r.isCompleted){
      if(!r.completedAt||r.completedAt<r.enrolledAt)throw new IntelConflict('Completion timestamp required');
      append('completion','completed',r.completedAt);
    }else if((r.progress??0)>0&&r.lastActivityAt&&r.lastActivityAt>=r.enrolledAt){
      append('completion','in_progress',r.lastActivityAt);
    }
  }
  if(!events.length)return {received:0,counts:{},message:'No verified mapped learning evidence'};
  // The existing importer verifies the immutable link again transactionally,
  // rejects stale events and preserves independent report IDs and impact notes.
  return importAcademyBatch(db,role,{schemaVersion:1,provider:'coursera',source:'academy-synthetic-export',events});
}
