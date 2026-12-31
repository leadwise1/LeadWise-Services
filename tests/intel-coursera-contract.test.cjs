const test=require('node:test');
const assert=require('node:assert/strict');
const {createInvitation,getMembership,getMappedLearningEvidence,validateCatalogBindings,getToken}=require('../integrations/leadwise-academy/functions/src/coursera-contract.ts');
const target={organizationId:'synthetic-org',programId:'synthetic-program',contractId:'synthetic-contract'};
const identity={externalId:'synthetic-learner-1',fullName:'Synthetic Learner',email:'learner@example.invalid'};
const creds={clientId:'test-client',clientSecret:'test-secret'};
const id=target.programId+'~'+identity.externalId;
const receipt={...identity,id,programId:target.programId};
const binding={...target,courseKey:'data-analytics',contentType:'LearningPath',contentId:target.programId+'~collection'};
const catalog=[{contentId:binding.contentId,contentType:binding.contentType,programIds:[target.programId]}];
const report={id:identity.externalId+'~'+binding.contentType+'~'+binding.contentId,externalId:identity.externalId,programId:target.programId,
  contentType:binding.contentType,contentId:binding.contentId,contractId:target.contractId,membershipState:'MEMBER',enrolledAt:2000,
  isCompleted:true,completedAt:3000,overallProgress:100,email:identity.email,fullName:identity.fullName};
