import { createHmac, timingSafeEqual } from 'node:crypto';

const PATH='/api/admin/intel/academy/sync';
const maxSkewMs=5*60*1000;
// Only a disposable local test shared secret is allowed in this version.
// No connection to real Coursera/API credentials, and no browser env variable.
export function validSyntheticSecret(secret:string|undefined):secret is string {
  return typeof secret==='string'&&/^synthetic-test-[A-Za-z0-9_-]{32,128}$/.test(secret);
}
export function signatureFor(raw:string,timestamp:string,secret:string){
  return createHmac('sha256',secret).update('POST\n'+PATH+'\n'+timestamp+'\n'+raw).digest('hex');
}
export function verifyAcademySignature(raw:string,timestamp:string|null,signature:string|null,secret:string|undefined,now=Date.now()){
  if(!validSyntheticSecret(secret)||!timestamp||!/^\d{13}$/.test(timestamp)||!signature||!/^v1=[0-9a-f]{64}$/.test(signature))return false;
  const t=Number(timestamp);
  if(Math.abs(now-t)>maxSkewMs||raw.length>100_000)return false;
  return timingSafeEqual(Buffer.from(signature.slice(3),'hex'),Buffer.from(signatureFor(raw,timestamp,secret),'hex'));
}
