import Scanner from './fridge/Scanner';
import ActionForm from './fridge/ActionForm';
import Label from './fridge/Label';
import {actionLabels,matchesVial,vialIdFromCode,SIMULATION_INVENTORY_QUERY,type ActionDetails} from './fridge/model';
import {SPECIMEN_FRIDGE,SPECIMEN_SLOTS,HISTOLOGY,SLIDE_RACK,SPECIMEN_EXPERIMENTS,ANTIBODY_WORKFLOW_STEPS,workflowSteps,type Specimen} from './simulation/specimens';
import {useEffect,useRef,useState} from 'react';
import { FlaskConical, Play, Pause, RotateCcw, ScanLine, Refrigerator, ChevronDown, ArrowUpRight, Package, Clock3, CheckCheck, Layers3, Microscope, SlidersHorizontal, X, Download, BarChart3, ClipboardList, Users, CircleHelp } from 'lucide-react';
import LabScene from './LabScene';
import ScenarioEditor,{downloadJson} from './ScenarioEditor';
import {DEFAULT_CONFIG,validateConfig,type ScenarioConfig} from './simulation/config';
import {METRICS,type ExperimentResult,type Metric} from './simulation/experiment';
import {LabSimulation,type Snapshot,type Policy,type OperatorAction} from './simulation/engine';
const clock=(s:number)=>`${String(9+Math.floor(s/3600)).padStart(2,'0')}:${String(Math.floor(s/60)%60).padStart(2,'0')}:${String(Math.floor(s)%60).padStart(2,'0')}`;
const location=(v:string)=>v==='fridge'?'Fridge 01':v==='discarded'?'Discarded':['Maya','Alex','Sam'][Number(v.slice(1))]??v;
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
    if(action.kind==='usage'&&(details.amount!==25||details.experiment!==action.experimentId)){
      setError('Enter the assigned experiment ID and 25 µL.');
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
      {action.kind==='usage'&&<p>{action.experimentId} · 25 µL used</p>}
      {action.kind==='return'&&<p>Vial placed in slot {action.expected}.</p>}
      {action.rejection?<><p className="fr-error" role="status">{action.rejection}</p><button onClick={()=>onResolve(action.id,true)}>Log rejected action</button></>:
        <ActionForm action={action.kind} slot={vial.recordedSlot} volume={vial.recordedVolume} onSubmit={confirm}/>}
    </>}
    {error&&<p className="fr-error" role="alert">{error}</p>}
    <button className="skip" onClick={()=>onResolve(action.id,false)}>Skip this action</button>
  </div>;
}
export default function App(){
  const [config,setConfig]=useState<ScenarioConfig>(()=>{try{const saved=localStorage.getItem('labfridge-config-v2');return saved?validateConfig(JSON.parse(saved)):{...DEFAULT_CONFIG};}catch{return {...DEFAULT_CONFIG};}});
  const [editing,setEditing]=useState(false);const [busy,setBusy]=useState(false);const [workerError,setWorkerError]=useState('');
  const [snapshot,setSnapshot]=useState<Snapshot>(()=>new LabSimulation().snapshot());
  const [policy,setPolicy]=useState<Policy>('manual');const [running,setRunning]=useState(false);const [speed,setSpeed]=useState(5);const [auto,setAuto]=useState(false);
  const [selected,setSelected]=useState('fridge');const [tab,setTab]=useState<'activity'|'inventory'|'requests'|'workflows'>('requests');const [comparison,setComparison]=useState<ExperimentResult|null>(null);const [help,setHelp]=useState(false);
  const worker=useRef<Worker|null>(null);
  const [resetting,setResetting]=useState(true);
  const [inventoryConnected,setInventoryConnected]=useState(false);
  const sendReset=(p:Policy,next:ScenarioConfig)=>{
    setRunning(false);setResetting(true);setWorkerError('');setInventoryConnected(false);
    const inventoryUrl=new URL('./api/fridge/simulation/',window.location.href).href;
    worker.current?.postMessage({type:'reset',policy:p,config:next,inventoryUrl});
  };
  useEffect(()=>{
    const w=new Worker(new URL('./simulation/worker.ts',import.meta.url),{type:'module'});
    worker.current=w;
    w.onmessage=({data})=>{
      if(data.type==='comparison'){setComparison(data.results);setBusy(false);return;}
      if(data.type==='error'){
        setWorkerError(data.message);setBusy(false);setRunning(false);setResetting(false);
        if(data.resetFailed)setInventoryConnected(false);
        return;
      }
      setSnapshot(data.snapshot);
      if(data.resetCompleted){setInventoryConnected(data.inventoryConnected);setResetting(false);}
    };
    sendReset(policy,config);
    return()=>w.terminate();
  },[]);
  useEffect(()=>{
    if(!running||resetting)return;
    const timer=setInterval(()=>worker.current?.postMessage({type:'advance',seconds:speed*.2,autoResolve:auto}),200);
    return()=>clearInterval(timer);
  },[running,speed,auto,resetting]);
  const reset=(p=policy)=>{setPolicy(p);sendReset(p,config);};
  const resolve=(id:number,performed:boolean)=>worker.current?.postMessage({type:'resolve',id,performed});
  const compare=()=>{setBusy(true);setWorkerError('');worker.current?.postMessage({type:'compare',config});};
  const applyConfig=(next:ScenarioConfig)=>{
    setConfig(next);setComparison(null);setEditing(false);
    sendReset(policy,next);
    try{localStorage.setItem('labfridge-config-v2',JSON.stringify(next));}catch{setWorkerError('Settings applied for this session, but browser storage is unavailable.');}
  };
  const exportRun=()=>downloadJson({schemaVersion:2,modelVersion:'0.2.0',config:snapshot.config,snapshot},`labfridge-${policy}-run.json`);
  const person=snapshot.scientists.find(s=>s.id===selected);const pending=snapshot.pending[0];
  const assignment=snapshot.requests.find(r=>r.technicianId===person?.id && r.completedAt===null);
  const staffTab=selected==='staff'||Boolean(person);
  const experimentTypes=Object.keys(SPECIMEN_EXPERIMENTS) as Specimen['experiment'][];
  const antibodyNames=[...new Set(snapshot.vials.map(v=>v.name))];
  const workflowCatalog=[
    {name:'Antibody assay',steps:ANTIBODY_WORKFLOW_STEPS},
    ...experimentTypes.map(name=>({name,steps:workflowSteps(name)})),
  ];
  const specimenFridge = selected==='specimen-fridge';
  const storedSpecimens = snapshot.specimens.filter(item=>item.location===SPECIMEN_FRIDGE);
  const histologySlides=snapshot.specimens.filter(item=>item.experiment===HISTOLOGY);
  const specimenRuns = snapshot.specimens.filter(item=>item.status==='archived').length;
  return <div className="app-shell">
    <header className="topbar labsim-header">
      <a className="brand" href="./"><span className="brand-icon"><FlaskConical size={22}/></span>LabSim</a>
      <section className="scenario-bar" aria-label="Scenario">
        <div className="policy-options" role="group" aria-label="Tracking policy">
          <button className={policy==='manual'?'chosen':''} aria-pressed={policy==='manual'} title="Switching policy restarts the run" disabled={resetting} onClick={()=>{if(policy!=='manual')reset('manual');}}>Spreadsheet baseline</button>
          <button className={policy==='qr'?'chosen':''} aria-pressed={policy==='qr'} title="Switching policy restarts the run" disabled={resetting} onClick={()=>{if(policy!=='qr')reset('qr');}}>QR-assisted</button>
        </div>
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
      <main className="main-panel">{resetting&&<div className="run-notice" role="status">Resetting simulation…</div>}{busy&&<div className="run-notice" role="status">Comparing {config.replications} runs per policy…</div>}{workerError&&<div className="config-error" role="alert">{workerError}</div>}<div className="main-heading"><div><h1>Lab workflows</h1></div><div className="workflow-actions"><div className="workflow-playback" role="group" aria-label="Simulation playback"><div className="time-block"><Clock3 size={17}/><strong>{clock(snapshot.time)}</strong><span>{running?'Running':'Paused'}</span></div><div className="transport"><button title="Reset simulation" aria-label="Reset simulation" disabled={resetting} className="icon-button" onClick={()=>reset()}><RotateCcw size={16}/></button><button className="play-button" disabled={resetting} onClick={()=>{setWorkerError('');setRunning(!running);}}>{running?<Pause size={16} fill="currentColor"/>:<Play size={16} fill="currentColor"/>}{running?'Pause':'Run simulation'}</button><select aria-label="Simulation speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>{[1,5,20,60].map(n=><option key={n} value={n}>{n}×</option>)}</select></div></div><button className="compare-button" onClick={()=>compare()}><BarChart3 size={16}/> Compare policies</button></div></div>
        <div className="lab-viewport"><LabScene snapshot={snapshot} selected={selected} onSelect={setSelected}/></div>
        <div className="metrics"><div><span><CheckCheck size={16}/> Experiments completed</span><strong title={`${snapshot.completed} antibody assays · ${specimenRuns} specimen experiments`}>{String(snapshot.completed+specimenRuns).padStart(2,'0')}<small> / this run</small></strong></div><div><span><Clock3 size={16}/> Average vial search</span><strong>{snapshot.searches?Math.round(snapshot.searchSeconds/snapshot.searches):'—'}<small> seconds</small></strong></div><div><span><Package size={16}/> Inventory accuracy</span><strong className={snapshot.accuracy<.8?'metric-amber':''}>{Math.round(snapshot.accuracy*100)}<small>%</small></strong></div><div><span><ScanLine size={16}/> Operator confirmations</span><strong>{String(snapshot.scans).padStart(2,'0')}<small> / {snapshot.skipped} skipped · {snapshot.rejected} rejected</small></strong></div></div>
        <section className="detail-panel"><div className="detail-tabs"><button className={tab==='requests'?'selected':''} onClick={()=>setTab('requests')}>Experiment requests <span>{snapshot.requests.filter(r=>r.technicianId===null&&!r.stockout).length} waiting</span></button><button className={tab==='activity'?'selected':''} onClick={()=>setTab('activity')}><ClipboardList size={16}/> Chain of custody <span>{snapshot.events.length}</span></button><button className={tab==='inventory'?'selected':''} onClick={()=>setTab('inventory')}><Package size={16}/> Vial inventory <span>9</span></button><button className={tab==='workflows'?'selected':''} onClick={()=>setTab('workflows')}>Workflows</button><span className="truth-legend"><i/> Physical truth <i className="recorded"/> Recorded action</span></div>
        {tab==='workflows'?<div className="workflow-catalog">{workflowCatalog.map(({name,steps})=>
          <details key={name}><summary>{name}</summary><ol>{steps.map(step=><li key={step}>{step}</li>)}</ol></details>
        )}</div>:tab==='requests'?<div className="inventory-scroll"><table><caption className="request-summary">{snapshot.requests.filter(r=>r.technicianId!==null&&r.completedAt===null).length} in progress · {snapshot.requests.filter(r=>r.completedAt!==null).length} completed · {snapshot.requests.filter(r=>r.stockout).length} blocked by stockouts</caption><thead><tr><th>Request</th><th>Workflow</th><th>Arrived</th><th>Assigned worker</th><th>Current step</th></tr></thead><tbody>{snapshot.requests.length===0&&<tr><td colSpan={5}>No experiment requests have arrived. Workers are waiting for scheduled arrivals.</td></tr>}{snapshot.requests.map(r=>{
          const staff=snapshot.scientists.find(s=>s.id===r.technicianId);
          return <tr key={r.id}><td><strong>{r.id}</strong><small>{r.kind==='antibody'?(r.vialId??`Anti-${r.target}`):(r.specimenId??'Unassigned specimen')}</small></td><td>{r.experiment}{r.target?` · Anti-${r.target}`:''}</td><td>{clock(r.arrivedAt)}</td><td>{staff?<button onClick={()=>setSelected(staff.id)}>{staff.name}</button>:r.stockout?'—':'Waiting'}</td><td>{r.stockout?'Stockout':r.completedAt!==null?'Complete':staff?workflowSteps(r.experiment)[r.step]:'Awaiting assignment'}</td></tr>;
        })}</tbody></table></div>:tab==='activity'?<div className="event-list">{[...snapshot.events].reverse().slice(0,30).map(e=><div className="event-row" key={e.id}><time>{clock(e.time)}</time><span className={`event-marker ${e.recorded?'recorded':''}`}/><strong>{e.vialId??'LAB'}</strong><div>{e.action}<small>{e.actor}</small></div><span className={`event-tag ${e.recorded?'recorded':''}`}>{e.recorded?'Recorded':'Physical event'}</span></div>)}</div>:<div className="inventory-scroll"><table><thead><tr><th>Vial / antibody</th><th>Actual / recorded slot</th><th>Physical location</th><th>Recorded location</th><th>Actual / recorded</th></tr></thead><tbody>{snapshot.vials.map(v=><tr key={v.id} className={v.location!==v.recordedLocation||v.volume!==v.recordedVolume||(v.location==='fridge'&&v.actualSlot!==v.recordedSlot)?'mismatch':''}><td><strong>{v.id}</strong><small>{v.name} · {v.lot}</small></td><td>{v.actualSlot} / {v.recordedSlot}</td><td>{location(v.location)}</td><td>{location(v.recordedLocation)}</td><td>{v.volume} / {v.recordedVolume} µL</td></tr>)}</tbody></table></div>}</section>

      </main>
      <aside className="inspector">
        <div className="actions inspector-tabs" aria-label="Lab inspector">
          <button onClick={()=>setSelected('fridge')} aria-pressed={selected==='fridge'}>Antibodies</button>
          <button onClick={()=>setSelected('specimen-fridge')} aria-pressed={specimenFridge}>Specimens</button>
          <button onClick={()=>setSelected('staff')} aria-pressed={staffTab}>Staff</button>
        </div>
        {pending&&!resetting&&<OperatorCard key={pending.id} action={pending} snapshot={snapshot} onResolve={resolve}/>}
        {(!staffTab||person)&&<div className="inspector-object"><div className="eyebrow">{person?'STAFF MEMBER':'COLD STORAGE'}</div><h2>{person?person.name:specimenFridge?'Specimen fridge':'Antibody fridge'}</h2><p>{person?person.role:`${specimenFridge?SPECIMEN_FRIDGE:'FRIDGE-01'} · Open wet lab`}</p><div className="object-status"><span className="status-dot"/>{person?person.stage==='idle'?'Available':person.stage:'Operational'}<span>{person?'ON SHIFT':'4°C'}</span></div>
          {person?<div className="person-detail"><span>Current task</span><strong>{person.stage==='walking'&&snapshot.time<person.travelStart?'Yielding to staff traffic · ':null}{person.task}</strong>{assignment&&<section className="workflow-steps"><strong>{assignment.experiment} · {assignment.id}</strong><ol>{workflowSteps(assignment.experiment).map((label,i)=><li key={label} aria-current={i===assignment.step?'step':undefined}>{label}<small>{i<assignment.step?'Done':i===assignment.step?'Current':'Upcoming'}</small></li>)}</ol></section>}<span>Material in custody</span><strong>{snapshot.vials.find(v=>v.holder===person.id)?.id??snapshot.specimens.find(item=>item.holder===person.id)?.id??'None'}</strong>{person.bay?<><span>Assigned workspace</span><strong>Lab bay {person.bay}</strong></>:null}<span>Completed experiments</span><strong>{person.experiments}</strong></div>:specimenFridge?<><div className="fridge-summary"><div><strong>{storedSpecimens.length}<small>/ {SPECIMEN_SLOTS.length}</small></strong><span>occupied slots</span></div><div><strong>{specimenRuns}</strong><span>archived samples</span></div></div><ul className="stock-summary">{experimentTypes.map(name=>{
            const remaining=snapshot.specimens.filter(item=>item.experiment===name).reduce((sum,item)=>sum+item.remaining,0);
            return <li key={name}>{name}<strong>{remaining?remaining+' remaining':'0 · Stockout'}</strong></li>;
          })}</ul><div className="section-title"><span>Specimen locations</span><span className="muted">Racks A–C</span></div><div className="storage-map">{SPECIMEN_SLOTS.map(slot=>{const item=snapshot.specimens.find(specimen=>specimen.slot===slot);const stored=item?.location===SPECIMEN_FRIDGE;return <div key={slot} className={stored?'occupied':'vacant'} title={item?`${item.id} · ${item.experiment} · ${snapshot.scientists.find(s=>s.id===item.location)?.name??item.location}`:'Empty slot'}><span className="mini-vial"/><strong>{slot}</strong><small>{stored?item.id:item?'Out':'Empty'}</small>{item&&<small>{item.remaining?item.remaining+' run left':'0 remaining'}</small>}</div>;})}</div>
          <div className="section-title"><span>Chemistry slide rack</span><span className="muted">{SLIDE_RACK}</span></div>
          <div className="storage-map">{histologySlides.map(slide=><div key={slide.id} className={slide.location===SLIDE_RACK?'occupied':'vacant'}><strong>{slide.slot}</strong><small>{slide.id}</small><small>{slide.status==='archived'?'Archived':slide.location===SLIDE_RACK?'In rack':'Out'}</small></div>)}</div>
          <ul className="stock-summary"><li>Staining reagent batches<strong>{snapshot.histologyReagentBatches||'0 · Stockout'}</strong></li><li>Chemical waste batches logged<strong>{snapshot.histologyWasteBatches}</strong></li></ul>
          </>:<><div className="fridge-summary"><div><strong>{snapshot.vials.filter(v=>v.location==='fridge').length}<small>/ 9</small></strong><span>vials in fridge</span></div><div><strong>{snapshot.fridgeQueue.length}</strong><span>staff waiting</span></div></div><ul className="stock-summary">{antibodyNames.map(name=>{
            const remaining=snapshot.vials.filter(v=>v.name===name).reduce((sum,v)=>sum+v.volume,0);
            return <li key={name}>{name}<strong>{remaining?remaining+' µL':'0 µL · Stockout'}</strong></li>;
          })}</ul><div className="section-title"><span>Vial locations</span><span className="muted">Rack A–D</span></div><div className="storage-map">{snapshot.vials.map(v=><div key={v.id} title={`${v.id} · ${v.name} · ${v.volume} µL · ${location(v.location)}`} className={v.location==='fridge'?'occupied':'vacant'}><span className="mini-vial"/><strong>{v.actualSlot}</strong><small>{v.location==='fridge'?v.id:v.volume===0?'Depleted':'Out'}</small><small>{v.volume} µL</small></div>)}</div></>}
        </div>}
        {staffTab&&<div className="staff-section"><div className="section-title"><span>On the lab floor</span><span className="muted">{snapshot.scientists.length} staff</span></div>{snapshot.scientists.map(s=><button key={s.id} className={`staff-card ${selected===s.id?'selected':''}`} onClick={()=>setSelected(s.id)}><span className="avatar" style={{background:s.color}}>{s.name.split(' ').map(w=>w[0]).join('')}</span><span><strong>{s.name}</strong><small>{s.bay?`Bay ${s.bay} · `:null}{s.task}</small></span><span className={`staff-status ${s.stage==='operator'?'waiting':''}`}/></button>)}</div>}

      </aside>
    </div>
    {editing&&<ScenarioEditor config={config} onApply={applyConfig} onClose={()=>setEditing(false)}/>}
    {(comparison||help)&&<div className="modal-backdrop" onClick={()=>{setComparison(null);setHelp(false);}}><section className="modal comparison-modal" role="dialog" aria-modal="true" aria-label={comparison?'Policy comparison':'Model assumptions'} onClick={e=>e.stopPropagation()}><button className="modal-close icon-button" aria-label="Close dialog" onClick={()=>{setComparison(null);setHelp(false);}}><X size={20}/></button><h2>{comparison?'Policy comparison':'About the simulation'}</h2>{comparison?<>
      <p>{comparison.config.replications} runs per policy · {comparison.config.durationMinutes} simulated minutes per run · seeds {comparison.config.seed}–{comparison.config.seed+comparison.config.replications-1}. Inputs remain uncalibrated assumptions.</p>
      <div className="comparison-scroll"><table className="comparison-table"><thead><tr><th>Measure</th><th>Spreadsheet mean</th><th>QR mean</th><th>QR − manual<small>95% interval for mean difference</small></th></tr></thead><tbody>{(Object.keys(METRICS) as Metric[]).map(key=><tr key={key}><th>{METRICS[key]}</th><td>{comparison.manual[key].mean.toFixed(1)}<small>range {comparison.manual[key].min.toFixed(1)}–{comparison.manual[key].max.toFixed(1)}</small></td><td>{comparison.qr[key].mean.toFixed(1)}<small>range {comparison.qr[key].min.toFixed(1)}–{comparison.qr[key].max.toFixed(1)}</small></td><td>{comparison.difference[key].mean.toFixed(1)}<small>{comparison.difference[key].low.toFixed(1)} to {comparison.difference[key].high.toFixed(1)}</small></td></tr>)}</tbody></table></div>
      <div className="assumption-note">Intervals describe simulation sampling variation under these fixed assumptions; they do not quantify uncertainty in real lab outcomes. Paired runs share task-keyed random draws. Search samples are uniform within the entered bounds; operator completion is sampled independently per step. Effort includes modeled action time, excludes waiting for user input, and counts actions started before the run ends. The lab has finite stock: 27 assays maximum. Longer runs can hide workflow differences after depletion.</div>
      <div className="config-tools"><button onClick={()=>downloadJson({schemaVersion:2,modelVersion:'0.2.0',...comparison},'labfridge-policy-experiment.json')}><Download size={16}/>Export results and assumptions</button><button onClick={()=>{setComparison(null);setEditing(true);}}>Adjust assumptions</button></div>
    </>:<><p>This prototype explores material movement, equipment contention and human inventory workflows in an R&D lab.</p><ul><li>Three wet-lab staff run the antibody workflow with nine vials, one fridge retrieval slot and configurable reader capacity. Two bay staff run schematic flow cytometry, ddPCR and microscopy jobs. Six synthetic specimens start in FRIDGE-02. H&amp;E staining starts with two pre-cut research slides in the chemistry rack, uses the fume hood and a separate chemical waste log, then goes through external scanning and digital review. Equipment times are illustrative, and policy comparisons report antibody outcomes.</li><li>Each assay consumes 25 µL. Staff return remaining material or discard empty vials.</li><li>Accuracy requires recorded quantity, location and (while stored) slot to match physical truth.</li><li>Workflow assumptions configure search time, operator effort, completed updates, misplaced returns and assay timing. No measured lab data has been supplied.</li><li>Automated operator mode samples the configured QR completion probability. Manual confirmations and skips remain available.</li><li>JSON export includes configuration and custody history. Comparison exports include every run and the paired mean-difference intervals.</li><li>Walking staff yield before departure when their paths conflict. Staff at shared workstations are represented by fixed interaction points.</li><li>The local fridge inventory records simulated antibody actions and accepts phone confirmations for pending QR tasks. Starting a new run restores the demo inventory. Policy comparisons use modeled timings. Fridge return contention and scientific outcomes are outside this version.</li></ul></>}</section></div>}
  </div>;
}
