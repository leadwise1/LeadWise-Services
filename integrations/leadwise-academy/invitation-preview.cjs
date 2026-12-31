'use strict';
// Isolated contract adapter. No network transport or Firebase deployment entrypoint.
const ROOT = 'https://api.coursera.com';
const SYNTHETIC = /^synthetic-[A-Za-z0-9_-]{1,100}$/;
const EMAIL = /^synthetic-[a-z0-9-]{1,80}@example\.invalid$/;
async function previewInvitation(input, transport) {
  if (!input || input.approved !== true ||
      !SYNTHETIC.test(input.organizationId || '') ||
      !SYNTHETIC.test(input.programId || '') ||
      !SYNTHETIC.test(input.externalId || '') ||
      !EMAIL.test(input.email || '') ||
      typeof input.fullName !== 'string' ||
      !/^Synthetic [a-zA-Z ]{1,80}$/.test(input.fullName) ||
      typeof transport !== 'function') {
    throw new Error('Synthetic approved input and mock transport required');
  }
  let auth;
  try {
    auth = await transport(ROOT + '/oauth2/client_credentials/token', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from('synthetic-client:synthetic-secret').toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials',
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    });
    if (auth.status !== 200) return {status:'not_sent', stage:'authentication'};
    const token = (await auth.json()).access_token;
    if (token !== 'synthetic-token') return {status:'not_sent', stage:'authentication'};
    auth = token;
  } catch {
    return {status:'not_sent', stage:'authentication'};
  }
  try {
    const response = await transport(ROOT + '/ent/api/businesses.v1/' +
      encodeURIComponent(input.organizationId) + '/programs/' +
      encodeURIComponent(input.programId) + '/invitations', {
      method: 'POST',
      headers: {Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json'},
      body: JSON.stringify({externalId:input.externalId, fullName:input.fullName,
        email:input.email, sendEmail:true}),
      redirect:'error',
      signal: AbortSignal.timeout(15000)
    });
    // 201 confirms creation only. No enrollment or completion claim.
    if (response.status === 201) return {status:'invitation_created', stage:'invitation'};
    // Never retry automatically, even for conflicts or ambiguous HTTP responses.
    return {status:'review_required', stage:'invitation', httpStatus:response.status};
  } catch {
    return {status:'review_required', stage:'invitation'};
  }
}
module.exports = {previewInvitation};
