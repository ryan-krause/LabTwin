import Scanner from './fridge/Scanner';
import ActionForm from './fridge/ActionForm';
import Label from './fridge/Label';
import {actionLabels,matchesVial,vialIdFromCode,SIMULATION_INVENTORY_QUERY,type ActionDetails} from './fridge/model';
import {SPECIMEN_FRIDGE,SPECIMEN_SLOTS,HISTOLOGY,DISPOSITION_QUARANTINE,SPECIMEN_EXPERIMENTS,ANTIBODY_WORKFLOW_STEPS,QUARANTINE_WORKFLOW_STEPS,workflowSteps,type Specimen} from './simulation/specimens';
import {useEffect,useRef,useState} from 'react';
import { FlaskConical, Play, Pause, RotateCcw, ScanLine, Refrigerator, Package, Clock3, CheckCheck, SlidersHorizontal, X, Download, ClipboardList, CircleHelp, ShieldAlert } from 'lucide-react';
import LabScene from './LabScene';
import FridgeInventory from './FridgeInventory';
import ScenarioEditor,{downloadJson} from './ScenarioEditor';
import {DEFAULT_CONFIG,validateConfig,type ScenarioConfig} from './simulation/config';
import {LabSimulation,type Snapshot,type OperatorAction} from './simulation/engine';
const clock=(s:number)=>`${String(9+Math.floor(s/3600)).padStart(2,'0')}:${String(Math.floor(s/60)%60).padStart(2,'0')}:${String(Math.floor(s)%60).padStart(2,'0')}`;
function OperatorCard({action,snapshot,onResolve}:{action:OperatorAction;snapshot:Snapshot;onResolve:(id:number,performed:boolean)=>void}){
  const [code,setCode]=useState('');
  const [query,setQuery]=useState('');
  const [verified,setVerified]=useState(false);
  const [showLabel,setShowLabel]=useState(false);
  const [error,setError]=useState('');
  const scientist=snapshot.scientists.find(s=>s.id===action.scientistId)!;
  const vial=snapshot.vials.find(item=>item.id===action.vialId)!;
  const matches=snapshot.vials.filter(item=>query.trim()&&item.recordedLocation==='fridge'&&matchesVial({...item,slot:item.recordedSlot},query));
  const checkCode=(input:string)=>{
    if(vialIdFromCode(input)!==vial.id){
      setError('This code does not match the assigned vial.');
      return;
    }
    setError('');
    setVerified(true);
  };
  const confirm=(details:ActionDetails)=>{
    if(action.kind==='usage'&&(details.amount!==action.amount||details.experiment!==action.experimentId)){
      setError(`Enter the assigned experiment ID and ${action.amount} µL.`);
      return;
    }
    if(action.kind==='return'&&details.slot!==action.expected){
      setError('Enter the slot where the vial was placed.');
      return;
    }
    onResolve(action.id,true);
  };
  const ready=verified||action.kind==='usage';
  return <div className="operator-card">
    <div className="eyebrow">FRIDGE REHEARSAL</div>
    <h3>{actionLabels[action.kind]}</h3>
    <p>{scientist.name} · {vial.name} · {vial.id}</p>
    {action.kind==='checkout'&&<div className="fr-rehearsal-search">
      <label>Recorded inventory<input type="search" placeholder="Search antibody or vial ID" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      {query.trim()&&(matches.length?<ul>{matches.map(item=><li key={item.id}>{item.id} · {item.recordedSlot} · {item.recordedVolume} µL</li>)}</ul>:<p>No stored vials match.</p>)}
    </div>}
    {!ready&&<>
      <Scanner onCode={checkCode}/>
      <form className="fr-code-form" onSubmit={e=>{e.preventDefault();checkCode(code);}}>
        <input aria-label="Vial ID" placeholder="Enter vial ID" value={code} onChange={e=>{setCode(e.target.value);setError('');}} required/>
        <button type="submit">Verify</button>
      </form>
      <button type="button" aria-expanded={showLabel} onClick={()=>setShowLabel(!showLabel)}>Rehearsal QR label</button>
      {showLabel&&<Label id={vial.id} name={vial.name} rehearsal/>}
    </>}
    {ready&&<>
      {action.kind==='usage'&&<p>{action.experimentId} · {action.amount} µL used</p>}
      {action.kind==='return'&&<p>Vial placed in slot {action.expected}.</p>}
      {action.rejection?<><p className="fr-error" role="status">{action.rejection}</p><button onClick={()=>onResolve(action.id,true)}>Log rejected action</button></>:
        <ActionForm action={action.kind} slot={vial.recordedSlot} volume={vial.recordedVolume} suggestedAmount={action.amount} storageTemp={vial.storageTemp} maxFreezeThaw={vial.maxFreezeThaw} quarantined={vial.recordedStability.quarantined} onSubmit={confirm}/>}
    </>}
    {error&&<p className="fr-error" role="alert">{error}</p>}
    <button className="skip" onClick={()=>onResolve(action.id,false)}>Skip this action</button>
  </div>;
}
export default function App(){
  const [config,setConfig]=useState<ScenarioConfig>(()=>{try{const saved=localStorage.getItem('labfridge-config-v2');return saved?validateConfig(JSON.parse(saved)):{...DEFAULT_CONFIG};}catch{return {...DEFAULT_CONFIG};}});
  const [editing,setEditing]=useState(false);const [workerError,setWorkerError]=useState('');
  const [snapshot,setSnapshot]=useState<Snapshot>(()=>new LabSimulation().snapshot());
  const [running,setRunning]=useState(false);const [speed,setSpeed]=useState(5);const [auto,setAuto]=useState(false);
  const [selected,setSelected]=useState('fridge');const [tab,setTab]=useState<'activity'|'requests'|'completed'|'workflows'>('requests');const [help,setHelp]=useState(false);
  const worker=useRef<Worker|null>(null);
  const [resetting,setResetting]=useState(true);
  const [inventoryConnected,setInventoryConnected]=useState(false);
  const sendReset=(next:ScenarioConfig)=>{
    setRunning(false);setResetting(true);setWorkerError('');setInventoryConnected(false);
    const inventoryUrl=new URL('./api/fridge/simulation/',window.location.href).href;
    worker.current?.postMessage({type:'reset',config:next,inventoryUrl});
  };
  useEffect(()=>{
    const w=new Worker(new URL('./simulation/worker.ts',import.meta.url),{type:'module'});
    worker.current=w;
    w.onmessage=({data})=>{
      if(data.type==='error'){
        setWorkerError(data.message);setRunning(false);setResetting(false);
        if(data.resetFailed)setInventoryConnected(false);
        return;
      }
      setSnapshot(data.snapshot);
      if(data.resetCompleted){setInventoryConnected(data.inventoryConnected);setResetting(false);}
    };
    sendReset(config);
    return()=>w.terminate();
  },[]);
  useEffect(()=>{
    if(!running||resetting)return;
    const timer=setInterval(()=>worker.current?.postMessage({type:'advance',seconds:speed*.2,autoResolve:auto}),200);
    return()=>clearInterval(timer);
  },[running,speed,auto,resetting]);
  const reset=()=>sendReset(config);
  const resolve=(id:number,performed:boolean)=>worker.current?.postMessage({type:'resolve',id,performed});
  const applyConfig=(next:ScenarioConfig)=>{
    setConfig(next);setEditing(false);
    sendReset(next);
    try{localStorage.setItem('labfridge-config-v2',JSON.stringify(next));}catch{setWorkerError('Settings applied for this session, but browser storage is unavailable.');}
  };
  const exportRun=()=>downloadJson({schemaVersion:2,modelVersion:'0.2.0',config:snapshot.config,snapshot},'labtwin-run.json');
  const person=snapshot.scientists.find(s=>s.id===selected);const pending=snapshot.pending[0];
  const assignment=snapshot.requests.find(r=>r.technicianId===person?.id && r.completedAt===null);
  const activeRequests=snapshot.requests.filter(request=>request.completedAt===null&&request.technicianId!==null);
  const waitingRequests=snapshot.requests.filter(request=>request.completedAt===null&&request.technicianId===null&&!request.stockout);
  const blockedRequests=snapshot.requests.filter(request=>request.completedAt===null&&request.technicianId===null&&request.stockout);
  const completedRequests=snapshot.requests.filter(request=>request.completedAt!==null).sort((a,b)=>b.completedAt!-a.completedAt!);
  const requestRows=tab==='completed'?completedRequests:[...activeRequests,...waitingRequests,...blockedRequests];
  const staffTab=selected==='staff'||Boolean(person);
  const experimentTypes=Object.keys(SPECIMEN_EXPERIMENTS) as Specimen['experiment'][];
  const antibodyTargets=[...new Set(snapshot.vials.map(v=>v.target))];
  const workflowCatalog=[
    {name:'Antibody assay',steps:ANTIBODY_WORKFLOW_STEPS},
    {name:DISPOSITION_QUARANTINE,steps:QUARANTINE_WORKFLOW_STEPS},
    ...experimentTypes.map(name=>({name,steps:workflowSteps(name)})),
  ];
  const specimenFridge = selected==='specimen-fridge';
  const storedSpecimens = snapshot.specimens.filter(item=>item.location===SPECIMEN_FRIDGE);
  const specimenRuns = snapshot.specimens.filter(item=>item.status==='archived').length;
  return <div className="app-shell">
    <header className="topbar labtwin-header">
      <a className="brand" href="./"><span className="brand-icon"><FlaskConical size={22}/></span>LabTwin</a>
      <section className="scenario-bar" aria-label="Scenario">
        <label className="toggle-row">
          <span>Automate operator actions</span>
          <input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/>
          <span className="toggle"/>
        </label>
        <button disabled={resetting} onClick={()=>setEditing(true)} title={`Seed ${config.seed} · Uncalibrated`}><SlidersHorizontal size={16}/> Edit assumptions</button>
      </section>
      <div className="header-actions">
        {inventoryConnected&&<a className="fridge-app-link" href={`./fridge.html?${SIMULATION_INVENTORY_QUERY}`} target="_blank" rel="noreferrer"><Refrigerator size={16}/> Fridge inventory</a>}
        <button className="icon-button" onClick={()=>setHelp(true)} title="About this model" aria-label="About this model"><CircleHelp size={19}/></button>
        <button onClick={exportRun}><Download size={15}/> Export run</button>
      </div>
    </header>
    <div className="workspace">
      <main className="main-panel">{resetting&&<div className="run-notice" role="status">Resetting simulation…</div>}{workerError&&<div className="config-error" role="alert">{workerError}</div>}<div className="main-heading"><div><h1>Lab workflows</h1></div><div className="workflow-actions"><div className="workflow-playback" role="group" aria-label="Simulation playback"><div className="time-block"><Clock3 size={17}/><strong>{clock(snapshot.time)}</strong><span>{running?'Running':'Paused'}</span></div><div className="transport"><button title="Reset simulation" aria-label="Reset simulation" disabled={resetting} className="icon-button" onClick={()=>reset()}><RotateCcw size={16}/></button><button className="play-button" disabled={resetting} onClick={()=>{setWorkerError('');setRunning(!running);}}>{running?<Pause size={16} fill="currentColor"/>:<Play size={16} fill="currentColor"/>}{running?'Pause':'Run simulation'}</button><select aria-label="Simulation speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>{[1,5,20,60].map(n=><option key={n} value={n}>{n}×</option>)}</select></div></div></div></div>
        <div className="lab-viewport"><LabScene snapshot={snapshot} selected={selected} onSelect={setSelected}/></div>
        <div className="metrics"><div><span><CheckCheck size={16}/> Experiments completed</span><strong title={`${snapshot.completed} antibody assays · ${specimenRuns} specimen experiments · ${snapshot.abortedPlates} aborted 96-well plates · ${snapshot.lowVolumeSkips} low-volume skips`}>{String(snapshot.completed+specimenRuns).padStart(2,'0')}<small> / this run{snapshot.abortedPlates>0?` · ${snapshot.abortedPlates} aborted`:''}</small></strong></div><div><span><Clock3 size={16}/> Average vial search</span><strong>{snapshot.searches?Math.round(snapshot.searchSeconds/snapshot.searches):'—'}<small> seconds</small></strong></div><div><span><Package size={16}/> Inventory accuracy</span><strong className={snapshot.accuracy<.8?'metric-amber':''}>{Math.round(snapshot.accuracy*100)}<small>%</small></strong></div><div><span><ScanLine size={16}/> Operator confirmations</span><strong>{String(snapshot.scans).padStart(2,'0')}<small> / {snapshot.skipped} skipped · {snapshot.rejected} rejected</small></strong></div><div><span><ShieldAlert size={16}/> Stability alarms</span><strong className={snapshot.activeAlarms>0||snapshot.compromisedAssays>0?'metric-alarm':snapshot.activeWarnings>0?'metric-amber':''}>{String(snapshot.activeAlarms).padStart(2,'0')}<small> quarantined · {snapshot.compromisedAssays} compromised</small></strong></div></div>
        <section className="detail-panel"><div className="detail-tabs"><button className={tab==='requests'?'selected':''} aria-pressed={tab==='requests'} onClick={()=>setTab('requests')}>Experiment requests <span>{activeRequests.length} active · {waitingRequests.length} requested</span></button><button className={tab==='completed'?'selected':''} aria-pressed={tab==='completed'} onClick={()=>setTab('completed')}>Completed experiments <span>{completedRequests.length}</span></button><button className={tab==='activity'?'selected':''} onClick={()=>setTab('activity')}><ClipboardList size={16}/> Chain of custody <span>{snapshot.events.length}</span></button><button className={tab==='workflows'?'selected':''} onClick={()=>setTab('workflows')}>Workflows</button><span className="truth-legend"><i/> Physical truth <i className="recorded"/> Recorded action</span></div>
        {tab==='workflows'?<div className="workflow-catalog">{workflowCatalog.map(({name,steps})=>
          <details key={name}><summary>{name}</summary><ol>{steps.map(step=><li key={step}>{step}</li>)}</ol></details>
        )}</div>:(tab==='requests'||tab==='completed')?<div className="inventory-scroll"><table><caption className="request-summary">{tab==='completed'?`${completedRequests.length} completed experiments · Most recent first`:`${activeRequests.length} active · ${waitingRequests.length} requested · ${blockedRequests.length} blocked by stockouts`}</caption><thead><tr><th>Request</th><th>Workflow</th><th>Arrived</th><th>Assigned worker</th><th>{tab==='completed'?'Completed':'Current step'}</th></tr></thead><tbody>{requestRows.length===0&&<tr><td colSpan={5}>{tab==='completed'?'No experiments have completed yet.':snapshot.requests.length===0?'No experiment requests have arrived. Workers are waiting for scheduled arrivals.':'No active or waiting experiment requests.'}</td></tr>}{requestRows.map(r=>{
          const staff=snapshot.scientists.find(s=>s.id===r.technicianId);
          return <tr key={r.id}><td><strong>{r.id}</strong><small>{r.kind==='antibody'?(r.vialId??`Anti-${r.target}`):r.kind==='quarantine'?(r.vialId??'Quarantined vial'):(r.specimenId??'Unassigned specimen')}</small></td><td>{r.experiment}{r.target?` · Anti-${r.target}`:''}</td><td>{clock(r.arrivedAt)}</td><td>{staff?<button onClick={()=>setSelected(staff.id)}>{staff.name}</button>:r.stockout?'—':'Waiting'}</td><td>{r.completedAt!==null?clock(r.completedAt):r.stockout?'Stockout':staff?<><small>Active</small>{workflowSteps(r.experiment)[r.step]}</>:'Requested · Awaiting assignment'}</td></tr>;
        })}</tbody></table></div>:<div className="event-list">{[...snapshot.events].reverse().slice(0,30).map(e=><div className="event-row" key={e.id}><time>{clock(e.time)}</time><span className={`event-marker ${e.recorded?'recorded':''}`}/><strong>{e.vialId??'LAB'}</strong><div>{e.action}<small>{e.actor}</small></div><span className={`event-tag ${e.recorded?'recorded':''}`}>{e.recorded?'Recorded':'Physical event'}</span></div>)}</div>}</section>

      </main>
      <aside className="inspector">
        <div className="actions inspector-tabs" aria-label="Lab inspector">
          <button onClick={()=>setSelected('fridge')} aria-pressed={selected==='fridge'}>Antibodies</button>
          <button onClick={()=>setSelected('specimen-fridge')} aria-pressed={specimenFridge}>Specimens</button>
          <button onClick={()=>setSelected('staff')} aria-pressed={staffTab}>Staff</button>
        </div>
        {pending&&!resetting&&<OperatorCard key={pending.id} action={pending} snapshot={snapshot} onResolve={resolve}/>}
        {(!staffTab||person)&&<div className="inspector-object"><div className="eyebrow">{person?'STAFF MEMBER':'COLD STORAGE'}</div><h2>{person?person.name:specimenFridge?'Specimen fridge':'Antibody fridge'}</h2><p>{person?person.role:`${specimenFridge?SPECIMEN_FRIDGE:'FRIDGE-01'} · Open wet lab`}</p><div className="object-status"><span className="status-dot"/>{person?person.stage==='idle'?'Available':person.stage:'Operational'}<span>{person?'ON SHIFT':specimenFridge?'4°C':'4°C / −20°C'}</span></div>
          {person?<div className="person-detail"><span>Current task</span><strong>{person.stage==='walking'&&snapshot.time<person.travelStart?'Yielding to staff traffic · ':null}{person.task}</strong>{assignment&&<section className="workflow-steps"><strong>{assignment.experiment} · {assignment.id}</strong><ol>{workflowSteps(assignment.experiment).map((label,i)=><li key={label} aria-current={i===assignment.step?'step':undefined}>{label}<small>{i<assignment.step?'Done':i===assignment.step?'Current':'Upcoming'}</small></li>)}</ol></section>}<span>Material in custody</span><strong>{snapshot.vials.find(v=>v.holder===person.id)?.id??snapshot.specimens.find(item=>item.holder===person.id)?.id??'None'}</strong>{person.bay?<><span>Assigned workspace</span><strong>Lab bay {person.bay}</strong></>:null}<span>Completed experiments</span><strong>{person.experiments}</strong></div>:specimenFridge?<><div className="fridge-summary"><div><strong>{storedSpecimens.length}<small>/ {SPECIMEN_SLOTS.length}</small></strong><span>occupied slots</span></div><div><strong>{snapshot.specimens.filter(item=>item.experiment!==HISTOLOGY&&item.status==='archived').length}</strong><span>archived specimens</span></div></div><ul className="stock-summary">{experimentTypes.filter(name=>name!==HISTOLOGY).map(name=>{
            const remaining=snapshot.specimens.filter(item=>item.experiment===name).reduce((sum,item)=>sum+item.remaining,0);
            return <li key={name}>{name}<strong>{remaining?remaining+' remaining':'0 · Stockout'}</strong></li>;
          })}</ul><FridgeInventory key="specimen-inventory" snapshot={snapshot} kind="specimen"/>
          <FridgeInventory key="slide-inventory" snapshot={snapshot} kind="slides"/>
          <ul className="stock-summary"><li>Staining reagent batches<strong>{snapshot.histologyReagentBatches||'0 · Stockout'}</strong></li><li>Chemical waste batches logged<strong>{snapshot.histologyWasteBatches}</strong></li></ul>
          </>:<><div className="fridge-summary"><div><strong>{snapshot.vials.filter(v=>v.location==='fridge').length}<small>/ {snapshot.vials.length}</small></strong><span>vials in fridge</span></div><div><strong className={snapshot.quarantinedVials>0?'metric-alarm':''}>{snapshot.quarantinedVials}</strong><span>quarantined</span></div><div><strong>{snapshot.fridgeQueue.length}</strong><span>staff waiting</span></div></div><details className="stock-disclosure"><summary><span>Stock by target</span><strong>{antibodyTargets.length} targets · {snapshot.vials.filter(v=>!v.recordedStability.quarantined&&v.recordedVolume>=Math.max(v.assayVolume,snapshot.config.plateRequiredVolume)).reduce((sum,v)=>sum+v.recordedVolume,0).toLocaleString()} µL</strong></summary><ul className="stock-summary">{antibodyTargets.map(target=>{
            const group=snapshot.vials.filter(v=>v.target===target);
            const usable=group.filter(v=>!v.recordedStability.quarantined && v.recordedVolume>=Math.max(v.assayVolume,snapshot.config.plateRequiredVolume));
            const remaining=usable.reduce((sum,v)=>sum+v.recordedVolume,0);
            const quarantined=group.filter(v=>v.recordedStability.quarantined).length;
            return <li key={target}>Anti-{target}<strong>{remaining?`${remaining.toLocaleString()} µL${quarantined?` · ${quarantined} quar.`:''}`:quarantined?`0 usable · ${quarantined} quarantined`:'0 µL · Stockout'}</strong></li>;
          })}</ul></details><FridgeInventory key="antibody-inventory" snapshot={snapshot} kind="antibody"/></>}
        </div>}
        {staffTab&&<div className="staff-section"><div className="section-title"><span>On the lab floor</span><span className="muted">{snapshot.scientists.length} staff</span></div>{snapshot.scientists.map(s=><button key={s.id} className={`staff-card ${selected===s.id?'selected':''}`} onClick={()=>setSelected(s.id)}><span className="avatar" style={{background:s.color}}>{s.name.split(' ').map(w=>w[0]).join('')}</span><span><strong>{s.name}</strong><small>{s.bay?`Bay ${s.bay} · `:null}{s.task}</small></span><span className={`staff-status ${s.stage==='operator'?'waiting':''}`}/></button>)}</div>}

      </aside>
    </div>
    {editing&&<ScenarioEditor config={config} onApply={applyConfig} onClose={()=>setEditing(false)}/>}
    {help&&<div className="modal-backdrop" onClick={()=>setHelp(false)}><section className="modal" role="dialog" aria-modal="true" aria-label="Model assumptions" onClick={e=>e.stopPropagation()}><button className="modal-close icon-button" aria-label="Close dialog" onClick={()=>setHelp(false)}><X size={20}/></button><h2>About the simulation</h2><p>This prototype explores material movement, equipment contention and human inventory workflows in an R&D lab.</p><ul><li>Three wet-lab staff run the antibody workflow with 80 vials across four dual-zone shelves (S1–S2 at 4 °C, S3–S4 at −20 °C), six racks, and ten 5×5 storage boxes (250 wells), plus one fridge retrieval slot and configurable reader capacity. Two bay staff run schematic flow cytometry, ddPCR and microscopy jobs. Six synthetic specimens start in FRIDGE-02. H&amp;E staining starts with two pre-cut research slides in the chemistry rack, uses the fume hood and a separate chemical waste log, then goes through external scanning and digital review. Equipment times are illustrative.</li><li>Each vial uses realistic commercial volumes (50–2,000 µL), per-assay draws (2–25 µL), and commercial vendors. Shelves S1–S2 are 4 °C (freeze-prohibited conjugates) and S3–S4 are −20 °C (purified stocks and aliquots with freeze-thaw limits). Cumulative room-temperature exposure and freeze-thaw cycles trigger warnings and quarantine alarms that block checkout by default.</li><li>Accuracy requires recorded quantity, location and (while stored) slot to match physical truth.</li><li>Workflow assumptions configure search time, operator effort, completed updates, misplaced returns and assay timing. No measured lab data has been supplied.</li><li>Automated operator mode samples the configured QR completion probability. Manual confirmations and skips remain available.</li><li>JSON export includes configuration and custody history.</li><li>Walking staff yield before departure when their paths conflict. Staff at shared workstations are represented by fixed interaction points.</li><li>The local fridge inventory records simulated antibody actions and accepts phone confirmations for pending QR tasks. Starting a new run restores the demo inventory. Fridge return contention and scientific outcomes are outside this version.</li></ul></section></div>}
  </div>;
}
