// Shared server-side wire protocol. This candidate deliberately accepts only demo identities.
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
export type Operation='dispatch'|'receipt'|'progress';
export type Envelope={version:1;issuer:'demo-intel';audience:'demo-academy';operation:Operation;requestId:string;issuedAt:number;payload:unknown};
export type Reply={version:1;issuer:'demo-academy';audience:'demo-intel';operation:Operation;requestId:string;requestHash:string;issuedAt:number;code:number;payload:unknown};
export const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
export const digest=(v:string)=>createHash('sha256').update(v).digest('hex');
export const digestValid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const demoKey=(v:unknown):v is string=>typeof v==='string'&&/^synthetic-test-[A-Za-z0-9_-]{32,128}$/.test(v);
export const object=(v:unknown):Record<string,unknown>|undefined=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:undefined;
const exact=(v:Record<string,unknown>,keys:string)=>Object.keys(v).sort().join(',')===keys;
const operations:Operation[]=['dispatch','receipt','progress'];
const fresh=(v:unknown,now:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&Math.abs(now-v)<=300000;
export function signBridge(raw:string,key:string,direction:'request'|'reply'){
  if(!demoKey(key)||Buffer.byteLength(raw)>16384)throw new Error('Invalid bridge key or size');
  return 'v1='+createHmac('sha256',key).update('leadwise-academy-bridge-v1\n'+direction+'\n'+raw).digest('hex');
}
function verify(raw:string,signature:string,key:string,direction:'request'|'reply'){
  if(!demoKey(key)||Buffer.byteLength(raw)>16384||!/^v1=[0-9a-f]{64}$/.test(signature))return false;
  return timingSafeEqual(Buffer.from(signature),Buffer.from(signBridge(raw,key,direction)));
}
export function makeRequest(operation:Operation,payload:unknown,now=Date.now()){
  return JSON.stringify({version:1,issuer:'demo-intel',audience:'demo-academy',operation,requestId:randomUUID(),issuedAt:now,payload});
}
export function readRequest(raw:string,signature:string,key:string,now=Date.now()):Envelope{
  if(!verify(raw,signature,key,'request'))throw new Error('Bridge authentication failed');
  const v=object(JSON.parse(raw));
  if(!v||!exact(v,'audience,issuedAt,issuer,operation,payload,requestId,version')||v.version!==1||v.issuer!=='demo-intel'||v.audience!=='demo-academy'||!operations.includes(v.operation as Operation)||!uuid(v.requestId)||!fresh(v.issuedAt,now))throw new Error('Bridge request rejected');
  return v as Envelope;
}
export function makeReply(request:Envelope,rawRequest:string,code:number,payload:unknown,now=Date.now()){
  return JSON.stringify({version:1,issuer:'demo-academy',audience:'demo-intel',operation:request.operation,requestId:request.requestId,requestHash:digest(rawRequest),issuedAt:now,code,payload});
}
export function readReply(raw:string,signature:string,key:string,original:string,now=Date.now()):Reply{
  if(!verify(raw,signature,key,'reply'))throw new Error('Bridge response authentication failed');
  const request=object(JSON.parse(original)),v=object(JSON.parse(raw));
  if(!request||!v||!exact(v,'audience,code,issuedAt,issuer,operation,payload,requestHash,requestId,version')||v.version!==1||v.issuer!=='demo-academy'||v.audience!=='demo-intel'||v.operation!==request.operation||v.requestId!==request.requestId||v.requestHash!==digest(original)||!fresh(v.issuedAt,now)||typeof v.code!=='number'||![200,400,404,409,503].includes(v.code))throw new Error('Bridge response correlation failed');
  return v as Reply;
}
