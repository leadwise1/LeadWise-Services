'use strict';
// Prepared for review only. This file's real network transport is locked until
// Sarah explicitly approves a one-time execution and least-privilege credentials.
const {reconcile} = require('./intel-reconcile-readonly.cjs');
const https = require('node:https');
const PRODUCTION_EXECUTION_APPROVED = false;
const PROJECT = 'leadwise-services-rule';
const DATABASE = '(default)';
const RESOURCE = `projects/${PROJECT}/databases/${DATABASE}`;
const DOC_PREFIX = `${RESOURCE}/documents/`;
const METADATA_PATH = `/v1/${RESOURCE}`;
const QUERY_PATH = `/v1/${RESOURCE}/documents:runQuery`;
const MAX_DOCS = 5000;
const PAGE_SIZE = 250;
const MAX_REQUESTS = 25; // Includes empty pages, in addition to one metadata request.
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const MAX_DURATION_MS = 15 * 60 * 1000;
const PAGE_TIMEOUT_MS = 20000;
const baselineFields = ['zipCode','householdIncome','incomeBracket','employmentStatus'];
const specs = [
  {key:'accounts',id:'learner_accounts',group:false,fields:['email'],path:/^learner_accounts\/[^/]+$/},
  {key:'enrollments',id:'enrollments',group:true,fields:['courseId','status'],path:/^learner_accounts\/[^/]+\/enrollments\/[^/]+$/},
  {key:'profiles',id:'profile',group:true,fields:['email','courseId','status',...baselineFields],path:/^(users\/[^/]+|artifacts\/leadwise-web\/users\/[^/]+)\/profile\/intake$/},
  {key:'anonymous',id:'learner_intakes',group:false,fields:['status',...baselineFields],path:/^learner_intakes\/[^/]+$/},
  {key:'outbox',id:'learner_enrollment_outbox',group:false,fields:['uid','courseId','status'],path:/^learner_enrollment_outbox\/[^/]+$/},
];
const safeCodes = new Set(['target_verification_failed','free_tier_not_verified','document_limit_reached','page_limit_reached','time_limit_reached','request_failed','unexpected_response','response_limit_exceeded','duplicate_document','snapshot_mismatch','unexpected_skipped_results','document_target_mismatch']);
class Stop extends Error { constructor(code){super(safeCodes.has(code)?code:'request_failed');this.code=this.message;} }
function verifyTarget(meta) {
  if (meta?.name !== RESOURCE || meta.type !== 'FIRESTORE_NATIVE' || meta.databaseEdition !== 'STANDARD' || meta.locationId !== 'us-south1') throw new Stop('target_verification_failed');
  if (meta.freeTier !== true) throw new Stop('free_tier_not_verified');
}
function buildQuery(spec, limit, after, readTime) {
  const config = specs.find(s=>s.key===spec);
  if (!config || !Number.isInteger(limit) || limit<1 || limit>PAGE_SIZE || (after && !after.startsWith(DOC_PREFIX)) || !readTime) throw new Stop('unexpected_response');
  return {readTime,structuredQuery:{from:[{collectionId:config.id,allDescendants:config.group}],
    select:{fields:config.fields.map(fieldPath=>({fieldPath}))},orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],
    ...(after?{startAt:{values:[{referenceValue:after}],before:false}}:{}),limit}};
}
function decodeFields(doc, spec) {
  const data = {};
  for (const key of spec.fields) {
    if (!Object.hasOwn(doc.fields??{},key)) continue;
    const value=doc.fields[key];
    data[key]=typeof value?.stringValue==='string'?value.stringValue:null; // invalid types remain unknown, not invented
  }
  return data;
}
function summary(coverage, info, findings, error) {
  const completed = !error && Object.values(coverage).every(c=>c.complete);
  // No raw row, email, document path, token or untrusted provider error crosses the output boundary.
  return {target:{project:PROJECT,database:DATABASE,location:'us-south1',edition:'STANDARD',verifiedByMetadata:info.verified},
    resultStatus:completed?'complete':'incomplete',stopReason:error??null,
    snapshotReadTime:info.readTime??null,
    budget:{documentLimit:MAX_DOCS,retrievedDocuments:info.retrieved,possiblyRetrievedInFailedPageAtMost:info.uncertain,
      queryRequests:info.queries,maxQueryRequests:MAX_REQUESTS,emptyQueryRequests:info.empty,metadataRequests:info.metadataRequests,
      automaticRetries:0,writeRequests:0,absoluteBillingGuarantee:false},
    coverage,
    reconciliation:completed?findings:null,
    notes:completed?['All queries used the same recent readTime; aggregate source counts are not verified enrollments.']:
      ['Incomplete inventory: coverage counts are lower bounds only. No cross-source reconciliation or verified learner totals are asserted.']};
}
// Transport injected for synthetic tests. Production network transport is not exported.
async function inventory(transport,{now=Date.now}={}) {
  const coverage=Object.fromEntries(specs.map(s=>[s.key,{retrieved:0,relevant:0,excluded:0,pages:0,complete:false}]));
  const rows=Object.fromEntries(specs.map(s=>[s.key,[]]));
  const info={verified:false,retrieved:0,uncertain:0,queries:0,empty:0,metadataRequests:0,readTime:null};
  let error=null;
  const begin=now();
  try {
    info.metadataRequests++;
    verifyTarget(await transport.metadata());
    info.verified=true;
    // Recent snapshot reads are allowed within the past hour without paid PITR.
    info.readTime=new Date(now()-30000).toISOString();
    const seen=new Set();
    for (const spec of specs) {
      let after=null;
      const c=coverage[spec.key];
      while (!c.complete) {
        if (now()-begin>=MAX_DURATION_MS) throw new Stop('time_limit_reached');
        if (info.retrieved>=MAX_DOCS) throw new Stop('document_limit_reached');
        if (info.queries>=MAX_REQUESTS) throw new Stop('page_limit_reached');
        const limit=Math.min(PAGE_SIZE,MAX_DOCS-info.retrieved);
        const query=buildQuery(spec.key,limit,after,info.readTime);
        info.queries++; c.pages++;
        info.uncertain=limit; // A failed/unknown response can have consumed up to this requested page of docs.
        const response=await transport.query(query);
        if (!Array.isArray(response) || response.length===0 || !response.every(r=>r && typeof r==='object' && !Array.isArray(r) && !r.error)) throw new Stop('unexpected_response');
        const documents=response.filter(r=>Object.hasOwn(r,'document'));
        if (documents.length>limit) {info.retrieved+=documents.length;c.retrieved+=documents.length;info.uncertain=0;throw new Stop('response_limit_exceeded');}
        // Count every result BEFORE path filtering or decoding, including unrelated collection-group documents.
        info.retrieved+=documents.length; c.retrieved+=documents.length; info.uncertain=0;
        if (documents.length===0) info.empty++;
        if (response.some(r=>Number(r.skippedResults??0)!==0)) throw new Stop('unexpected_skipped_results');
        // At least one timestamp must corroborate snapshot; every supplied timestamp must match.
        const timestamps=response.filter(r=>Object.hasOwn(r,'readTime')).map(r=>Date.parse(r.readTime));
        if (!timestamps.length || timestamps.some(t=>!Number.isFinite(t)||t!==Date.parse(info.readTime))) throw new Stop('snapshot_mismatch');
        for (const {document:doc} of documents) {
          if (typeof doc?.name!=='string' || !doc.name.startsWith(DOC_PREFIX)) throw new Stop('document_target_mismatch');
          const path=doc.name.slice(DOC_PREFIX.length);
          if (!path || path.split('/').length%2!==0 || path.split('/').some(p=>!p) || path.split('/').at(-2)!==spec.id) throw new Stop('unexpected_response');
          if (seen.has(doc.name)) throw new Stop('duplicate_document');
          seen.add(doc.name); after=doc.name;
          if (!spec.path.test(path)) {c.excluded++;continue;}
          c.relevant++; rows[spec.key].push({path,data:decodeFields(doc,spec)});
        }
        // A full page is NOT proof of exhaustion; do not probe if the cumulative cap is reached.
        c.complete=documents.length<limit;
      }
    }
    // Only draw cross-source conclusions from fully scanned datasets.
    const findings=reconcile(rows);
    findings.limitations=findings.limitations.filter(s=>!s.startsWith('Reads are not a transactionally consistent snapshot'));
    findings.limitations.push('A complete fixed-readTime inventory is not a backup or a verified identity/enrollment registry.');
    return summary(coverage,info,findings,null);
  } catch(e) {error=safeCodes.has(e?.code)?e.code:'request_failed';return summary(coverage,info,null,error);}
}
// Explicit single request, no SDK, automatic retry, redirects, proxy target override,
// OAuth refresh, write calls, or arbitrary path access. Fail on any non-200 status.
function makeTransport(token) {
  if (!PRODUCTION_EXECUTION_APPROVED) throw new Error('Production execution disabled');
  const request=(method,path,payload)=>new Promise((resolve,reject)=>{
    if (!((method==='GET'&&path===METADATA_PATH&&payload===undefined)||(method==='POST'&&path===QUERY_PATH&&payload))) return reject(new Stop('request_failed'));
    const body=payload===undefined?null:JSON.stringify(payload);
    const headers={Authorization:`Bearer ${token}`,Accept:'application/json',...(body?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}:{})};
    const req=https.request({protocol:'https:',hostname:'firestore.googleapis.com',port:443,method,path,headers,agent:false,rejectUnauthorized:true},res=>{
      if(res.statusCode!==200){res.resume();req.destroy(new Stop('request_failed'));return;}
      let size=0;const chunks=[];
      res.on('data',chunk=>{size+=chunk.length;if(size>MAX_RESPONSE_BYTES){req.destroy(new Stop('unexpected_response'));return;}chunks.push(chunk);});
      res.on('error',()=>reject(new Stop('request_failed')));
      res.on('aborted',()=>reject(new Stop('request_failed')));
      res.on('end',()=>{if(size>MAX_RESPONSE_BYTES)return reject(new Stop('unexpected_response'));try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(new Stop('unexpected_response'));}});
    });
    const timer=setTimeout(()=>req.destroy(new Stop('request_failed')),PAGE_TIMEOUT_MS);
    req.on('error',()=>reject(new Stop('request_failed')));req.on('close',()=>clearTimeout(timer));
    req.end(body??undefined);
  });
  return {metadata:()=>request('GET',METADATA_PATH),query:body=>request('POST',QUERY_PATH,body)};
}
async function main(){
  // No credential lookup, network requests, or stdout learner data prior to explicit release approval.
  if (!PRODUCTION_EXECUTION_APPROVED) {console.error('Production reconciliation locked; awaiting explicit approval.');process.exitCode=2;return;}
  if (process.argv.slice(2).join(' ')!==`--execute-read-only --project=${PROJECT} --database=${DATABASE} --max-documents=${MAX_DOCS}` || process.stdin.isTTY || process.env.FIRESTORE_EMULATOR_HOST || process.env.NODE_DEBUG || process.env.NODE_OPTIONS || process.env.SSLKEYLOGFILE || process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0') {console.error('Execution preflight refused.');process.exitCode=2;return;}
  // Short-lived OAuth token from an independently approved read-only IAM identity via stdin only.
  let token='';for await(const chunk of process.stdin){token+=chunk.toString();if(token.length>8192)throw new Error('Credential input invalid');}token=token.trim();
  if(!token||!/^[A-Za-z0-9._~+\/-]+=*$/.test(token))throw new Error('Credential input invalid');
  const result=await inventory(makeTransport(token));
  console.log(JSON.stringify(result,null,2));
  if(result.resultStatus!=='complete')process.exitCode=3;
}
module.exports={inventory,buildQuery,verifyTarget,PROJECT,DATABASE,RESOURCE,MAX_DOCS,PAGE_SIZE,MAX_REQUESTS};
if(require.main===module)main().catch(()=>{console.error('Production reconciliation stopped; no retry or write performed.');process.exitCode=2;});
