'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {previewInvitation} = require('./invitation-preview.cjs');
const request = {approved:true, organizationId:'synthetic-org',programId:'synthetic-data',
  externalId:'synthetic-request-1',fullName:'Synthetic Learner',email:'synthetic-learner@example.invalid'};
function mock(status=201, authStatus=200, token='synthetic-token') {
  const calls=[];
  const transport=async (url, opts)=>{
    calls.push({url,opts});
    if (calls.length===1) return {status:authStatus,json:async()=>({access_token:token})};
    if (status==='throw') throw new Error('simulated timeout');
    return {status};
  };
  return {transport,calls};
}
test('approved fixture reproduces the previously successful contract',async()=>{
  const {transport,calls}=mock();
  assert.deepEqual(await previewInvitation(request,transport),{status:'invitation_created',stage:'invitation'});
  assert.equal(calls.length,2);
  assert.equal(calls[0].url,'https://api.coursera.com/oauth2/client_credentials/token');
  assert.equal(calls[0].opts.body,'grant_type=client_credentials');
  assert.equal(calls[1].url,'https://api.coursera.com/ent/api/businesses.v1/synthetic-org/programs/synthetic-data/invitations');
  assert.deepEqual(JSON.parse(calls[1].opts.body),{externalId:request.externalId,fullName:request.fullName,email:request.email,sendEmail:true});
  assert.equal(calls[1].opts.headers.Authorization,'Bearer synthetic-token');
});
for(const [name,patch] of [['unapproved',{approved:false}],['real email',{email:'person@example.com'}],['real program',{programId:'real-id'}],['missing request id',{externalId:''}],['real organization',{organizationId:'actual-id'}]]) {
  test(name+' blocked before transport',async()=>{
    const {transport,calls}=mock();
    await assert.rejects(previewInvitation({...request,...patch},transport));
    assert.equal(calls.length,0);
  });
}
test('token rejection blocks invitation',async()=>{
  const {transport,calls}=mock(201,401);
  assert.equal((await previewInvitation(request,transport)).status,'not_sent');
  assert.equal(calls.length,1);
});
test('unexpected token blocks invitation',async()=>{
  const {transport,calls}=mock(201,200,'unexpected');
  assert.equal((await previewInvitation(request,transport)).status,'not_sent');
  assert.equal(calls.length,1);
});
for(const status of [409,429,500,'throw']) {
  test('invitation failure '+status+' requires review, no retries',async()=>{
    const {transport,calls}=mock(status);
    assert.equal((await previewInvitation(request,transport)).status,'review_required');
    assert.equal(calls.length,2);
  });
}
