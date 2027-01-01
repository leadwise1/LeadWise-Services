// Keyless service identity candidate. An authentication probe ONLY: no data or provider access.
import { createPublicKey, verify, randomUUID } from 'node:crypto';

export const academyProject='leadwise-foundation-academy';
export const servicesProject='leadwise-services-rule';
export const academyProjectNumber='694871979702';
export const proposedInvoker='intel-academy-invoker@'+academyProject+'.iam.gserviceaccount.com';
export const stsUrl='https://sts.googleapis.com/v1/token';
export const googleJwksUrl='https://www.googleapis.com/oauth2/v3/certs';
const tokenPattern=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const object=(v:unknown):Record<string,unknown>|undefined=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:undefined;
const validJwt=(v:unknown):v is string=>typeof v==='string'&&v.length<=16384&&tokenPattern.test(v);
const providerPattern=new RegExp('^//iam\\.googleapis\\.com/projects/'+academyProjectNumber+'/locations/global/workloadIdentityPools/[a-z][a-z0-9-]{3,31}/providers/[a-z][a-z0-9-]{3,31}$');
const validRunAudience=(v:unknown):v is string=>typeof v==='string'&&/^https:\/\/(?:academyidentityprobe|academyproductionbridge)-(?:[a-z0-9-]{4,100}\.a|694871979702\.us-south1)\.run\.app$/.test(v);
const validId=(v:unknown):v is string=>typeof v==='string'&&/^\d{15,30}$/.test(v);
const noEmulator=(env:NodeJS.ProcessEnv)=>!env.FIRESTORE_EMULATOR_HOST&&!env.FIREBASE_AUTH_EMULATOR_HOST&&env.FUNCTIONS_EMULATOR!=='true';
export type ProbeConfig={audience:string;invokerEmail:string;invokerSubject:string};
export function probeConfig(project:string,env:NodeJS.ProcessEnv=process.env):ProbeConfig{
  const audience=env.INTEL_ACADEMY_PROBE_AUDIENCE,invokerEmail=env.INTEL_ACADEMY_INVOKER_EMAIL,invokerSubject=env.INTEL_ACADEMY_INVOKER_SUBJECT;
  if(project!==academyProject||!noEmulator(env)||env.INTEL_ACADEMY_IDENTITY_PROBE_ENABLED!=='true'||(!validRunAudience(audience)||!audience.startsWith('https://academyidentityprobe-'))||invokerEmail!==proposedInvoker||!validId(invokerSubject))throw new Error('Identity probe disabled');
  return {audience,invokerEmail,invokerSubject};
}
function requireConfig(c:ProbeConfig){
  if(!validRunAudience(c.audience)||c.invokerEmail!==proposedInvoker||!validId(c.invokerSubject))throw new Error('Invalid identity scope');
}
export type FederationConfig=ProbeConfig&{providerAudience:string};
export function federationConfig(project:string,env:NodeJS.ProcessEnv=process.env):FederationConfig{
  const providerAudience=env.INTEL_ACADEMY_WIF_PROVIDER||'';
  if(project!==servicesProject||!noEmulator(env)||env.INTEL_ACADEMY_IDENTITY_PROBE_ENABLED!=='true'||env.VERCEL_ENV!=='production'||!providerPattern.test(providerAudience))throw new Error('Federation probe disabled');
  const audience=env.INTEL_ACADEMY_PROBE_AUDIENCE,invokerEmail=env.INTEL_ACADEMY_INVOKER_EMAIL,invokerSubject=env.INTEL_ACADEMY_INVOKER_SUBJECT;
  if((!validRunAudience(audience)||!audience.startsWith('https://academyidentityprobe-'))||invokerEmail!==proposedInvoker||!validId(invokerSubject))throw new Error('Invalid identity scope');
  return {audience,invokerEmail,invokerSubject,providerAudience};
}
type Fetcher=typeof fetch;
async function responseObject(response:Response){
  if(response.status!==200)throw new Error('Identity service rejected request');
  const raw=await response.text();if(Buffer.byteLength(raw)>65536)throw new Error('Identity response too large');
  const parsed=object(JSON.parse(raw));if(!parsed)throw new Error('Invalid identity response');
  return parsed;
}
function post(headers:Record<string,string>,body:string):RequestInit{
  return {method:'POST',headers,body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)};
}
// Subject token must be supplied by the server-side Vercel workload token provider.
// The STS provider must independently require exact team/project IDs and production environment.
export async function mintIdentityToken(config:FederationConfig,subjectToken:string,transport:Fetcher){
  requireConfig(config);
  if(!providerPattern.test(config.providerAudience)||!validJwt(subjectToken))throw new Error('Invalid federation input');
  const sts=await responseObject(await transport(stsUrl,post({'Content-Type':'application/x-www-form-urlencoded'},new URLSearchParams({
    audience:config.providerAudience,grant_type:'urn:ietf:params:oauth:grant-type:token-exchange',
    requested_token_type:'urn:ietf:params:oauth:token-type:access_token',subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
    subject_token:subjectToken,scope:'https://www.googleapis.com/auth/cloud-platform'
  }).toString())));
  const access=sts.access_token;
  if(typeof access!=='string'||access.length<1||access.length>16384||!/^[-A-Za-z0-9._~+/=]+$/.test(access)||sts.token_type!=='Bearer')throw new Error('Invalid exchange response');
  const url='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+encodeURIComponent(config.invokerEmail)+':generateIdToken';
  const id=await responseObject(await transport(url,post({'Content-Type':'application/json',Authorization:'Bearer '+access},JSON.stringify({audience:config.audience,includeEmail:true}))));
  if(!validJwt(id.token))throw new Error('Invalid identity token response');
  return id.token;
}
function decodePart(part:string){
  const decoded=Buffer.from(part,'base64url');
  if(decoded.toString('base64url')!==part)throw new Error('Noncanonical token encoding');
  const v=object(JSON.parse(decoded.toString('utf8')));if(!v)throw new Error('Invalid token');
  return v;
}
// Verify with Google's fixed JWKS origin; caller cannot supply a key URL or issuer.
// On invalid claims, fail before any key discovery. Cloud Run IAM independently checks invoker access.
export async function verifyGoogleIdentity(authorization:string,config:ProbeConfig,transport:Fetcher,now=Date.now()){
  requireConfig(config);
  const token=authorization.startsWith('Bearer ')?authorization.slice(7):'';
  if(!validJwt(token))throw new Error('Invalid authorization');
  const [h,p,s]=token.split('.'),head=decodePart(h),claims=decodePart(p);
  const seconds=Math.floor(now/1000);
  if(head.alg!=='RS256'||typeof head.kid!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(head.kid)||head.crit!==undefined||
    head.jku!==undefined||head.jwk!==undefined||head.x5u!==undefined||
    claims.iss!=='https://accounts.google.com'||claims.aud!==config.audience||claims.sub!==config.invokerSubject||
    claims.email!==config.invokerEmail||claims.email_verified!==true||!Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.exp)||
    (claims.iat as number)>seconds+30||(claims.exp as number)<=seconds||(claims.exp as number)-(claims.iat as number)>3700||
    (claims.exp as number)<=(claims.iat as number)||(claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||(claims.nbf as number)>seconds)))throw new Error('Identity not authorized');
  const jwks=await responseObject(await transport(googleJwksUrl,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)}));
  const candidates=Array.isArray(jwks.keys)?jwks.keys.filter(k=>{const v=object(k);return !!v&&v.kid===head.kid&&v.kty==='RSA'&&v.alg==='RS256'&&v.use==='sig'&&typeof v.n==='string'&&typeof v.e==='string';}):[];
  if(candidates.length!==1)throw new Error('Signing key unavailable');
  const k=candidates[0],key=createPublicKey({key:{kty:'RSA',n:k.n,e:k.e},format:'jwk'});
  if((key.asymmetricKeyDetails?.modulusLength||0)<2048||!verify('RSA-SHA256',Buffer.from(h+'.'+p),key,Buffer.from(s,'base64url')))throw new Error('Signature invalid');
  return true;
}
const nonceValid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
export async function handleIdentityProbe(raw:string,authorization:string,config:ProbeConfig,transport:Fetcher,now=Date.now()){
  if(!config.audience.startsWith('https://academyidentityprobe-'))return {code:403,body:{error:'Not authorized'}};
  if(Buffer.byteLength(raw)>512)return {code:400,body:{error:'Invalid probe'}};
  try{await verifyGoogleIdentity(authorization,config,transport,now);}catch{return {code:403,body:{error:'Not authorized'}};}
  try{
    const v=object(JSON.parse(raw));if(!v||Object.keys(v).sort().join(',')!=='nonce,operation,version'||v.version!==1||v.operation!=='identity-probe'||!nonceValid(v.nonce))throw new Error('Invalid probe');
    return {code:200,body:{version:1,operation:'identity-probe',nonce:v.nonce,academyProject}};
  }catch{return {code:400,body:{error:'Invalid probe'}};}
}
// This operation has no dispatch capability, and never accepts learner information.
export async function runIdentityProbe(config:FederationConfig,subjectToken:string,transport:Fetcher){
  if(!config.audience.startsWith('https://academyidentityprobe-'))throw new Error('Identity probe audience required');
  const idToken=await mintIdentityToken(config,subjectToken,transport);
  const nonce=randomUUID(),raw=JSON.stringify({version:1,operation:'identity-probe',nonce});
  // Cloud Run validates X-Serverless-Authorization; retain the signed bearer for application verification.
  const reply=await responseObject(await transport(config.audience,post({'Content-Type':'application/json','X-Serverless-Authorization':'Bearer '+idToken,Authorization:'Bearer '+idToken},raw)));
  if(Object.keys(reply).sort().join(',')!=='academyProject,nonce,operation,version'||reply.version!==1||reply.operation!=='identity-probe'||reply.nonce!==nonce||reply.academyProject!==academyProject)throw new Error('Probe correlation failed');
  return {authenticated:true,academyProject};
}

export function productionBridgeIdentity(project:string,side:'services'|'academy',env:NodeJS.ProcessEnv=process.env):ProbeConfig{
  const audience=env.INTEL_ACADEMY_BRIDGE_AUDIENCE,invokerEmail=env.INTEL_ACADEMY_INVOKER_EMAIL,invokerSubject=env.INTEL_ACADEMY_INVOKER_SUBJECT;
  if(project!==(side==='services'?servicesProject:academyProject)||!noEmulator(env)||env.INTEL_ACADEMY_PRODUCTION_BRIDGE_ENABLED!=='true'||
    (side==='services'&&env.VERCEL_ENV!=='production')||!validRunAudience(audience)||!audience.startsWith('https://academyproductionbridge-')||invokerEmail!==proposedInvoker||!validId(invokerSubject))throw new Error('Production bridge disabled');
  return {audience,invokerEmail,invokerSubject};
}
export function productionBridgeFederation(project:string,env:NodeJS.ProcessEnv=process.env):FederationConfig{
  const config=productionBridgeIdentity(project,'services',env),providerAudience=env.INTEL_ACADEMY_WIF_PROVIDER||'';
  if(!providerPattern.test(providerAudience))throw new Error('Invalid federation provider');
  return {...config,providerAudience};
}
