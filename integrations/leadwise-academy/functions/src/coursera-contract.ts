// Official API contract boundary, with a caller-injected transport only.
// No credentials are read from the environment; no automatic network or retries.
export type Transport = (url:string, init:RequestInit)=>Promise<{status:number;json:()=>Promise<unknown>}>;
export type Identity = {externalId:string;fullName:string;email:string};
export type Target = {organizationId:string;programId:string;contractId?:string};
export type Credentials = {clientId:string;clientSecret:string};
export type Receipt = {
  status:'invitation_created'|'not_sent'|'review_required';
  stage:'authentication'|'invitation';httpStatus?:number;
  providerInvitationId?:string;
  reason?:'duplicate'|'permission'|'invalid_response'|'uncertain'|'capacity'|'history_unverified';
};
const ROOT='https://api.coursera.com';
const segment = (v:unknown):v is string => typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
const content = (v:unknown):v is string => typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}(?:~[A-Za-z0-9_-]{1,160})?$/.test(v);
const object = (v:unknown):Record<string,unknown>|undefined => v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:undefined;
const email = (v:unknown):v is string => typeof v==='string'&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const name = (v:unknown):v is string => typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=200&&!/[\u0000-\u001f\u007f]/.test(v);
function validateTarget(v:Target){ if(!segment(v.organizationId)||!segment(v.programId)||(v.contractId!==undefined&&!segment(v.contractId)))throw new Error('Invalid approved provider target'); }
function validateIdentity(v:Identity){ if(!segment(v.externalId)||!email(v.email)||!name(v.fullName))throw new Error('Invalid learner identity'); }
const base = (org:string) => ROOT+'/ent/api/businesses.v1/'+encodeURIComponent(org);
const program = (t:Target) => base(t.organizationId)+'/programs/'+encodeURIComponent(t.programId);
function request(method:string,token:string,body?:unknown):RequestInit{
  return {method,headers:{Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},
    ...(body!==undefined?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(15000)};
}
export async function getToken(credentials:Credentials,transport:Transport):Promise<string>{
  if(!credentials.clientId||!credentials.clientSecret||credentials.clientId.includes(':')||/[\r\n]/.test(credentials.clientId+credentials.clientSecret))throw new Error('Invalid server credentials');
  const response=await transport(ROOT+'/oauth2/client_credentials/token',{method:'POST',headers:{
    Authorization:'Basic '+Buffer.from(credentials.clientId+':'+credentials.clientSecret).toString('base64'),
    'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(response.status!==200)throw new Error('Provider authentication rejected');
  const v=object(await response.json())?.access_token;
  if(typeof v!=='string'||!v||v.length>8192||/[\s\u0000-\u001f]/.test(v))throw new Error('Invalid provider token');
  return v;
}
export function matchingInvitation(value:unknown,target:Target,identity:Identity):string|undefined{
  const v=object(value);
  const id=target.programId+'~'+identity.externalId;
  // Contract declares a string externalId. Do not silently coerce numeric IDs.
  return v?.id===id&&v.programId===target.programId&&v.externalId===identity.externalId&&
    email(v.email)&&v.email.toLowerCase()===identity.email.toLowerCase()&&v.fullName===identity.fullName?id:undefined;
}
export async function createInvitation(target:Target,identity:Identity,credentials:Credentials,transport:Transport):Promise<Receipt>{
  validateTarget(target);validateIdentity(identity);
  let token:string;
  try{token=await getToken(credentials,transport);}catch{return {status:'not_sent',stage:'authentication'};}
  return createInvitationWithToken(target,identity,token,transport);
}
export async function createInvitationWithToken(target:Target,identity:Identity,token:string,transport:Transport):Promise<Receipt>{
  validateTarget(target);validateIdentity(identity);
  try{
    const url=program(target)+'/invitations'+(target.contractId?'?contractId='+encodeURIComponent(target.contractId):'');
    const res=await transport(url,request('POST',token,{...identity,sendEmail:true}));
    if(res.status===201){
      const id=matchingInvitation(await res.json(),target,identity);
      return id?{status:'invitation_created',stage:'invitation',httpStatus:201,providerInvitationId:id}:
        {status:'review_required',stage:'invitation',httpStatus:201,reason:'invalid_response'};
    }
    // Coursera documents existing invitation as 400 with this errorCode, not just 409.
    let reason:Receipt['reason']='uncertain';
    if(res.status===401||res.status===403)reason='permission';
    if(res.status===400){
      try{if(object(await res.json())?.errorCode==='PROGRAM_INVITEE_ERROR_EXISTING_INVITATION_FOR_EMAIL')reason='duplicate';}catch{/* do not persist raw error */}
    }
    return {status:'review_required',stage:'invitation',httpStatus:res.status,reason};
  }catch{return {status:'review_required',stage:'invitation',reason:'uncertain'};}
}
// Private read-side contract. Membership is access evidence, not course enrollment.
export async function getMembership(target:Target,externalId:string,token:string,transport:Transport){
  validateTarget(target);if(!segment(externalId))throw new Error('Invalid learner ID');
  const id=target.programId+'~'+externalId;
  const res=await transport(program(target)+'/memberships/'+encodeURIComponent(target.programId)+'~'+encodeURIComponent(externalId),request('GET',token));
  if(res.status===404)return {status:'not_found' as const};
  if(res.status!==200)throw new Error('Membership query rejected');
  const elements=object(await res.json())?.elements;
  if(!Array.isArray(elements)||elements.length!==1)throw new Error('Ambiguous provider membership');
  const row=object(elements[0]);
  if(row?.id!==id||row.externalId!==externalId||row.programId!==target.programId)throw new Error('Membership identity mismatch');
  return {status:'member' as const,providerMembershipId:id};
}
export type CatalogBinding = Target & {courseKey:string;contentId:string;contentType:'Specialization'|'LearningPath'};
export type CatalogRecord = {contentId:string;contentType:string;programIds:string[]};
// Explicit mapping, never title matching or broad program membership as proof.
// Catalog is a server-owned snapshot; a verifier must approve the chosen exact content.
export function validateCatalogBindings(bindings:CatalogBinding[],catalog:CatalogRecord[],programIds:string[],organizationId:string){
  if(!segment(organizationId)||!Array.isArray(bindings)||bindings.length>100)throw new Error('Invalid catalog mapping');
  const keys=new Set<string>(),targets=new Set<string>();
  for(const b of bindings){
    validateTarget(b);
    const targetKey=JSON.stringify([b.programId,b.contentType,b.contentId]);
    if(b.organizationId!==organizationId||!segment(b.courseKey)||!content(b.contentId)||
      !['Specialization','LearningPath'].includes(b.contentType)||
      (b.contentType==='LearningPath'&&!b.contentId.startsWith(b.programId+'~'))||
      !programIds.includes(b.programId)||keys.has(b.courseKey)||targets.has(targetKey)||
      catalog.filter(c=>c.contentId===b.contentId&&c.contentType===b.contentType&&c.programIds.includes(b.programId)).length!==1)throw new Error('Missing, duplicate or ambiguous catalog mapping');
    keys.add(b.courseKey);targets.add(targetKey);
  }
  return new Map(bindings.map(b=>[b.courseKey,Object.freeze({...b})]));
}
export type LearningObservation={contentId:string;contentType:'Specialization'|'LearningPath';providerRecordId:string;
  enrolledAt:number;completedAt?:number;progress?:number;lastActivityAt?:number;isCompleted:boolean};
const timestamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
// Only the explicitly mapped whole credential/path and exact identity count.
// Repeated attempts or legacy records must still be explicitly correlated by staff.
export async function getMappedLearningEvidence(target:CatalogBinding,externalId:string,token:string,transport:Transport,
  attemptNotBefore:number,observedAt:number):Promise<LearningObservation[]>{
  validateTarget(target);if(!segment(externalId)||!content(target.contentId)||!['Specialization','LearningPath'].includes(target.contentType)||
    (target.contentType==='LearningPath'&&!target.contentId.startsWith(target.programId+'~'))||
    !timestamp(attemptNotBefore)||!timestamp(observedAt)||attemptNotBefore>observedAt)throw new Error('Invalid evidence scope');
  const seen=new Set<string>();const found:LearningObservation[]=[];let start='0',retrieved=0,total:number|undefined;
  for(let page=0;page<20;page++){
    if(seen.has(start))throw new Error('Repeated report cursor');seen.add(start);
    const query=new URLSearchParams({q:'byUserProgramId',programId:target.programId,externalId,includeS12n:'true',start,limit:'100'});
    const res=await transport(base(target.organizationId)+'/enrollmentReports?'+query,request('GET',token));
    if(res.status!==200)throw new Error('Enrollment report rejected');
    const response=object(await res.json());
    if(!Array.isArray(response?.elements)||response.elements.length>100)throw new Error('Invalid enrollment report');
    for(const item of response.elements){
      const r=object(item);
      if(!r||r.externalId!==externalId||r.programId!==target.programId)throw new Error('Report identity mismatch');
      if(r.contentId!==target.contentId||r.contentType!==target.contentType)continue;
      const id=externalId+'~'+target.contentType+'~'+target.contentId;
      if(r.id!==id||!timestamp(r.enrolledAt)||r.enrolledAt>observedAt||typeof r.isCompleted!=='boolean')throw new Error('Invalid target evidence');
      if(r.enrolledAt<attemptNotBefore||r.membershipState!=='MEMBER')continue;
      if(target.contractId&&r.contractId!==target.contractId)throw new Error('Report contract mismatch');
      if(r.isCompleted&&(!timestamp(r.completedAt)||r.completedAt<r.enrolledAt||r.completedAt>observedAt))throw new Error('Invalid completion timestamp');
      const progress=r.overallProgress;
      if(progress!==undefined&&(!Number.isInteger(progress)||Number(progress)<0||Number(progress)>100))throw new Error('Invalid progress');
      found.push({contentId:target.contentId,contentType:target.contentType,providerRecordId:id,enrolledAt:r.enrolledAt,isCompleted:r.isCompleted,
        ...(r.isCompleted?{completedAt:r.completedAt as number}:{}),...(typeof progress==='number'?{progress}:{}),
        ...(timestamp(r.lastActivityAt)&&r.lastActivityAt>=r.enrolledAt&&r.lastActivityAt<=observedAt?{lastActivityAt:r.lastActivityAt}:{})});
      if(found.length>1)throw new Error('Ambiguous mapped enrollment; manual review');
    }
    const paging=object(response.paging);
    if(!paging||!Number.isSafeInteger(paging.total)||Number(paging.total)<0)throw new Error('Missing report pagination total');
    if(total===undefined)total=Number(paging.total);
    if(total!==paging.total)throw new Error('Report total changed');
    retrieved+=response.elements.length;
    if(retrieved>total)throw new Error('Report total exceeded');
    const next=paging.next;
    if(next===undefined||next===null||next===''){if(retrieved!==total)throw new Error('Incomplete enrollment report');return found;}
    if((typeof next!=='string'&&typeof next!=='number')||!/^\d{1,10}$/.test(String(next))||Number(next)<=Number(start))throw new Error('Invalid report cursor');
    start=String(next);
  }
  throw new Error('Enrollment report page limit exceeded');
}

// Read-only pending-invitation reconciliation candidate. A missing pending row
// does not mean an invite was never created (it may have been accepted).
export async function findPendingInvitation(target:Target,identity:Identity,token:string,transport:Transport,
  notBefore:number,observedAt:number){
  validateTarget(target);validateIdentity(identity);
  if(!timestamp(notBefore)||!timestamp(observedAt)||notBefore>observedAt)throw new Error('Invalid invitation observation window');
  let start=0,retrieved=0,total:number|undefined;
  let found:{providerInvitationId:string;createdAt:number}|undefined;
  for(let page=0;page<20;page++){
    const q=new URLSearchParams({start:String(start),limit:'100'});
    const res=await transport(program(target)+'/invitations?'+q,request('GET',token));
    if(res.status!==200)throw new Error('Pending invitation query rejected');
    const response=object(await res.json()),paging=object(response?.paging);
    if(!Array.isArray(response?.elements)||response.elements.length>100||!paging||!Number.isSafeInteger(paging.total)||Number(paging.total)<0)throw new Error('Invalid pending invitation page');
    if(total===undefined)total=Number(paging.total);
    if(total!==paging.total)throw new Error('Pending invitation total changed');
    for(const item of response.elements){
      const r=object(item);
      if(!r||r.programId!==target.programId||!email(r.email))throw new Error('Invalid pending invitation row');
      if(r.externalId!==identity.externalId&&r.email.toLowerCase()!==identity.email.toLowerCase())continue;
      const id=matchingInvitation(r,target,identity);
      if(!id||!timestamp(r.createdAt)||r.createdAt<notBefore||r.createdAt>observedAt||found)throw new Error('Invitation correlation requires review');
      found={providerInvitationId:id,createdAt:r.createdAt};
    }
    retrieved+=response.elements.length;
    if(retrieved>total)throw new Error('Pending invitation count exceeded');
    const next=paging.next;
    if(next===undefined||next===null||next===''){
      if(retrieved!==total)throw new Error('Incomplete pending invitation list');
      return found?{status:'matched' as const,...found}:{status:'not_found' as const};
    }
    if((typeof next!=='string'&&typeof next!=='number')||!/^\d{1,10}$/.test(String(next))||Number(next)<=start)throw new Error('Invalid pending invitation cursor');
    start=Number(next);
  }
  throw new Error('Pending invitation page limit exceeded');
}
