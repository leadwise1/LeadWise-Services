// Academy-to-Intel evidence boundary. Only normalized, explicitly linked synthetic
// evidence is accepted in this candidate. No provider API, invitation or email call.
import { z } from 'zod';
import type * as firestore from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import {
  changeStatus, isoTime, isEnrollmentKey, privateSourceKey, projectEnrollment,
  type IntelEnrollment, type StatusEvidence,
} from './domain';
import { IntelConflict } from './repository';

type Db = firestore.Firestore;
type Role = { uid: string; canVerify: boolean };
// The local adapter deliberately cannot ingest a real Coursera identifier.
const syntheticId = z.string().regex(/^synthetic-[A-Za-z0-9_-]{1,120}$/);
export const academyAttemptSchema = z.object({
  organizationId: syntheticId,
  providerLearnerId: syntheticId,
  providerProgramId: syntheticId,
  providerAttemptId: syntheticId,
}).strict();
export type AcademyAttempt = z.infer<typeof academyAttemptSchema>;
const time = z.string().max(40).refine(v => Boolean(isoTime(v)) && v.includes('T') && /(?:Z|[+-]\d{2}:\d{2})$/.test(v));
// Explicit fixture-only crosswalk; real provider program IDs remain unverified.
const syntheticPrograms:Record<string,string> = {
  'synthetic-data-path-v1':'data-analytics',
  'synthetic-security-path-v1':'google-cybersecurity-cert',
  'synthetic-ai-path-v1':'google-ai-cert',
};
const matchesProgram = (attempt:AcademyAttempt,key:string) =>
  attempt.organizationId==='synthetic-org' && syntheticPrograms[attempt.providerProgramId]===key;
