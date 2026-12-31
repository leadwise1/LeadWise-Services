const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign,randomUUID}=require('node:crypto');
const {probeConfig,federationConfig,mintIdentityToken,verifyGoogleIdentity,handleIdentityProbe,runIdentityProbe,academyProject,servicesProject,proposedInvoker,stsUrl,googleJwksUrl}=require('../integrations/leadwise-academy/functions/src/production-identity.ts');
const {registerHooks}=require('node:module');
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&!/\.[cm]?[jt]s$/.test(s)){try{return n(s,c);}catch{return n(s+'.ts',c);}}return n(s,c);}});
const {verifyAcademyServiceIdentity}=require('../src/lib/intel/academy-production-auth.ts');
const now=1700000000000,sec=now/1000;
const config={audience:'https://academyidentityprobe-abc123-uc.a.run.app',invokerEmail:proposedInvoker,invokerSubject:'123456789012345678901',providerAudience:'//iam.googleapis.com/projects/694871979702/locations/global/workloadIdentityPools/intel-vercel/providers/intel-prod'};
const env={INTEL_ACADEMY_IDENTITY_PROBE_ENABLED:'true',INTEL_ACADEMY_PROBE_AUDIENCE:config.audience,INTEL_ACADEMY_INVOKER_EMAIL:config.invokerEmail,INTEL_ACADEMY_INVOKER_SUBJECT:config.invokerSubject,INTEL_ACADEMY_WIF_PROVIDER:config.providerAudience,VERCEL_ENV:'production'};
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const stranger=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'synthetic-key',alg:'RS256',use:'sig'};
const claims={iss:'https://accounts.google.com',aud:config.audience,sub:config.invokerSubject,email:config.invokerEmail,email_verified:true,iat:sec,exp:sec+3600};
const part=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function jwt(patch={},head={},key=privateKey){
 const body=part({alg:'RS256',kid:'synthetic-key',typ:'JWT',...head})+'.'+part({...claims,...patch});
 return body+'.'+sign('RSA-SHA256',Buffer.from(body),key).toString('base64url');
}
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
function fixture(){
 const calls=[];let token=jwt();
 const transport=async(url,init)=>{
   calls.push({url,init});assert.equal(init.redirect,'error');
   if(url===stsUrl)return json({token_type:'Bearer',access_token:'synthetic-sts-access-token'});
   if(url.startsWith('https://iamcredentials.googleapis.com/'))return json({token});
   if(url===googleJwksUrl)return json({keys:[jwk]});
   if(url===config.audience){
     const r=await handleIdentityProbe(init.body,init.headers.Authorization,config,transport,now);return json(r.body,r.code);
   }
   throw new Error('Unexpected network destination');
 };
 return {calls,transport,setToken:t=>{token=t;}};
}
test('readiness gates require exact projects, explicit toggle, candidate principal, no emulator or preview',async()=>{
 assert.deepEqual(federationConfig(servicesProject,env),config);
 assert.equal(probeConfig(academyProject,env).audience,config.audience);
 for(const patch of [{VERCEL_ENV:'preview'},{INTEL_ACADEMY_IDENTITY_PROBE_ENABLED:'false'},{FIRESTORE_EMULATOR_HOST:'localhost:8080'},{INTEL_ACADEMY_WIF_PROVIDER:config.providerAudience.replace('694871979702','123456789012')},{INTEL_ACADEMY_PROBE_AUDIENCE:'https://bad.example.com'},{INTEL_ACADEMY_INVOKER_EMAIL:'owner@example.com'}])assert.throws(()=>federationConfig(servicesProject,{...env,...patch}));
 assert.throws(()=>probeConfig(servicesProject,env));assert.throws(()=>probeConfig(academyProject,{...env,FUNCTIONS_EMULATOR:'true'}));
 let read=0;await assert.rejects(verifyAcademyServiceIdentity(servicesProject,async()=>{read++;return jwt();},fixture().transport,{...env,VERCEL_ENV:'preview'}));assert.equal(read,0);
});
test('WIF uses fixed STS and IAM endpoints, OIDC audience and includeEmail, without credential persistence',async()=>{
 const f=fixture();assert.equal(await mintIdentityToken(config,jwt(),f.transport),jwt());
 assert.equal(f.calls.length,2);const a=f.calls[0],b=f.calls[1];
 const body=new URLSearchParams(a.init.body);assert.equal(body.get('audience'),config.providerAudience);assert.equal(body.get('subject_token_type'),'urn:ietf:params:oauth:token-type:jwt');
 assert.equal(b.url,'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+encodeURIComponent(proposedInvoker)+':generateIdToken');
 assert.deepEqual(JSON.parse(b.init.body),{audience:config.audience,includeEmail:true});
 assert.equal(b.init.headers.Authorization,'Bearer synthetic-sts-access-token');
});
test('wrong provider, malformed token and STS rejection do not reach IAM',async()=>{
 const f=fixture();await assert.rejects(mintIdentityToken({...config,providerAudience:'https://wrong.example'},jwt(),f.transport));await assert.rejects(mintIdentityToken(config,'bad-token',f.transport));assert.equal(f.calls.length,0);
 let calls=0;await assert.rejects(mintIdentityToken(config,jwt(),async()=>{calls++;return json({},403);}));assert.equal(calls,1);
});
test('Google RSA signature, exact audience and service account numeric subject are checked',async()=>{
 const f=fixture();assert.equal(await verifyGoogleIdentity('Bearer '+jwt(),config,f.transport,now),true);
 assert.equal(f.calls[0].url,googleJwksUrl);
 for(const patch of [{aud:'https://other.a.run.app'},{sub:'123456789012345678902'},{email:'other@example.com'},{email_verified:false},{iss:'https://fake.example'},{exp:sec},{iat:sec+300},{nbf:sec+60},{exp:sec+7200}])await assert.rejects(verifyGoogleIdentity('Bearer '+jwt(patch),config,f.transport,now));
 assert.equal(f.calls.length,1);
 await assert.rejects(verifyGoogleIdentity('Bearer '+jwt({}, {},stranger.privateKey),config,f.transport,now));
 await assert.rejects(verifyGoogleIdentity('Bearer '+jwt({}, {jku:'https://evil.example'}),config,f.transport,now));
 await assert.rejects(verifyGoogleIdentity('Bearer '+jwt({}, {alg:'none'}),config,f.transport,now));
});
test('probe accepts only nonce and never accepts learner or dispatch data',async()=>{
 const f=fixture(),nonce=randomUUID(),data={version:1,operation:'identity-probe',nonce};
 assert.equal((await handleIdentityProbe(JSON.stringify(data),'Bearer '+jwt(),config,f.transport,now)).body.nonce,nonce);
 assert.equal((await handleIdentityProbe(JSON.stringify({...data,email:'learner@synthetic.invalid'}),'Bearer '+jwt(),config,f.transport,now)).code,400);
 assert.equal((await handleIdentityProbe(JSON.stringify({...data,operation:'dispatch'}),'Bearer '+jwt(),config,f.transport,now)).code,400);
 assert.equal((await handleIdentityProbe(JSON.stringify(data),'Bearer '+jwt({aud:'https://wrong.a.run.app'}),config,f.transport,now)).code,403);
});
test('complete mock WIF flow reaches private probe using dual headers and correlates reply',async()=>{
 const f=fixture();assert.deepEqual(await verifyAcademyServiceIdentity(servicesProject,async()=>jwt(),f.transport,env),{authenticated:true,academyProject});
 const call=f.calls.find(c=>c.url===config.audience);assert.equal(call.init.headers.Authorization,call.init.headers['X-Serverless-Authorization']);
 assert.deepEqual(f.calls.map(x=>x.url),[stsUrl,'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+encodeURIComponent(proposedInvoker)+':generateIdToken',config.audience,googleJwksUrl]);
 const mismatch=async(url,opts)=>url===config.audience?json({version:1,operation:'identity-probe',academyProject,nonce:randomUUID()}):f.transport(url,opts);
 await assert.rejects(runIdentityProbe(config,jwt(),mismatch));
});
