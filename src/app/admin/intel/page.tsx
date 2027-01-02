'use client';
import { useEffect, useState, useRef } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, app } from '@/lib/firebase';
import Link from 'next/link';
import { ShieldCheck, FileText, Search, Printer, ArrowLeft, ChevronRight, LogOut, LockKeyhole, ClipboardList } from 'lucide-react';
import AcademyPanel from './academy-panel';
import InvitationPanel from './invitation-panel';
import './intel.css';

type ReportRow = { enrollmentId:string; zipCode:string; incomeBracket:string; baselineEmploymentStatus:string; program:string; learningStatus:string; employmentOutcome:{type:string; verificationStatus:string} };
type PrivateRow = { enrollmentKey:string; uid:string; programKey:string; program:string; revision:number; requestedAt:string|null; baseline:{zipCode:string;incomeBracket:string;employmentStatus:string}; statuses:Record<string,string>; outcome:{type:string;verificationStatus:string} };
type Note = { noteId:string; kind:string; occurredOn:string; recordedAt:string; authorUid:string; noteText:string; outcomeType:string|null; verificationStatus:string; evidenceType:string|null; evidenceRef:string|null };
type Mode = 'report'|'private';
type Identity = {displayName:string;email:string};
type Filters = {month:string;income:string};
const labelStatus = (s:string) => s.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
const outcomes = ['still_seeking','hired','retained','promoted','self_employed','not_seeking','unknown'];
const demo = process.env.NEXT_PUBLIC_INTEL_V2_LOCAL_PROJECT?.startsWith('demo-');
const production = !demo && process.env.NEXT_PUBLIC_INTEL_PRODUCTION_DASHBOARD==='true' && app.options.projectId==='leadwise-services-rule';

