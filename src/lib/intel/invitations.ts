// Administrator-only invitation ledger, with separately gated production connection.
import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { firestore, auth } from 'firebase-admin';
import { z } from 'zod';
import { isEnrollmentKey, type IntelEnrollment } from './domain';
import { IntelConflict } from './repository';
import { bridgeConfig, bridgeDispatch, bridgeReceipt } from './academy-bridge-client';
import type { ProductionInvitationConnection } from './production-invitation-connection';
import { validSyntheticSecret } from './academy-signature';
type Db=firestore.Firestore;
type Role={uid:string;canVerify:boolean};
type Result='sending'|'invitation_created'|'not_sent'|'review_required'|'not_requested';
type ReviewReason='duplicate'|'permission'|'invalid_response'|'uncertain';
const reviewReason=(v:unknown):ReviewReason|undefined=>typeof v==='string'&&['duplicate','permission','invalid_response','uncertain'].includes(v)?v as ReviewReason:undefined;
type Manual={recordedAt:string;authorUid:string;evidenceRef:string;providerChecked:true};
type Ledger={status:Result;bridgeVersion?:1|2;dispatchId?:string;digest?:string;approvedBy?:string;approvedAt?:string;finishedAt?:string;providerProgramId?:string;externalId?:string;providerInvitationId?:string;httpStatus?:number;reason?:ReviewReason;manualAccess?:Manual};
const crosswalk:Record<string,string>={'data-analytics':'synthetic-data-path-v1','google-cybersecurity-cert':'synthetic-security-path-v1','google-ai-cert':'synthetic-ai-path-v1'};
const path='/previewCourseraInvitation';
const base=z.object({enrollmentKey:z.string().uuid(),expectedRevision:z.number().int().nonnegative()});
export const invitationActionSchema=z.discriminatedUnion('kind',[
  base.extend({kind:z.literal('approve'),confirmed:z.literal(true)}).strict(),
  base.extend({kind:z.literal('receipt')}).strict(),
  base.extend({kind:z.literal('manual'),providerChecked:z.literal(true),evidenceRef:z.string().trim().min(1).max(500)}).strict(),
]);
type Action=z.infer<typeof invitationActionSchema>;
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const stale=(l:Ledger)=>l.status==='sending'&&Date.now()-Date.parse(l.approvedAt||'')>120000;
const inviteEligible=(r:IntelEnrollment,production?:ProductionInvitationConnection)=>r.statuses.request==='requested'&&r.statuses.enrollment==='requested'&&r.statuses.completion==='not_started'&&r.statuses.invitation==='not_requested'&&Boolean(production?mappedProgram(production,r.programKey):crosswalk[r.programKey]);
function mappedProgram(p:ProductionInvitationConnection,key:string){try{return p.binding(key).programId;}catch{return undefined;}}
const ledgerRef=(ref:firestore.DocumentReference)=>ref.collection('invitation').doc('record');
function reviewedForDispatch(review:firestore.DocumentSnapshot,r:IntelEnrollment,programId:string,now:number){
  const at=review.get('checkedAt');
  return review.get('uid')===r.uid&&review.get('enrollmentKey')===r.enrollmentKey&&review.get('programId')===programId&&
    review.get('revision')===r.revision&&review.get('noPriorInvitationOrMembership')===true&&review.get('seatAvailable')===true&&
    typeof review.get('checkedBy')==='string'&&Boolean(review.get('checkedBy'))&&
    typeof at==='number'&&Number.isSafeInteger(at)&&at<=now&&now-at<=300000;
}
function safe(l:Ledger|undefined,r:IntelEnrollment,production?:ProductionInvitationConnection){
  return {status:l?.status||'not_requested',approvedAt:l?.approvedAt||null,finishedAt:l?.finishedAt||null,manualAccess:l?.manualAccess||null,
    httpStatus:l?.httpStatus||null,reason:l?.reason||null,canApprove:!l&&(!production||production.dispatchEnabled)&&inviteEligible(r,production),needsReview:Boolean(l&&stale(l)),canRecoverReceipt:Boolean(l?.dispatchId&&(l.status==='review_required'||stale(l))),canRecordManual:!l?.manualAccess&&(!l||l.status!=='sending'||stale(l))};
}
export async function invitationState(db:Db,key:string,production?:ProductionInvitationConnection){
  const ref=db.collection('intel_enrollments').doc(key);
  const [r,l]=await Promise.all([ref.get(),ledgerRef(ref).get()]);
  if(!r.exists)throw new IntelConflict('Unknown enrollment');
  const record=r.data() as IntelEnrollment;
  const state=safe(l.data() as Ledger|undefined,record,production);
  if(production&&state.canApprove){
    const review=await db.collection('intel_production_invitation_reviews').doc(key).get();
    state.canApprove=reviewedForDispatch(review,record,production.binding(record.programKey).programId,Date.now());
  }
  return {...state,mode:production?'production' as const:'preview' as const};
}
function endpoint(){
  if(process.env.INTEL_ACADEMY_BRIDGE_PREVIEW==='true'){bridgeConfig();return {bridgeVersion:1 as const};}
  const url=process.env.INTEL_V2_ACADEMY_INVITATION_URL||'';
  const s=process.env.INTEL_V2_INVITATION_SECRET;
  if(!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/previewCourseraInvitation$/.test(url)||!validSyntheticSecret(s))throw new Error('Local Academy endpoint not configured');
  return {bridgeVersion:0 as const,url,secret:s};
}
async function send(raw:string,config:ReturnType<typeof endpoint>):Promise<{status:Result;httpStatus?:number;providerInvitationId?:string;reason?:ReviewReason}>{
  if(config.bridgeVersion===1){try{return await bridgeDispatch(raw);}catch{return {status:'review_required'};}}
  const timestamp=String(Date.now());
  const signature='v1='+createHmac('sha256',config.secret).update('POST\n'+path+'\n'+timestamp+'\n'+raw).digest('hex');
  try{
    const res=await fetch(config.url,{method:'POST',headers:{'content-type':'application/json','x-intel-timestamp':timestamp,'x-intel-signature':signature},body:raw,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(40000)});
    if(!res.ok)return {status:'review_required'};
    const v=await res.json();
    const expected=JSON.parse(raw);
    if(v.status==='invitation_created'&&v.stage==='invitation'&&v.httpStatus===201&&v.providerInvitationId===expected.programId+'~'+expected.externalId)return {status:'invitation_created',httpStatus:201,providerInvitationId:v.providerInvitationId};
    if(v.status==='not_sent'&&v.stage==='authentication')return {status:'not_sent'};
    const reason=reviewReason(v.reason);
    return {status:'review_required',...(reason?{reason}:{}),...(Number.isInteger(v.httpStatus)&&v.httpStatus>=100&&v.httpStatus<=599?{httpStatus:v.httpStatus}:{})};
  }catch{return {status:'review_required'};}
}
export async function applyInvitation(db:Db,adminAuth:auth.Auth,role:Role,action:Action,production?:ProductionInvitationConnection){
  if(!role.canVerify||!role.uid||!isEnrollmentKey(action.enrollmentKey))throw new Error('Verifier required');
  const ref=db.collection('intel_enrollments').doc(action.enrollmentKey), ledger=ledgerRef(ref);
  if(action.kind==='receipt'){
    // Separate-project receipt recovery is a signed read-only call OUTSIDE the transaction.
    const initial=(await ledger.get()).data() as Ledger|undefined;
    const remote=(initial?.bridgeVersion===1||initial?.bridgeVersion===2)&&initial.dispatchId&&initial.digest&&initial.providerProgramId&&initial.externalId
      &&(initial.status==='review_required'||stale(initial))
      ? await (initial.bridgeVersion===2?production?.receipt({dispatchId:initial.dispatchId,approvalDigest:initial.digest,programId:initial.providerProgramId,externalId:initial.externalId}):!production?bridgeReceipt({dispatchId:initial.dispatchId,approvalDigest:initial.digest,programId:initial.providerProgramId,externalId:initial.externalId}):undefined)
      : undefined;
    await db.runTransaction(async tx=>{
      const [rs,ls]=await Promise.all([tx.get(ref),tx.get(ledger)]);
      const r=rs.data() as IntelEnrollment|undefined,l=ls.data() as Ledger|undefined;
      if(!r||!l?.dispatchId||r.revision!==action.expectedRevision||(!stale(l)&&l.status!=='review_required'))throw new IntelConflict('No recoverable dispatch');
      let receipt;
      if(l.bridgeVersion===1||l.bridgeVersion===2){
        if(!remote||!initial||initial.bridgeVersion!==l.bridgeVersion||initial.dispatchId!==l.dispatchId||initial.digest!==l.digest||initial.providerProgramId!==l.providerProgramId||initial.externalId!==l.externalId)throw new IntelConflict('No verified bridge receipt; review manually');
        receipt=remote;
      }else{
        if(production)throw new IntelConflict('Legacy receipt requires review');
        const stored=await tx.get(db.collection('intel_academy_invitation_dispatches').doc(l.dispatchId));
        receipt=stored.get('receipt');
        if(!receipt||stored.get('digest')!==l.digest||stored.get('enrollmentKey')!==r.enrollmentKey||stored.get('status')!==receipt?.status)throw new IntelConflict('No verified Academy receipt; review manually');
      }
      const result:Result=receipt?.status==='invitation_created'&&receipt.stage==='invitation'&&receipt.httpStatus===201&&l.externalId&&l.providerProgramId&&receipt.providerInvitationId===l.providerProgramId+'~'+l.externalId?'invitation_created':receipt?.status==='not_sent'&&receipt.stage==='authentication'?'not_sent':'review_required';
      if(result==='review_required'&&l.status==='review_required')return;
      const finishedAt=new Date().toISOString(),reason=reviewReason(receipt.reason);
      tx.update(ledger,{status:result,finishedAt,...(reason?{reason}:{}),...(result==='invitation_created'?{httpStatus:201,providerInvitationId:receipt.providerInvitationId}:{})});
      tx.create(ref.collection('invitation_events').doc(randomUUID()),{kind:'receipt_recovered',dispatchId:l.dispatchId,authorUid:role.uid,status:result,recordedAt:finishedAt});
      const pendingOwned=r.statuses.invitation==='pending'&&r.statusObservedAt.invitation===l.approvedAt;
      const unknownOwned=r.statuses.invitation==='unknown'&&r.statusObservedAt.invitation===l.finishedAt;
      tx.update(ref,{revision:r.revision+1,...(pendingOwned||unknownOwned?{'statuses.invitation':result==='invitation_created'?'created':result==='not_sent'?'failed':'unknown','statusObservedAt.invitation':finishedAt}:{})});
    });
    return invitationState(db,action.enrollmentKey,production);
  }
  if(action.kind==='manual'){
    await db.runTransaction(async tx=>{
      const [rs,ls]=await Promise.all([tx.get(ref),tx.get(ledger)]);
      const r=rs.data() as IntelEnrollment|undefined,l=ls.data() as Ledger|undefined;
      if(!r)throw new IntelConflict('Unknown enrollment');
      if(l?.manualAccess)return;
      if(r.revision!==action.expectedRevision||(l?.status==='sending'&&!stale(l)))throw new IntelConflict('Reload; dispatch may be active');
      const recordedAt=new Date().toISOString(), manualAccess={recordedAt,authorUid:role.uid,evidenceRef:action.evidenceRef,providerChecked:true};
      tx.set(ledger,{...(l||{status:'not_requested'}),...(l&&stale(l)?{status:'review_required',finishedAt:recordedAt}:{}),manualAccess});
      tx.create(ref.collection('invitation_events').doc(randomUUID()),{kind:'manual_access_recorded',...manualAccess});
      const staleOwned=Boolean(l&&stale(l)&&r.statuses.invitation==='pending'&&r.statusObservedAt.invitation===l.approvedAt);
      tx.update(ref,{revision:r.revision+1,...(staleOwned?{'statuses.invitation':'unknown','statusObservedAt.invitation':recordedAt}:{})});
    });
    return invitationState(db,action.enrollmentKey,production);
  }
  // Resolve identity on the server, not from the request body. No raw identity in the ledger.
  if(action.confirmed!==true)throw new IntelConflict('Explicit approval required');
  if(production&&!production.dispatchEnabled)throw new IntelConflict('Invitation dispatch disabled');
  const config=production?null:endpoint();
  const rs=await ref.get(), initial=rs.data() as IntelEnrollment|undefined;
  if(!initial)throw new IntelConflict('Unknown enrollment');
  if((await ledger.get()).exists)return invitationState(db,action.enrollmentKey,production);
  const user=await adminAuth.getUser(initial.uid);
  const email=user.email?.trim().toLowerCase();
  if(user.disabled||!user.emailVerified||!email||!(production?/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254&&!email.endsWith('.invalid'):/^[a-z0-9._+-]{1,100}@(?:synthetic\.invalid|example\.invalid)$/.test(email)))throw new IntelConflict('Verified learner required');
  const dispatchId=randomUUID(), now=new Date().toISOString();
  const claim=await db.runTransaction(async tx=>{
    const [record,existing]=await Promise.all([tx.get(ref),tx.get(ledger)]);
    const r=record.data() as IntelEnrollment|undefined;
    if(!r)throw new IntelConflict('Unknown enrollment');
    if(existing.exists)return null;
    if(r.uid!==initial.uid||r.programKey!==initial.programKey||r.revision!==action.expectedRevision||!inviteEligible(r,production))throw new IntelConflict('Enrollment requires review');
    const account=db.collection('learner_accounts').doc(r.uid);
    const [a,e,m]=await Promise.all([tx.get(account),tx.get(account.collection('enrollments').doc(r.programKey)),tx.get(db.collection('intel_enrollment_sources').doc(r.attemptSourceKey))]);
    const legacyId=email.replace(/[^a-z0-9]/g,'_');
    const intake=await tx.get(db.collection('users').doc(legacyId).collection('profile').doc('intake'));
    if(a.get('uid')!==r.uid||a.get('email')!==email||a.get('legacyParticipantId')!==legacyId||a.get('intakeComplete')!==true||e.get('courseId')!==r.programKey||e.get('status')!=='Pending'||m.get('source')!==account.path+'/enrollments/'+r.programKey||m.get('enrollmentKey')!==r.enrollmentKey||intake.get('email')!==email||intake.get('consent')!==true)throw new IntelConflict('Intake or enrollment identity requires review');
    const first=intake.get('firstName'),last=intake.get('lastName');
    if(typeof first!=='string'||typeof last!=='string'||!first.trim()||!last.trim())throw new IntelConflict('Intake name requires review');
    const fullName=[first.trim(),last.trim()].join(' ');
    if(production?fullName.length>160||/[\u0000-\u001f\u007f]/.test(fullName):!/^Synthetic [A-Za-z ]{1,80}$/.test(fullName))throw new IntelConflict('Intake name requires review');
    const org=production?.organizationId||'synthetic-org';
    const providerProgramId=production?production.binding(r.programKey).programId:crosswalk[r.programKey];
    // Historical Pending cannot prove no earlier manual Coursera invitation.
    // A separately reconciled, short-lived, server-owned clearance is required.
    if(production){
      const review=await tx.get(db.collection('intel_production_invitation_reviews').doc(r.enrollmentKey));
      if(!reviewedForDispatch(review,r,providerProgramId,Date.parse(now))||
        review.get('identityDigest')!==production.lock(JSON.stringify([org,providerProgramId,r.uid,email])))throw new IntelConflict('Provider history and seat review required');
    }
    const locks=[(production?production.lock:hash)('uid:'+org+':'+providerProgramId+':'+r.uid),(production?production.lock:hash)('email:'+org+':'+providerProgramId+':'+email)].map(id=>db.collection('intel_invitation_locks').doc(id));
    const held=await Promise.all(locks.map(l=>tx.get(l)));
    if(held.some(l=>l.exists))throw new IntelConflict('Another attempt has a dispatch; review manually');
    const identityRef=db.collection('intel_provider_identities').doc(hash('coursera:'+org+':'+r.uid));
    const identity=await tx.get(identityRef);
    const externalId=identity.exists?identity.get('externalId'):(production?'leadwise-learner-':'synthetic-learner-')+randomUUID();
    if(typeof externalId!=='string'||!(production?/^leadwise-learner-[0-9a-f-]{36}$/:/^synthetic-learner-[0-9a-f-]{36}$/).test(externalId)||
      (identity.exists&&identity.get('uid')!==r.uid))throw new IntelConflict('Provider identity requires review');
    const prepared=production?production.prepare({enrollmentKey:r.enrollmentKey,dispatchId,courseKey:r.programKey,externalId,email,fullName,approvedAt:Date.parse(now)}):null;
    const raw=prepared?.raw||JSON.stringify({enrollmentKey:r.enrollmentKey,dispatchId,organizationId:'synthetic-org',programId:providerProgramId,externalId,email,fullName,approved:true});
    const digest=prepared?.digest||hash(raw);
    if(!identity.exists)tx.create(identityRef,{uid:r.uid,externalId,createdAt:now});
    tx.create(ledger,{status:'sending',dispatchId,digest,approvedAt:now,approvedBy:role.uid,providerProgramId,externalId,...(production?{bridgeVersion:2}:config?.bridgeVersion===1?{bridgeVersion:1}:{})});
    locks.forEach(l=>tx.create(l,{enrollmentKey:r.enrollmentKey,dispatchId,createdAt:now}));
    tx.create(ref.collection('invitation_events').doc(dispatchId),{kind:'approved',dispatchId,authorUid:role.uid,recordedAt:now});
    tx.update(ref,{revision:r.revision+1,'statuses.invitation':'pending','statusObservedAt.invitation':now});
    return raw;
  });
  if(!claim)return invitationState(db,action.enrollmentKey,production);
  let result;
  if(production){try{const {stage:_,...receipt}=await production.dispatch(claim);result=receipt;}catch{result={status:'review_required' as const};}}
  else result=await send(claim,config!);
  // If persistence fails after dispatch, the durable claim stays sending. Never resend.
  await db.runTransaction(async tx=>{
    const [r,l]=await Promise.all([tx.get(ref),tx.get(ledger)]);
    if(l.get('dispatchId')!==dispatchId||l.get('status')!=='sending')throw new IntelConflict('Dispatch needs review');
    const finishedAt=new Date().toISOString();
    tx.update(ledger,{...result,finishedAt});
    tx.create(ref.collection('invitation_events').doc(randomUUID()),{kind:'provider_result',dispatchId,...result,recordedAt:finishedAt});
    // A concurrent verified provider record must not be overwritten. 201 means created, not sent/accepted.
    const ownsPending=r.get('statuses.invitation')==='pending'&&r.get('statusObservedAt.invitation')===now;
    tx.update(ref,{revision:r.get('revision')+1,...(ownsPending?{'statuses.invitation':result.status==='invitation_created'?'created':result.status==='not_sent'?'failed':'unknown','statusObservedAt.invitation':finishedAt}:{})});
  });
  return invitationState(db,action.enrollmentKey,production);
}
