// Read-only provider history. Based on supplied Coursera OpenAPI: pending
// invitations and memberships (including deleted). No raw rows leave Academy.
import type {CatalogBinding,Identity,Transport} from './coursera-contract';
export type HistoryState='clear'|'pending_invitation'|'active_membership'|'past_membership'|'identity_conflict';
const segment=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
const obj=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:undefined;
const email=(v:unknown):v is string=>typeof v==='string'&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const ext=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=512&&!/[\u0000-\u001f\u007f]/.test(v)?v:typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?String(v):undefined;
export async function checkProgramHistory(binding:CatalogBinding,identity:Pick<Identity,'email'|'externalId'>,token:string,transport:Transport,deadline=Date.now()+30000):Promise<HistoryState>{
  if(!segment(binding.organizationId)||!segment(binding.programId)||!segment(identity.externalId)||!email(identity.email))throw new Error('Invalid history scope');
  const root='https://api.coursera.com/ent/api/businesses.v1/'+binding.organizationId+'/programs/'+binding.programId;
  const hits=new Set<HistoryState>();
  for(const kind of ['invitations','memberships'] as const){
    let start=0,total:number|undefined,retrieved=0;
    const ids=new Set<string>();
    let complete=false;
    for(let page=0;page<20;page++){
      const left=deadline-Date.now();if(left<=0)throw new Error('History deadline');
      const q=new URLSearchParams({start:String(start),limit:'100',...(kind==='memberships'?{includeDeletedMembers:'true'}:{})});
      const res=await transport(root+'/'+kind+'?'+q,{method:'GET',headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(Math.min(left,15000))});
      if(res.status!==200)throw new Error('History rejected');
      const body=obj(await res.json()),paging=obj(body?.paging);
      if(!Array.isArray(body?.elements)||body.elements.length>100||!paging||!Number.isSafeInteger(paging.total)||Number(paging.total)<0)throw new Error('Incomplete history');
      if(total===undefined)total=Number(paging.total);
      if(total!==paging.total||total>2000)throw new Error('Changing or oversized history');
      for(const item of body.elements){
        const row=obj(item),externalId=ext(row?.externalId);
        if(!row||!externalId||row.programId!==binding.programId||row.id!==binding.programId+'~'+externalId||!email(row.email)||ids.has(String(row.id)))throw new Error('Malformed history row');
        ids.add(String(row.id));
        if(kind==='memberships'&&!['MEMBER','DELETED','SOFT_DELETED'].includes(String(row.membershipState)))throw new Error('Unknown membership state');
        const sameEmail=row.email.toLowerCase()===identity.email.toLowerCase(),sameExternal=externalId===identity.externalId;
        if(!sameEmail&&!sameExternal)continue;
        if(sameExternal&&!sameEmail)hits.add('identity_conflict');
        else hits.add(kind==='invitations'?'pending_invitation':row.membershipState==='MEMBER'?'active_membership':'past_membership');
      }
      retrieved+=body.elements.length;
      if(retrieved>total)throw new Error('History count exceeded');
      const next=paging.next;
      if(next===undefined||next===null||next===''){
        if(retrieved!==total)throw new Error('Incomplete history');complete=true;break;
      }
      if((typeof next!=='number'&&typeof next!=='string')||!/^\d{1,10}$/.test(String(next))||Number(next)!==retrieved||Number(next)<=start||!body.elements.length)throw new Error('Invalid history cursor');
      start=Number(next);
    }
    if(!complete)throw new Error('History page limit');
  }
  for(const status of ['identity_conflict','active_membership','pending_invitation','past_membership'] as const)if(hits.has(status))return status;
  return 'clear';
}