export default function IntelAdmin() {
  const [signedIn,setSignedIn] = useState(false), [mode,setMode] = useState<Mode>('report');
  const [probeBusy,setProbeBusy]=useState(false),[probeResult,setProbeResult]=useState('');
  async function checkAcademyIdentity(){
    const user=auth.currentUser;if(!user||user.isAnonymous)return;
    setProbeBusy(true);setProbeResult('');
    try{
      const r=await fetch('/api/admin/intel/academy/probe',{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+await user.getIdToken()}});
      const result=await r.json();
      if(auth.currentUser?.uid!==user.uid)return;
      if(r.ok&&result.authenticated===true&&result.academyProject==='leadwise-foundation-academy'){
        const checks=result.invitationReadiness;
        const labels={routeEnabled:'invitation route flag',releaseScopeApproved:'approved release scope',bridgeIdentityValid:'bridge identity configuration',allocationReviewed:'reviewed allocation',lockKeyValid:'invitation lock key format'};
        const blocked=Object.entries(labels).filter(([key])=>checks?.[key]!==true).map(([,label])=>label);
        setProbeResult('Secure Academy connection verified.'+(checks?(blocked.length?' Invitation configuration blocked: '+blocked.join(', ')+'.':' Invitation configuration ready.')+' Live invitations '+(checks.liveInvitationsEnabled===true?'enabled.':'disabled.'):''));
      }else setProbeResult('Academy connection not verified.');
    }catch{if(auth.currentUser?.uid===user.uid)setProbeResult('Academy connection not verified.');}
    finally{setProbeBusy(false);}
  }
  const [report,setReport] = useState<ReportRow[]>([]), [ledger,setLedger] = useState<PrivateRow[]>([]);
  const [month,setMonth]=useState(''), [income,setIncome]=useState('');
  const [cutoverAt,setCutoverAt]=useState<string|null>(null);
  const [emailInput,setEmailInput]=useState(''), [searchEmail,setSearchEmail]=useState('');
  const [searchIdentity,setSearchIdentity]=useState<Identity|null>(null), [selectedIdentity,setSelectedIdentity]=useState<Identity|null>(null);
  const [selected,setSelected] = useState<PrivateRow|null>(null), [notes,setNotes] = useState<Note[]>([]);
  const [cursor,setCursor] = useState<string|null>(null), [noteCursor,setNoteCursor] = useState<string|null>(null);
  const [error,setError] = useState(''), [busy,setBusy] = useState(false);
  const [academyEnabled,setAcademyEnabled]=useState(false);
  const [invitationEnabled,setInvitationEnabled]=useState(false);
  const [canWrite,setCanWrite] = useState(false), [canVerify,setCanVerify] = useState(false);
  const [day,setDay] = useState(''), [body,setBody] = useState(''), [outcome,setOutcome] = useState('');
  const [noteId,setNoteId] = useState(''), [decision,setDecision] = useState('verified'), [reason,setReason] = useState(''), [evidence,setEvidence] = useState('');
  const [programScope,setProgramScope] = useState(false);
  const [verificationEvidenceType,setVerificationEvidenceType]=useState('staff_review'),[correctionReason,setCorrectionReason]=useState('');
  const [stage,setStage] = useState('enrollment'), [value,setValue] = useState('confirmed'), [observed,setObserved] = useState(''), [statusProof,setStatusProof] = useState('');
  const generation = useRef(0);
  const noteGeneration = useRef(0);
  async function api(query:string, action?:object, endpoint='') {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Sign in as an administrator.');
    const resp = await fetch('/api/admin/intel'+endpoint+query,{method:action?'POST':'GET',cache:'no-store',headers:{Authorization:'Bearer '+token,...(action?{'Content-Type':'application/json'}:{})},...(action?{body:JSON.stringify(action)}:{})});
    const data = await resp.json();
    if(!resp.ok) throw new Error(data.error || 'Unable to complete request.');
    return data;
  }
  async function load(next:Mode, page:string|null=null, filters:Filters={month,income}, email=searchEmail) {
    const epoch = ++generation.current;
    setBusy(true);setError('');
    if(!page){setReport([]);setLedger([]);setSelected(null);setSelectedIdentity(null);setSearchIdentity(null);setNotes([]);setNoteCursor(null);setCursor(null);setCanWrite(false);setCanVerify(false);setAcademyEnabled(false);setInvitationEnabled(false);noteGeneration.current++;}
    try {
      const activeFilters={...(filters.month?{month:filters.month}:{}),...(filters.income?{income:filters.income}:{})};
      const params=new URLSearchParams({view:next,...activeFilters,...(page?{cursor:page}:{})});
      const data=next==='private'&&email
        ? await api('',{kind:'lookup',email,filters:activeFilters,...(page?{cursor:page}:{})})
        : await api('?'+params);
      if(epoch!==generation.current)return;
      if(next==='private'&&email)setSearchIdentity(data.identity);
      if(epoch !== generation.current)return;
      if(next==='report') {setReport(prev=>page?[...prev,...data.rows]:data.rows);setCutoverAt(data.cutoverAt??null);}
      else {setLedger(prev=>page?[...prev,...data.rows]:data.rows);setCanWrite(data.canWrite);setCanVerify(data.canVerify);}
      setCursor(data.nextCursor);
    } catch(e){if(epoch===generation.current)setError(e instanceof Error?e.message:'Unable to load Intel.');}
    finally{if(epoch===generation.current)setBusy(false);}
  }
  async function history(row:PrivateRow, page:string|null=null){
    const n=++noteGeneration.current, g=generation.current;
    if(selected?.enrollmentKey!==row.enrollmentKey){setDay('');setBody('');setOutcome('');setNoteId('');setReason('');setEvidence('');setStatusProof('');setObserved('');setProgramScope(false);setCorrectionReason('');setVerificationEvidenceType('staff_review');}
    setSelected(row);setBusy(true);setError('');if(!page){setNotes([]);setNoteCursor(null);setNoteId('');setSelectedIdentity(null);}
    try{
      const [data,identity]=await Promise.all([
        api('?view=history&enrollmentKey='+encodeURIComponent(row.enrollmentKey)+(page?'&cursor='+encodeURIComponent(page):'')),
        api('',{kind:'lookup',enrollmentKey:row.enrollmentKey}),
      ]);
      if(n!==noteGeneration.current||g!==generation.current)return;
      setSelectedIdentity(identity.identity);setSelected(data.record);setLedger(previous=>previous.map(r=>r.enrollmentKey===data.record.enrollmentKey?data.record:r));setNotes(prev=>[...(page?prev:[]),...data.notes].sort((a,b)=>b.occurredOn.localeCompare(a.occurredOn)||b.recordedAt.localeCompare(a.recordedAt)));
      setNoteCursor(data.nextCursor);setCanWrite(data.canWrite);setCanVerify(data.canVerify);setAcademyEnabled(Boolean(data.academyEnabled));setInvitationEnabled(Boolean(data.invitationEnabled));
    }catch(e){if(n===noteGeneration.current)setError(e instanceof Error?e.message:'Unable to load notes.');}
    finally{if(n===noteGeneration.current&&g===generation.current)setBusy(false);}
  }
  useEffect(()=>{
    if(!demo&&!production)return;
    return onAuthStateChanged(auth,user=>{
      generation.current++;noteGeneration.current++;setProbeResult('');setProbeBusy(false);
      setSignedIn(Boolean(user&&!user.isAnonymous));setCanWrite(false);setCanVerify(false);setAcademyEnabled(false);setInvitationEnabled(false);setBusy(false);setReport([]);setLedger([]);setSelected(null);setSelectedIdentity(null);setSearchIdentity(null);setSearchEmail('');setEmailInput('');setMonth('');setIncome('');setNotes([]);setCursor(null);setNoteCursor(null);setDay('');setBody('');setOutcome('');setNoteId('');setReason('');setEvidence('');setStatusProof('');setObserved('');setProgramScope(false);setCorrectionReason('');setVerificationEvidenceType('staff_review');setError('');
      if(user&&!user.isAnonymous){setMode('report');void load('report',null,{month:'',income:''},'');}
    });
  },[]);
  async function submit(fields:object){
    if(!selected||!canWrite)return;
    const row=selected, g=generation.current, n=noteGeneration.current;
    setBusy(true);setError('');
    try{
      await api('',{...fields,enrollmentKey:row.enrollmentKey,clientActionId:crypto.randomUUID(),expectedRevision:row.revision});
      if(g!==generation.current||n!==noteGeneration.current)return;
      // Reload both private ledger status and note history using a refreshed revision.
      const activeUser=auth.currentUser?.uid;
      await load('private');
      if(!activeUser||auth.currentUser?.uid!==activeUser)return;
      await history(row);
      setBody('');setOutcome('');setReason('');setEvidence('');setStatusProof('');
    }catch(e){if(g===generation.current)setError(e instanceof Error?e.message:'Unable to save.');}
    finally{setBusy(false);}
  }
  const box='intel-input';
  const loadedMetrics = [ ['Enrollment records',report.length], ['Confirmed enrollments',report.filter(r=>['enrolled_not_started','in_progress','completed'].includes(r.learningStatus)).length], ['Completed programs',report.filter(r=>r.learningStatus==='completed').length], ['Verified employment outcomes',report.filter(r=>r.employmentOutcome.verificationStatus==='verified'&&['hired','retained','promoted','self_employed'].includes(r.employmentOutcome.type)).length] ] as const;
  const needsCorrection = Boolean(selected && ((stage==='completion'&&selected.statuses.completion==='completed'&&value!=='completed') || (stage==='enrollment'&&selected.statuses.enrollment==='confirmed'&&!['confirmed','withdrawn'].includes(value))));
  if(!demo&&!production) return <main className="p-8"><Link href="/admin">Back to admin</Link><p>Intel v2 is disabled.</p></main>;
  return <main className="intel-shell">
    <div className="intel-wrap">
    <header className="intel-header intel-no-print">
      <Link href="/admin" className="intel-back"><ArrowLeft size={17}/> Existing admin</Link>
      <div className="intel-brand"><span className="intel-brand-icon"><ShieldCheck size={26}/></span><div><h1>LeadWise Intel</h1><p>Enrollment &amp; economic mobility</p></div></div>
      <div className="intel-header-right"><span className="intel-chip demo">{demo?'Isolated preview':'Restricted admin'}</span>{signedIn&&<button className="intel-button secondary" onClick={()=>signOut(auth)}><LogOut size={16}/> Sign out</button>}</div>
    </header>
    {!signedIn?<section className="intel-panel intel-signin intel-no-print"><LockKeyhole size={30}/><h2>Administrator access</h2><p>{demo?'Sign in with an authorized synthetic Google account to validate the private dashboard.':'Sign in with your authorized Google administrator account.'}</p><button className="intel-button primary" onClick={()=>signInWithPopup(auth,new GoogleAuthProvider()).catch(()=>setError('Sign in did not finish.'))}>Sign in with Google</button></section>:<>
      {production&&process.env.NEXT_PUBLIC_INTEL_ACADEMY_PROBE==='true'&&<section className="intel-panel intel-no-print"><button className="intel-button secondary" disabled={probeBusy} onClick={checkAcademyIdentity}>{probeBusy?'Testing connection…':'Verify Academy connection'}</button>{probeResult&&<p role="status">{probeResult}</p>}</section>}
      <div className="intel-tabs intel-no-print" role="group" aria-label="Intel view"><button aria-pressed={mode==='report'} disabled={busy||mode==='report'} onClick={()=>{setMode('report');setSearchEmail('');setEmailInput('');void load('report',null,{month,income},'');}}><FileText size={18}/> LMI report</button><button aria-pressed={mode==='private'} disabled={busy||mode==='private'} onClick={()=>{setMode('private');void load('private',null,{month,income},'');}}><ClipboardList size={18}/> Private impact ledger</button></div>
      <div className="intel-filters intel-panel intel-no-print">
        <label>Enrollment request month<input type="month" value={month} disabled={busy} className={box} onChange={e=>{const v=e.target.value;setMonth(v);void load(mode,null,{month:v,income});}}/></label>
        <label>Baseline income<select value={income} disabled={busy} className={box} onChange={e=>{const v=e.target.value;setIncome(v);void load(mode,null,{month,income:v});}}><option value="">All income brackets</option>{['0-25k','25-50k','50-75k','75k+','unknown'].map(v=><option key={v}>{v}</option>)}</select></label>
        <button className="intel-button secondary" disabled={busy} onClick={()=>{setMonth('');setIncome('');void load(mode,null,{month:'',income:''});}}>Clear filters</button>
      </div>
      {mode==='report'?<section className="intel-report">
        <p className="intel-print-only">LeadWise Foundation · {demo?'Synthetic preview — not actual learner data':'Restricted beneficiary demographic report'}</p>
        <div className="intel-section-heading"><div><h2>Beneficiary Demographic &amp; Equity Audit</h2><p>Enrollment-level reporting · Request month (UTC): {month||'All dates'} · Income: {income||'All brackets'}{cursor?' · More records available':''}</p></div><button className="intel-button primary intel-no-print" disabled={busy||Boolean(error)||Boolean(cursor)} onClick={()=>window.print()}><Printer size={17}/> Print / PDF</button></div>
        <div className="intel-metrics intel-no-print">{loadedMetrics.map(([name,count])=><div className="intel-panel intel-metric" key={name}><span>{name}</span><strong>{count}</strong><small>{cursor?'Loaded records only':'Filtered records'}</small></div>)}</div>
        <div className="intel-notice"><ShieldCheck size={18}/><p>Restricted, pseudonymized report. Not for public release. {cutoverAt ? 'Prospective intake from '+cutoverAt+' (UTC). Earlier records remain in the historical ledger; this is not a lifetime beneficiary total.' : 'Unreconciled historical records are excluded pending review; zero rows is not zero learners.'}</p></div>
        <div className="intel-panel intel-table-wrap"><table className="intel-table"><thead><tr>{['Enrollment ID','ZIP','Income bracket','Baseline employment','Program','Learning status','Employment outcome'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>
          {report.map(row=><tr key={row.enrollmentId}><td className="intel-id">{row.enrollmentId}</td><td>{row.zipCode}</td><td>{row.incomeBracket}</td><td>{labelStatus(row.baselineEmploymentStatus)}</td><td className="intel-program">{row.program}</td><td><span className={'intel-chip '+(row.learningStatus==='completed'?'good':'')}>{labelStatus(row.learningStatus)}</span></td><td>{labelStatus(row.employmentOutcome.type)}<small className="intel-meta">{labelStatus(row.employmentOutcome.verificationStatus)}</small></td></tr>)}
        </tbody></table>{!busy&&!report.length&&<p className="intel-empty">No matching enrollment records.</p>}</div>
      </section>:<section className="intel-private intel-no-print">
        <div className="intel-section-heading"><div><h2>Private impact ledger</h2><p>Restricted administrator-only case history. Do not export or share.</p></div><span className="intel-chip"><LockKeyhole size={14}/> Private</span></div>
        <form className="intel-panel intel-filters intel-lookup" onSubmit={e=>{e.preventDefault();setSearchEmail(emailInput.trim());void load('private',null,{month,income},emailInput.trim());}}>
          <label>Find learner by exact verified email<input className={box} type="email" value={emailInput} required onChange={e=>setEmailInput(e.target.value)}/></label>
          <button className="intel-button primary" type="submit" disabled={busy}><Search size={16}/> Find learner</button><button className="intel-button secondary" type="button" disabled={busy} onClick={()=>{setEmailInput('');setSearchEmail('');void load('private',null,{month,income},'');}}>Clear learner search</button>
        </form>
        {searchEmail&&!busy&&<p>{searchIdentity?searchIdentity.displayName+' · '+searchIdentity.email:'No verified linked learner found.'}</p>}
        <p className="intel-list-count">Loaded enrollments: {ledger.length}{cursor?' (more available)':''}</p>
        <div className="intel-ledger-grid">
        <div className="intel-enrollment-list">{ledger.map(row=><button key={row.enrollmentKey} disabled={busy} onClick={()=>history(row)} className={"intel-enrollment "+(selected?.enrollmentKey===row.enrollmentKey?"active":"")}><div><strong>{row.program || row.programKey}</strong><small>{row.requestedAt?.slice(0,10)||"Unknown request date"} · {labelStatus(row.statuses.enrollment)}</small></div><ChevronRight size={18}/></button>)}{!ledger.length&&!busy&&<p className="intel-empty">No matching records.</p>}</div>
        {selected?<div className="intel-detail"><section className="intel-panel"><h3>{selected.program || selected.programKey}</h3><p>{selectedIdentity?selectedIdentity.displayName+' · '+selectedIdentity.email:'Verified identity unavailable; requires review.'}</p><p>Baseline: {selected.baseline.zipCode} / {selected.baseline.incomeBracket} / {selected.baseline.employmentStatus}</p>
          <div className="intel-status-grid">{Object.entries(selected.statuses).map(([k,v])=><div key={k}><small>{labelStatus(k)}</small><strong>{labelStatus(v)}</strong></div>)}</div></section>
          {invitationEnabled&&<InvitationPanel key={"invitation-"+selected.enrollmentKey} enrollmentKey={selected.enrollmentKey} revision={selected.revision} api={api} canWrite={canWrite&&canVerify} onRefresh={async()=>{await history(selected);}}/>}
          {academyEnabled&&<AcademyPanel key={"academy-"+selected.enrollmentKey} enrollmentKey={selected.enrollmentKey} revision={selected.revision} api={api} canWrite={canWrite&&canVerify} onRefresh={async()=>{await history(selected);}}/>}
          <section className="intel-panel">
          <h3>Private impact history</h3>{!notes.length&&<p>No impact notes yet.</p>}
          {notes.map(n=><article className="intel-note" key={n.noteId}><div className="intel-note-header"><strong>{n.occurredOn} · {labelStatus(n.outcomeType||"general note")}</strong><span className={"intel-chip "+(n.verificationStatus==="verified"?"good":"")}>{labelStatus(n.verificationStatus)}</span></div><p>{n.noteText}</p><p className="text-xs">Author {n.authorUid}; captured {n.recordedAt}</p>{n.evidenceRef&&<p className="text-xs">Private evidence: {n.evidenceRef}</p>}</article>)}
          {noteCursor&&<button className="intel-button secondary" disabled={busy} onClick={()=>history(selected,noteCursor)}>Load more notes</button>}</section>
          {canWrite&&<form className="intel-panel intel-form" onSubmit={e=>{e.preventDefault();void submit({kind:'note',occurredOn:day,noteText:body,...(outcome?{outcomeType:outcome}:{})});}}>
            <h3>Add dated impact note</h3><label>Outcome date<input type="date" value={day} onChange={e=>setDay(e.target.value)} required className={box}/></label>
            <label>Structured outcome<select className={box} value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="">General note</option>{outcomes.map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Private narrative<textarea required maxLength={4000} className={box} value={body} onChange={e=>setBody(e.target.value)}/></label><button className="intel-button primary" disabled={busy} type="submit">Save note</button>
          </form>}
          {canWrite&&canVerify&&<form className="intel-panel intel-form" onSubmit={e=>{e.preventDefault();void submit({kind:'verify',noteId,decision,evidenceType:verificationEvidenceType,evidenceRef:evidence,reason});}}>
            <h3>Verify or dispute a structured outcome</h3><label>Outcome note<select required className={box} value={noteId} onChange={e=>setNoteId(e.target.value)}><option value="">Choose a note</option>{notes.filter(n=>n.kind==='note'&&n.outcomeType).map(n=><option value={n.noteId} key={n.noteId}>{n.occurredOn} {n.outcomeType}</option>)}</select></label>
            <label>Decision<select className={box} value={decision} onChange={e=>setDecision(e.target.value)}>{['verified','rejected','disputed'].map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Evidence type<select className={box} value={verificationEvidenceType} onChange={e=>setVerificationEvidenceType(e.target.value)}>{['staff_review','employer_confirmation','credential','provider_record','learner_statement','other'].map(x=><option key={x} value={x}>{labelStatus(x)}</option>)}</select></label>
            <label>Private evidence reference<input required maxLength={500} className={box} value={evidence} onChange={e=>setEvidence(e.target.value)}/></label>
            <label>Reason<textarea required maxLength={1000} className={box} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className="intel-button primary" disabled={busy} type="submit">Record verification</button>
          </form>}
          {canWrite&&canVerify&&<form className="intel-panel intel-form" onSubmit={e=>{e.preventDefault();void submit({kind:'status',evidence:{dimension:stage,value,observedAt:new Date(observed).toISOString(),evidenceRef:statusProof,programScope:stage==='completion'&&programScope,...(needsCorrection?{correctionReason}: {})}});}}>
            <h3>Record verified program evidence</h3>
            <label>Dimension<select className={box} value={stage} onChange={e=>{setStage(e.target.value);setValue('');}}>{['request','invitation','enrollment','completion'].map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Status<select required className={box} value={value} onChange={e=>setValue(e.target.value)}><option value="">Select</option>{({request:['requested','cancelled'],invitation:['pending','created','sent','accepted','expired','failed','revoked'],enrollment:['requested','confirmed','declined','withdrawn'],completion:['not_started','in_progress','completed','withdrawn']}[stage]||[]).map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Evidence date/time<input type="datetime-local" required className={box} value={observed} onChange={e=>setObserved(e.target.value)}/></label>
            {stage==='completion'&&<label><input type="checkbox" required checked={programScope} onChange={e=>setProgramScope(e.target.checked)}/> I verified program-level evidence (not one module).</label>}
            {needsCorrection&&<label>Verified correction reason<textarea required maxLength={1000} className={box} value={correctionReason} onChange={e=>setCorrectionReason(e.target.value)}/></label>}
            <label>Verified evidence reference<input required maxLength={500} className={box} value={statusProof} onChange={e=>setStatusProof(e.target.value)}/></label><button className="intel-button primary" type="submit" disabled={busy}>Record verified status</button>
          </form>}
        </div>:<div className="intel-panel intel-empty">Select an enrollment to review its status and private impact history.</div>}
        </div>
      </section>}
      <div className="intel-footer intel-no-print">{cursor&&<button className="intel-button secondary" onClick={()=>load(mode,cursor)} disabled={busy}>Load more records</button>}{busy&&<p role="status">Loading…</p>}</div>
    </>}
    {error&&<p role="alert" className="intel-error intel-no-print">{error}</p>}
    </div>
  </main>;
}