const evidence = z.object({
  eventId: syntheticId, attempt: academyAttemptSchema, observedAt: time,
  scope: z.enum(['program','course','module']),
  dimension: z.enum(['invitation','enrollment','completion']),
  value: z.string().max(40),
}).strict();
export const academyBatchSchema = z.object({
  schemaVersion: z.literal(1),
  provider: z.literal('coursera'),
  source: z.literal('academy-synthetic-export'),
  events: z.array(evidence).min(1).max(100),
}).strict();
export type AcademyEvent = z.infer<typeof evidence>;
export const academyActionSchema = z.discriminatedUnion('kind',[
  z.object({kind:z.literal('bind'),enrollmentKey:z.string().uuid(),expectedRevision:z.number().int().nonnegative(),
    attempt:academyAttemptSchema,evidenceRef:z.string().trim().min(1).max(500)}).strict(),
  z.object({kind:z.literal('import'),batch:academyBatchSchema}).strict(),
  z.object({kind:z.literal('outbox'),enrollmentKey:z.string().uuid()}).strict(),
  z.object({kind:z.literal('bridge-progress'),enrollmentKey:z.string().uuid(),expectedRevision:z.number().int().nonnegative()}).strict(),
]);
type Bind = Extract<z.infer<typeof academyActionSchema>,{kind:'bind'}>;
type Link = { enrollmentKey:string; attempt:AcademyAttempt; actorUid:string; evidenceRef:string; recordedAt:string };
const attemptKey = (a:AcademyAttempt) => privateSourceKey(JSON.stringify(['coursera',a.organizationId,a.providerAttemptId]));
const sameAttempt = (a:AcademyAttempt,b:AcademyAttempt) => a.organizationId===b.organizationId && a.providerAttemptId===b.providerAttemptId && a.providerLearnerId===b.providerLearnerId && a.providerProgramId===b.providerProgramId;
const fingerprint = (v:unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const allowed = { invitation:['pending','sent','accepted','expired','failed','revoked'],enrollment:['confirmed','declined','withdrawn'],completion:['not_started','in_progress','completed','withdrawn'] };
const assertVerifier = (role:Role) => {if(!role.uid||!role.canVerify) throw new Error('Verifier access required');};
async function projections(db:Db,tx:firestore.Transaction,record:IntelEnrollment) {
  const report = db.collection('intel_reporting_v2').doc(record.reportingId);
  const reservation = db.collection('intel_reporting_ids').doc(record.reportingId);
  const [p,r]=await Promise.all([tx.get(report),tx.get(reservation)]);
  if(!p.exists||!r.exists||r.get('enrollmentKey')!==record.enrollmentKey)throw new IntelConflict('Reporting reservation requires review');
  return report;
}
function persistStatus(tx:firestore.Transaction,ref:firestore.DocumentReference,report:firestore.DocumentReference,next:IntelEnrollment) {
  tx.update(ref,{revision:next.revision,statuses:next.statuses,statusObservedAt:next.statusObservedAt});
  tx.set(report,{...projectEnrollment(next),_requestMonth:next.requestMonth});
}

// Explicit staff-confirmed link to one provider attempt; no UID/email/title matching.
// A provider attempt can never map to two enrollments; a canonical enrollment cannot
// be silently rebound. Conflicts must remain open for manual review.
export async function bindAcademyAttempt(db:Db,role:Role,input:Bind,now=new Date().toISOString()) {
  assertVerifier(role);
  if(!isEnrollmentKey(input.enrollmentKey)||!academyAttemptSchema.safeParse(input.attempt).success)throw new Error('Invalid link');
  const ref=db.collection('intel_enrollments').doc(input.enrollmentKey);
  const linkRef=db.collection('intel_academy_links').doc(attemptKey(input.attempt));
  const reverse=ref.collection('academy').doc('link');
  return db.runTransaction(async tx=>{
    const [recordSnap,linkSnap,revSnap]=await Promise.all([tx.get(ref),tx.get(linkRef),tx.get(reverse)]);
    const record=recordSnap.data() as IntelEnrollment|undefined;
    if(!record)throw new IntelConflict('Enrollment not found');
    if(!matchesProgram(input.attempt,record.programKey))throw new IntelConflict('Provider program mapping requires review');
    if(linkSnap.exists||revSnap.exists){
      const linked=linkSnap.data() as Link|undefined;
      if(linked&&revSnap.get('attemptKey')===linkRef.id&&linked.enrollmentKey===ref.id&&sameAttempt(linked.attempt,input.attempt))return {result:'already_linked' as const,revision:record.revision};
      throw new IntelConflict('Provider attempt link conflict; manual review required');
    }
    if(record.revision!==input.expectedRevision)throw new IntelConflict('Record changed; reload');
    await projections(db,tx,record);
    const revision=record.revision+1;
    tx.create(linkRef,{enrollmentKey:ref.id,attempt:input.attempt,actorUid:role.uid,evidenceRef:input.evidenceRef,recordedAt:now});
    tx.create(reverse,{attemptKey:linkRef.id,linkedAt:now});
    tx.update(ref,{revision});
    tx.create(ref.collection('status_events').doc(privateSourceKey('academy-bind:'+linkRef.id)),{kind:'academy_binding',actorUid:role.uid,recordedAt:now,revision});
    return {result:'linked' as const,revision};
  });
}

export type ImportResult = 'applied'|'replayed'|'unmatched'|'mismatch'|'ignored_scope'|'invalid'|'stale_or_conflict';
async function importEvent(db:Db,role:Role,item:AcademyEvent,now:string):Promise<ImportResult>{
  if(item.scope!=='program')return 'ignored_scope';
  const observedAt=isoTime(item.observedAt);
  if(!observedAt||observedAt>now||!allowed[item.dimension].includes(item.value))return 'invalid';
  const linkRef=db.collection('intel_academy_links').doc(attemptKey(item.attempt));
  return db.runTransaction(async tx=>{
    const link=(await tx.get(linkRef)).data() as Link|undefined;
    if(!link)return 'unmatched';
    if(!sameAttempt(link.attempt,item.attempt)||!isEnrollmentKey(link.enrollmentKey))return 'mismatch';
    const ref=db.collection('intel_enrollments').doc(link.enrollmentKey);
    const eventRef=ref.collection('status_events').doc(privateSourceKey('academy-event:'+linkRef.id+':'+item.eventId));
    const [doc,oldEvent,reverse]=await Promise.all([tx.get(ref),tx.get(eventRef),tx.get(ref.collection('academy').doc('link'))]);
    const record=doc.data() as IntelEnrollment|undefined;
    if(!record||reverse.get('attemptKey')!==linkRef.id||!matchesProgram(item.attempt,record.programKey))return 'mismatch';
    const hash=fingerprint({...item,observedAt});
    if(oldEvent.exists)return oldEvent.get('fingerprint')===hash?'replayed':'stale_or_conflict';
    const statusEvidence:StatusEvidence={dimension:item.dimension,value:item.value,observedAt,evidenceType:'provider_verified',
      evidenceRef:'academy-synthetic:'+item.eventId,programScope:true};
    let next:IntelEnrollment;
    try{next=changeStatus(record,statusEvidence);}catch{return 'stale_or_conflict';}
    const report=await projections(db,tx,record);
    persistStatus(tx,ref,report,next);
    tx.create(eventRef,{kind:'academy_evidence',fingerprint:hash,actorUid:role.uid,recordedAt:now,revision:next.revision,
      evidence:statusEvidence,oldStatus:record.statuses[item.dimension]});
    return 'applied';
  });
}
// No automatic merge, retry loop or guessing; results are aggregate and contain no provider IDs.
// A transient transaction error stops the batch; resubmitting is idempotent per event.
export async function importAcademyBatch(db:Db,role:Role,input:unknown,now=new Date().toISOString()){
  assertVerifier(role);
  const batch=academyBatchSchema.parse(input);
  const counts:Record<ImportResult,number>={applied:0,replayed:0,unmatched:0,mismatch:0,ignored_scope:0,invalid:0,stale_or_conflict:0};
  for(const event of batch.events)counts[await importEvent(db,role,event,now)]++;
  return {received:batch.events.length,counts};
}

// Existing transactional outbox is a notification receipt, never enrollment evidence.
// Requires the exact forward/backlink, learner/program and a recorded terminal timestamp.
export async function reconcileNotificationReceipt(db:Db,role:Role,key:string,now=new Date().toISOString()){
  assertVerifier(role);
  if(!isEnrollmentKey(key))throw new Error('Invalid enrollment');
  const ref=db.collection('intel_enrollments').doc(key);
  return db.runTransaction(async tx=>{
    const snap=await tx.get(ref),record=snap.data() as IntelEnrollment|undefined;
    if(!record)throw new IntelConflict('Enrollment not found');
    const eventId=snap.get('notificationEventId');
    if(typeof eventId!=='string'||! /^[a-f0-9]{64}$/.test(eventId))return {result:'unlinked'};
    const outbox=(await tx.get(db.collection('learner_enrollment_outbox').doc(eventId))).data();
    if(!outbox||outbox.intelEnrollmentKey!==key||outbox.uid!==record.uid||outbox.courseId!==record.programKey)return {result:'mismatch'};
    if(outbox.status==='Pending')return {result:'pending'};
    const value=outbox.status==='Sent'?'sent':outbox.status==='Failed'?'failed':null;
    const observedAt=isoTime(value==='sent'?outbox.sentAt:outbox.failedAt);
    if(!value||!observedAt||observedAt>now)return {result:'invalid_receipt'};
    const observation:StatusEvidence={dimension:'notification',value,observedAt,evidenceType:'outbox_receipt',evidenceRef:'outbox:'+eventId};
    const evt=ref.collection('status_events').doc(privateSourceKey('outbox-receipt:'+eventId+':'+observedAt+':'+value));
    if((await tx.get(evt)).exists)return {result:'replayed'};
    let next:IntelEnrollment;
    try{next=changeStatus(record,observation);}catch{return {result:'stale_or_conflict'};}
    const report=await projections(db,tx,record);
    persistStatus(tx,ref,report,next);
    tx.create(evt,{kind:'outbox_receipt',actorUid:role.uid,recordedAt:now,revision:next.revision,evidence:observation,oldStatus:record.statuses.notification});
    return {result:'applied',revision:next.revision};
  });
}
export async function getAcademyLinkState(db:Db,key:string){
  if(!isEnrollmentKey(key))throw new Error('Invalid enrollment');
  const ref=db.collection('intel_enrollments').doc(key);
  const snap=await ref.get();
  if(!snap.exists)throw new IntelConflict('Enrollment not found');
  const reverse=await ref.collection('academy').doc('link').get();
  const id=reverse.get('attemptKey');
  let linked=false;
  if(reverse.exists&&typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)){
    const binding=(await db.collection('intel_academy_links').doc(id).get()).data() as Link|undefined;
    linked=Boolean(binding&&binding.enrollmentKey===key&&matchesProgram(binding.attempt,snap.get('programKey')));
  }
  return {linked,notificationLinked:typeof snap.get('notificationEventId')==='string'};
}