const response=(status,body)=>({status,json:async()=>body});
function mock(items){
  const calls=[];return {calls,transport:async(url,opts)=>{
    calls.push({url,opts});
    const item=items[calls.length-1];
    if(!item||item instanceof Error)throw item||new Error('Unexpected call');
    return item;
  }};
}
function invitation(result,token=response(200,{access_token:'test-token'})){
  return mock([token,result]);
}
test('201 validates exact identity and stores only provider record id',async()=>{
  const m=invitation(response(201,receipt));
  const r=await createInvitation(target,identity,creds,m.transport);
  assert.deepEqual(r,{status:'invitation_created',stage:'invitation',httpStatus:201,providerInvitationId:id});
  assert.equal(m.calls[0].url,'https://api.coursera.com/oauth2/client_credentials/token');
  assert.equal(m.calls[1].url,'https://api.coursera.com/ent/api/businesses.v1/synthetic-org/programs/synthetic-program/invitations?contractId=synthetic-contract');
  assert.deepEqual(JSON.parse(m.calls[1].opts.body),{...identity,sendEmail:true});
  assert.equal(m.calls[1].opts.redirect,'error');
  assert.equal(m.calls.length,2);
});
for (const [label,payload] of [['empty',{}],['wrong program',{...receipt,programId:'another'}],['wrong external id',{...receipt,externalId:'different'}],['wrong email',{...receipt,email:'other@example.invalid'}],['wrong composite id',{...receipt,id:'different'}],['wrong name',{...receipt,fullName:'Synthetic Other'}]]){
  test('malformed 201 '+label+' requires review',async()=>{
    const m=invitation(response(201,payload));
    const r=await createInvitation(target,identity,creds,m.transport);
    assert.equal(r.status,'review_required');assert.equal(r.reason,'invalid_response');assert.equal(m.calls.length,2);
  });
}
for(const [code,body,reason] of [[400,{errorCode:'PROGRAM_INVITEE_ERROR_EXISTING_INVITATION_FOR_EMAIL',message:identity.email},'duplicate'],[403,{},'permission'],[401,{},'permission'],[409,{},'uncertain'],[500,{},'uncertain'],[429,{},'uncertain']]){
  test('provider '+code+' classified, no retry or private error',async()=>{
    const m=invitation(response(code,body));const r=await createInvitation(target,identity,creds,m.transport);
    assert.equal(r.status,'review_required');assert.equal(r.reason,reason);assert.equal(m.calls.length,2);
    assert.ok(!JSON.stringify(r).includes(identity.email));
  });
}
test('network timeout after POST never retries',async()=>{const m=invitation(new Error('timeout'));assert.equal((await createInvitation(target,identity,creds,m.transport)).status,'review_required');assert.equal(m.calls.length,2);});
test('authentication failure never invokes invitation',async()=>{const m=invitation(response(201,receipt),response(401,{}));assert.equal((await createInvitation(target,identity,creds,m.transport)).status,'not_sent');assert.equal(m.calls.length,1);});
test('invalid token rejected',async()=>{const m=mock([response(200,{access_token:'bad\nvalue'})]);await assert.rejects(getToken(creds,m.transport));});
test('invalid identities or path injection blocked before calls',async()=>{const m=mock([]);await assert.rejects(createInvitation({...target,programId:'../other'},identity,creds,m.transport));await assert.rejects(createInvitation(target,{...identity,email:'not-email'},creds,m.transport));assert.equal(m.calls.length,0);});
test('membership identity validated, not enrollment',async()=>{const m=mock([response(200,{elements:[receipt]})]);assert.deepEqual(await getMembership(target,identity.externalId,'token',m.transport),{status:'member',providerMembershipId:id});assert.match(m.calls[0].url,/memberships\/synthetic-program~synthetic-learner-1$/);});
test('membership mismatch rejected',async()=>{const m=mock([response(200,{elements:[{...receipt,externalId:'other'}]})]);await assert.rejects(getMembership(target,identity.externalId,'token',m.transport));});
test('explicit mapping must have a matching unique catalog entry',()=>{assert.equal(validateCatalogBindings([binding],catalog,[target.programId],target.organizationId).get('data-analytics').contentId,binding.contentId);assert.throws(()=>validateCatalogBindings([binding],[],[target.programId],target.organizationId));assert.throws(()=>validateCatalogBindings([binding,binding],catalog,[target.programId],target.organizationId));});
test('exact whole-path evidence projected privately, not course evidence',async()=>{
  const m=mock([response(200,{elements:[{...report,contentType:'Course',contentId:'module'},report],paging:{total:2}})]);
  const r=await getMappedLearningEvidence(binding,identity.externalId,'token',m.transport,1000,4000);
  assert.equal(r.length,1);assert.equal(r[0].isCompleted,true);assert.equal(r[0].completedAt,3000);
  assert.ok(!JSON.stringify(r).includes(identity.email));assert.match(m.calls[0].url,/q=byUserProgramId/);
});
test('course-only and pre-attempt records do not establish completion',async()=>{const m=mock([response(200,{elements:[{...report,contentType:'Course'},{...report,enrolledAt:999}],paging:{total:2}})]);assert.deepEqual(await getMappedLearningEvidence(binding,identity.externalId,'token',m.transport,1000,4000),[]);});
test('missing completion timestamp rejected',async()=>{const m=mock([response(200,{elements:[{...report,completedAt:null}],paging:{total:1}})]);await assert.rejects(getMappedLearningEvidence(binding,identity.externalId,'token',m.transport,1000,4000));});
test('wrong learner or program rejected',async()=>{const m=mock([response(200,{elements:[{...report,externalId:'other'}],paging:{total:1}})]);await assert.rejects(getMappedLearningEvidence(binding,identity.externalId,'token',m.transport,1000,4000));});
test('progress 100 not equivalent to completion',async()=>{const m=mock([response(200,{elements:[{...report,isCompleted:false,completedAt:null}],paging:{total:1}})]);const r=await getMappedLearningEvidence(binding,identity.externalId,'token',m.transport,1000,4000);assert.equal(r[0].isCompleted,false);});
test('pagination follows cursor, repeated target or cursor rejected',async()=>{const m=mock([response(200,{elements:[],paging:{next:'100',total:1}}),response(200,{elements:[report],paging:{total:1}})]);assert.equal((await getMappedLearningEvidence(binding,identity.externalId,'token',m.transport,1000,4000)).length,1);assert.match(m.calls[1].url,/start=100/);const b=mock([response(200,{elements:[report],paging:{next:100,total:2}}),response(200,{elements:[report],paging:{total:2}})]);await assert.rejects(getMappedLearningEvidence(binding,identity.externalId,'token',b.transport,1000,4000));const c=mock([response(200,{elements:[],paging:{next:'0',total:1}})]);await assert.rejects(getMappedLearningEvidence(binding,identity.externalId,'token',c.transport,1000,4000));});

test('incomplete report does not return evidence',async()=>{const m=mock([response(200,{elements:[report],paging:{total:2}})]);await assert.rejects(getMappedLearningEvidence(binding,identity.externalId,'token',m.transport,1000,4000),/Incomplete/);});
const {findPendingInvitation}=require('../integrations/leadwise-academy/functions/src/coursera-contract.ts');
test('pending invitation exact identity and timestamp, read only',async()=>{
  const m=mock([response(200,{elements:[{...receipt,createdAt:2000}],paging:{total:1}})]);
  assert.deepEqual(await findPendingInvitation(target,identity,'token',m.transport,1000,3000),{status:'matched',providerInvitationId:id,createdAt:2000});
  assert.equal(m.calls[0].opts.method,'GET');
});
test('pending invitation email collision with another external ID requires review',async()=>{
  const m=mock([response(200,{elements:[{...receipt,externalId:'other',createdAt:2000}],paging:{total:1}})]);
  await assert.rejects(findPendingInvitation(target,identity,'token',m.transport,1000,3000));
});
test('absent pending invitation is not proof of a failed send',async()=>{
  const m=mock([response(200,{elements:[],paging:{total:0}})]);
  assert.deepEqual(await findPendingInvitation(target,identity,'token',m.transport,1000,3000),{status:'not_found'});
  assert.equal(m.calls.length,1);
});
