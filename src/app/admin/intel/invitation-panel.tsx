'use client';
import {useEffect,useState} from 'react';
type State={mode?:'production'|'preview';status:string;approvedAt:string|null;finishedAt:string|null;manualAccess:{recordedAt:string;authorUid:string;evidenceRef:string}|null;httpStatus:number|null;reason?:string|null;canApprove:boolean;canRecordManual:boolean;canRecoverReceipt:boolean;needsReview:boolean};
type Api=(query:string,action?:object,endpoint?:string)=>Promise<any>;
const labels:Record<string,string>={not_requested:'No invitation requested',sending:'Approval recorded · awaiting receipt',invitation_created:'Invitation created — delivery not verified',not_sent:'Not sent — authentication failed',review_required:'Review required — do not resend'};
export default function InvitationPanel({enrollmentKey,revision,api,canWrite,onRefresh}:{enrollmentKey:string;revision:number;api:Api;canWrite:boolean;onRefresh:()=>Promise<void>}){
  const [state,setState]=useState<State|null>(null),[confirm,setConfirm]=useState(false),[checked,setChecked]=useState(false),[proof,setProof]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const query='?enrollmentKey='+encodeURIComponent(enrollmentKey);
  useEffect(()=>{let active=true;api(query,undefined,'/invitations').then(v=>{if(active)setState(v);}).catch(()=>{if(active)setError('Invitation record unavailable.');});return()=>{active=false;};},[enrollmentKey,revision]);
  async function act(action:object){
    setBusy(true);setError('');
    try{setState(await api('',{...action,enrollmentKey,expectedRevision:revision},'/invitations'));setConfirm(false);setChecked(false);setProof('');await onRefresh();}
    catch(e){setError(e instanceof Error?e.message:'Invitation action stopped.');try{setState(await api(query,undefined,'/invitations'));await onRefresh();}catch{}}
    finally{setBusy(false);}
  }
  return <section className="intel-panel intel-academy">
    <div className="intel-section-heading"><div><h3>Coursera invitation</h3><p>{state?.mode==='production'?'Verified administrator approval creates a Coursera invitation. Delivery and enrollment are tracked separately.':'Synthetic preview only. No real invitation or email is sent.'}</p></div><span className="intel-chip">{state?(state.needsReview?'Review required':labels[state.status]||'Unknown'):'Loading'}</span></div>
    {state?.approvedAt&&<p>Approved: {state.approvedAt.slice(0,10)} · {state.finishedAt?'Provider response recorded':'Awaiting a recorded response'}.</p>}
    {state?.status==='invitation_created'&&<p>The provider created the invitation. Delivery, acceptance, enrollment and completion require separate evidence.</p>}
    {state?.reason==='duplicate'&&<p>Existing Coursera history or a duplicate invitation was reported. Review the provider record; do not resend.</p>}
    {state?.reason==='capacity'&&<p>The reviewed shared seat budget is unavailable or exhausted. No new invitation was sent by this attempt.</p>}
    {state?.reason==='history_unverified'&&<p>Coursera history could not be checked completely. No new invitation was sent by this attempt.</p>}
    {state?.needsReview&&<p>Dispatch response is missing. Check the provider manually before providing access. Do not resend automatically.</p>}
    {canWrite&&state?.canApprove&&<form className="intel-form" onSubmit={e=>{e.preventDefault();void act({kind:'approve',confirmed:true});}}>
      <label><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} required/> I verified this learner’s program request and approve the {state?.mode==='production'?'Coursera email invitation':'synthetic invitation'}.</label>
      <button className="intel-button primary" disabled={busy||!confirm}>Approve &amp; Invite</button>
    </form>}
    {canWrite&&state?.canRecoverReceipt&&<button type="button" className="intel-button secondary" disabled={busy} onClick={()=>void act({kind:'receipt'})}>Recover saved Academy receipt</button>}
    {state?.manualAccess?<div className="intel-receipt"><div><strong>Manual access recorded</strong><p>{state.manualAccess.recordedAt.slice(0,10)} · {state.manualAccess.evidenceRef}</p><p>Private staff evidence; not proof of enrollment or completion.</p></div></div>:canWrite&&state?.canRecordManual&&<details><summary>Provide access manually</summary><form className="intel-form" onSubmit={e=>{e.preventDefault();void act({kind:'manual',providerChecked:true,evidenceRef:proof});}}>
      <p>Use only after checking the provider and recording access already provided outside Intel. This action sends nothing.</p>
      <label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)} required/> I checked for an existing invitation and verified manual access.</label>
      <label>Private evidence reference<input value={proof} required maxLength={500} onChange={e=>setProof(e.target.value)}/></label>
      <button className="intel-button secondary" disabled={busy||!checked||!proof.trim()}>Record manual access</button>
    </form></details>}
    <button className="intel-button secondary" type="button" disabled={busy} onClick={()=>{setError('');void api(query,undefined,'/invitations').then(setState).catch(()=>setError('Invitation record unavailable.'));}}>Refresh invitation record</button>
    {busy&&<p role="status">Recording approval or evidence…</p>}{error&&<p role="alert" className="intel-error">{error}</p>}
  </section>;
}
