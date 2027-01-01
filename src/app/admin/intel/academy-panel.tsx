'use client';
import { useEffect, useState } from 'react';

type Api=(query:string,action?:object,endpoint?:string)=>Promise<any>;
type LinkState={linked:boolean;notificationLinked:boolean;bridgeAvailable?:boolean;mode?:'production';progress?:number};
const initial={organizationId:'synthetic-org',providerLearnerId:'',providerProgramId:'',providerAttemptId:''};
const summaries:Record<string,string>={
  applied:'Evidence recorded.',replayed:'Already recorded; no duplicate changes.',pending:'Notification still pending.',
  unlinked:'No linked outbox receipt.',mismatch:'Link mismatch — staff review needed.',invalid_receipt:'No valid dated receipt.',
  stale_or_conflict:'Older or conflicting evidence — staff review needed.',linked:'Provider attempt linked.',already_linked:'Attempt already linked.',
};
export default function AcademyPanel({enrollmentKey,revision,api,canWrite,onRefresh}:{
  enrollmentKey:string;revision:number;api:Api;canWrite:boolean;onRefresh:()=>Promise<void>;
}){
  const [link,setLink]=useState<LinkState|null>(null),[attempt,setAttempt]=useState(initial),[proof,setProof]=useState('');
  const [batch,setBatch]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function load(){setLink(await api('?enrollmentKey='+encodeURIComponent(enrollmentKey),undefined,'/academy'));}
  useEffect(()=>{let active=true;api('?enrollmentKey='+encodeURIComponent(enrollmentKey),undefined,'/academy').then(v=>{if(active)setLink(v);}).catch(()=>{if(active)setError('Academy evidence unavailable.');});return()=>{active=false;};},[enrollmentKey]);
  async function send(action:object){
    setBusy(true);setMessage('');setError('');
    try{
      const r=await api('',action,'/academy');
      if(r.message)setMessage(r.message);
      else if(r.counts)setMessage(Object.entries(r.counts as Record<string,number>).map(([k,n])=>k.replaceAll('_',' ')+': '+n).join(' · '));
      else setMessage(summaries[r.result]||'Request completed.');
      await load();await onRefresh();
    }catch(e){setError(e instanceof Error?e.message:'Evidence request failed.');}finally{setBusy(false);}
  }
  if(link?.mode==='production')return <section className="intel-panel intel-academy">
    <div className="intel-section-heading"><div><h3>Coursera learning evidence</h3><p>Verified program-level records only. Refreshing does not send an invitation or infer employment.</p></div><span className="intel-chip">{link.linked?'Evidence linked':'No verified learning record'}</span></div>
    <div className="intel-receipt"><div><strong>Notification receipt</strong><p>{link.notificationLinked?'An existing outbox event is linked.':'No outbox event is linked to this enrollment.'}</p></div>{canWrite&&<button type="button" className="intel-button secondary" disabled={busy||!link.notificationLinked} onClick={()=>void send({kind:'outbox',enrollmentKey})}>Refresh receipt</button>}</div>
    {link.progress!==undefined&&<p>Provider-reported progress: {link.progress}%</p>}
    {canWrite&&<button type="button" className="intel-button secondary" disabled={busy||!link.bridgeAvailable} onClick={()=>void send({kind:'production-progress',enrollmentKey,expectedRevision:revision})}>Refresh learning evidence</button>}
    {!link.bridgeAvailable&&<p>A verified invitation and enabled provider connection are required. Historical records require separate reconciliation.</p>}
    {busy&&<p role="status">Checking evidence…</p>}{message&&<p role="status" className="intel-success">{message}</p>}{error&&<p role="alert" className="intel-error">{error}</p>}
  </section>;
  if(!link)return <section className="intel-panel intel-academy">{error?<p role="alert">{error}</p>:<p role="status">Loading Academy evidence…</p>}</section>;
  return <section className="intel-panel intel-academy">
    <div className="intel-section-heading"><div><h3>Academy &amp; notification evidence</h3><p>Link exact provider attempts. Import synthetic evidence only. No emails or invitations are sent.</p></div><span className="intel-chip">{link?.linked?'Attempt linked':'No verified link'}</span></div>
    <div className="intel-receipt"><div><strong>Notification receipt</strong><p>{link?.notificationLinked?'An existing outbox event is linked.':'No outbox event is linked to this enrollment.'}</p></div>
      {canWrite&&<button type="button" className="intel-button secondary" disabled={busy||!link?.notificationLinked} onClick={()=>void send({kind:'outbox',enrollmentKey})}>Refresh receipt</button>}
    </div>
    {canWrite&&link?.bridgeAvailable&&<div className="intel-receipt"><div><strong>Academy learning evidence</strong><p>Check the linked synthetic learning record. No invitation is sent.</p></div>
      <button type="button" className="intel-button secondary" disabled={busy} onClick={()=>void send({kind:'bridge-progress',enrollmentKey,expectedRevision:revision})}>Refresh learning evidence</button>
    </div>}
    {canWrite&&!link?.linked&&<details><summary>Link a synthetic Academy attempt</summary><p>Fixture program IDs: synthetic-data-path-v1, synthetic-security-path-v1, synthetic-ai-path-v1. Real provider IDs are not accepted.</p><form className="intel-form" onSubmit={e=>{e.preventDefault();void send({kind:'bind',enrollmentKey,expectedRevision:revision,attempt,evidenceRef:proof});}}>
      <div className="intel-form-grid">{(Object.keys(initial) as (keyof typeof initial)[]).map((k,i)=><label key={k}>{['Organization ID','Provider learner ID','Provider program ID','Provider attempt ID'][i]}<input required pattern="synthetic-[A-Za-z0-9_\-]{1,120}" value={attempt[k]} onChange={e=>setAttempt({...attempt,[k]:e.target.value})}/></label>)}</div>
      <label>Verified link evidence reference<input required maxLength={500} value={proof} onChange={e=>setProof(e.target.value)}/></label>
      <button className="intel-button primary" disabled={busy}>Link attempt</button>
    </form></details>}
    {canWrite&&<details><summary>Import normalized Academy evidence (all linked attempts)</summary>
      <form className="intel-form" onSubmit={e=>{e.preventDefault();try{void send({kind:'import',batch:JSON.parse(batch)});}catch{setError('Enter a valid synthetic JSON export.');}}}>
        <label>Synthetic export JSON<textarea rows={6} required maxLength={95000} value={batch} onChange={e=>setBatch(e.target.value)} placeholder='{"schemaVersion":1,"provider":"coursera","source":"academy-synthetic-export","events":[...]}'/></label>
        <button className="intel-button primary" disabled={busy}>Import evidence</button>
      </form></details>}
    {busy&&<p role="status">Checking evidence…</p>}{message&&<p role="status" className="intel-success">{message}</p>}{error&&<p role="alert" className="intel-error">{error}</p>}
  </section>;
}
