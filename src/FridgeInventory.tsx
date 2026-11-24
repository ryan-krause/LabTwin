import {useState} from 'react';
import type {Snapshot} from './simulation/engine';
import {HISTOLOGY, SPECIMEN_FRIDGE, SPECIMEN_SLOTS, SLIDE_RACK} from './simulation/specimens';

export default function FridgeInventory({snapshot, kind}:{snapshot:Snapshot; kind:'antibody'|'specimen'|'slides'}) {
  const [query,setQuery]=useState('');
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const title=kind==='antibody'?'Vial locations':kind==='slides'?'Chemistry slide rack':'Specimen locations';
  const location=(value:string)=>snapshot.scientists.find(person=>person.id===value)?.name ??
    ({fridge:'Antibody fridge',discarded:'Discarded',[SPECIMEN_FRIDGE]:'Specimen fridge',[SLIDE_RACK]:'Chemistry rack'}[value]??value);
  const records=kind==='antibody'?snapshot.vials.map(vial=>({
    id:vial.id, slot:vial.actualSlot, stored:vial.location==='fridge', name:vial.name, context:`${vial.target} · Lot ${vial.lot}`,
    status:vial.location==='discarded'?'Discarded':vial.location==='fridge'?'In fridge':'Checked out',
    search:[vial.target,vial.lot,vial.actualSlot,vial.recordedSlot,location(vial.location),location(vial.recordedLocation)].join(' '),
    mismatch:vial.location!==vial.recordedLocation || vial.volume!==vial.recordedVolume || (vial.location==='fridge'&&vial.actualSlot!==vial.recordedSlot),
    fields:[['Actual location',location(vial.location)],['Recorded location',location(vial.recordedLocation)],
      ['Actual slot',vial.actualSlot],['Recorded slot',vial.recordedSlot],
      ['Actual volume',`${vial.volume} µL`],['Recorded volume',`${vial.recordedVolume} µL`],
      ['Holder',vial.holder?location(vial.holder):'None']],
  })):snapshot.specimens.filter(item=>kind==='slides'?item.experiment===HISTOLOGY:item.experiment!==HISTOLOGY).map(item=>({
    id:item.id, slot:item.slot, stored:item.location===(kind==='slides'?SLIDE_RACK:SPECIMEN_FRIDGE), name:item.experiment, context:'',
    status:item.status==='archived'?'Archived':item.status==='ready'?'Ready':'In progress',
    search:[item.slot,location(item.location),item.holder?location(item.holder):''].join(' '),
    mismatch:false,
    fields:[['Current location',location(item.location)],['Storage slot',item.slot],['Remaining runs',String(item.remaining)],['Holder',item.holder?location(item.holder):'None']],
  }));
  const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches=records.filter(record=>terms.every(term=>`${record.id} ${record.name} ${record.context} ${record.status} ${record.search}`.toLowerCase().includes(term)));
  const selected=records.find(record=>record.id===selectedId);
  const history=selected?snapshot.events.filter(event=>event.vialId===selected.id).slice(-5).reverse():[];
  const slots=kind==='specimen'?SPECIMEN_SLOTS:records.map(record=>record.slot);
  return <section className="fridge-inventory" aria-label={title}>
    <div className="section-title"><h3>{title}</h3><span className="muted">{kind==='slides'?SLIDE_RACK:`${matches.length} / ${records.length}`}</span></div>
    <label className="fridge-inventory-search">Search {kind==='antibody'?'vials':kind==='slides'?'slides':'specimens'}
      <input type="search" value={query} onChange={event=>{setQuery(event.target.value);setSelectedId(null);}} placeholder={kind==='antibody'?'ID, antibody, lot, slot or holder':'ID, workflow, slot or holder'}/>
    </label>
    <div className="storage-map inventory-location-map">
      {slots.map((slot,index)=>{
        const record=kind==='antibody'?records[index]:records.find(item=>item.slot===slot);
        if(record?!matches.includes(record):terms.length>0)return null;
        return <button key={record?.id??slot} type="button" disabled={!record}
          className={`${record?.stored?'occupied':'vacant'}${record?.mismatch?' location-mismatch':''}`}
          aria-label={record?`${slot}: ${record.id}, ${record.name}, ${record.status}`:`${slot}: Empty`}
          aria-pressed={record?selectedId===record.id:undefined}
          aria-controls={record?`${kind}-inventory-details`:undefined}
          onClick={()=>setSelectedId(record!.id)}>
          <span className="mini-vial" aria-hidden="true"/><strong>{slot}</strong>
          <small>{record?.id??'Empty'}</small><small>{record?.status??'Available slot'}</small>
        </button>;
      })}
    </div>
    {matches.length===0&&<p className="inventory-empty" role="status">No matching records.</p>}
    <div id={`${kind}-inventory-details`} className="inventory-selection" role="region" aria-label={`Selected ${kind==='antibody'?'vial':kind==='slides'?'slide':'specimen'} details`}>
      {selected?<article className={`inventory-record${selected.mismatch?' inventory-record-mismatch':''}`}>
        <div className="inventory-detail-heading"><h4>{selected.id}</h4><button type="button" onClick={()=>setSelectedId(null)} aria-label="Close inventory details">Close</button></div>
        <p className="inventory-record-name">{selected.name}</p>
        <p className="inventory-record-status">{selected.status}{selected.mismatch?' · Record mismatch':''}</p>
        {selected.context&&<p className="inventory-record-context">{selected.context}</p>}
        <dl>{selected.fields.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <h4>Recent custody</h4>
        {history.length?<ol className="inventory-history">{history.map(event=><li key={event.id}>
          <span>{event.action}</span><small>{Math.floor(event.time/60)}m {Math.floor(event.time%60)}s · {event.actor} · {event.recorded?'Recorded':'Physical'}</small>
        </li>)}</ol>:<p className="inventory-empty">No custody events yet.</p>}
      </article>:<p className="inventory-empty">Select a location to view its {kind==='antibody'?'vial':kind==='slides'?'slide':'specimen'} details.</p>}
    </div>
  </section>;
}
