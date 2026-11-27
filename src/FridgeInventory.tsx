import {useState} from 'react';
import {
  alertLabels, ALL_BOXES, BOX_COLS, BOX_ROWS, formatDuration, formatLabels,
  formatLeadTime, formatSlotBreadcrumb, FRIDGE_TOPOLOGY, parseSlot, slotStorageTemp,
  storageTempLabel, storageTempShort,
} from './fridge/model';
import type {Snapshot} from './simulation/engine';
import {HISTOLOGY, SPECIMEN_FRIDGE, SPECIMEN_SLOTS, SLIDE_RACK} from './simulation/specimens';

export default function FridgeInventory({snapshot, kind}: {snapshot: Snapshot; kind: 'antibody' | 'specimen' | 'slides'}) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeShelf, setActiveShelf] = useState(FRIDGE_TOPOLOGY[0].id);
  const [activeBoxKey, setActiveBoxKey] = useState(ALL_BOXES[0].key);

  const title = kind === 'antibody' ? 'Vial locations' : kind === 'slides' ? 'Chemistry slide rack' : 'Specimen locations';
  const location = (value: string) => snapshot.scientists.find(person => person.id === value)?.name ??
    ({fridge: 'Antibody fridge', discarded: 'Discarded', [SPECIMEN_FRIDGE]: 'Specimen fridge', [SLIDE_RACK]: 'Chemistry rack'}[value] ?? value);

  const records = kind === 'antibody' ? snapshot.vials.map(vial => {
    const phys = vial.physicalStability;
    const rec = vial.recordedStability;
    const stabilitySeverity = rec.quarantined || phys.quarantined ? 'alarm' : (rec.severity === 'warning' || phys.severity === 'warning') ? 'warning' : 'ok';
    const statusText = rec.quarantined ? 'Quarantined' : vial.location === 'discarded' ? 'Discarded' : vial.location === 'fridge' ? 'In fridge' : 'Checked out';
    const ftActual = vial.maxFreezeThaw === 0 ? (vial.freezeThawCycles > 0 ? `Frozen (${vial.freezeThawCycles}×)` : 'No freeze (0)') : `${vial.freezeThawCycles} / ${vial.maxFreezeThaw}`;
    const ftRecorded = vial.maxFreezeThaw === 0 ? (vial.recordedFreezeThawCycles > 0 ? `Frozen (${vial.recordedFreezeThawCycles}×)` : 'No freeze (0)') : `${vial.recordedFreezeThawCycles} / ${vial.maxFreezeThaw}`;
    const parsedActual = parseSlot(vial.actualSlot);
    return {
      id: vial.id,
      target: vial.target,
      slot: vial.actualSlot,
      boxKey: parsedActual?.boxKey ?? '',
      shelfId: parsedActual?.shelfId ?? '',
      stored: vial.location === 'fridge',
      discarded: vial.location === 'discarded',
      name: vial.name,
      zone: storageTempShort(slotStorageTemp(vial.actualSlot)),
      context: `${vial.target}${vial.vendor ? ` · ${vial.vendor}` : ''} · Lot ${vial.lot} · ${storageTempLabel(vial.storageTemp)}`,
      status: statusText,
      stabilitySeverity,
      search: [
        vial.target, vial.vendor, vial.lot, vial.actualSlot, vial.recordedSlot,
        parsedActual ? `${parsedActual.shelfId} ${parsedActual.rackId} ${parsedActual.boxId} ${parsedActual.boxLabel} ${parsedActual.grid}` : '',
        storageTempLabel(vial.storageTemp), formatLabels[vial.format],
        rec.quarantined || phys.quarantined ? 'quarantine alarm' : '',
        location(vial.location), location(vial.recordedLocation),
      ].join(' '),
      mismatch: vial.location !== vial.recordedLocation || vial.volume !== vial.recordedVolume || (vial.location === 'fridge' && vial.actualSlot !== vial.recordedSlot) || phys.quarantined !== rec.quarantined,
      fields: [
        ['Vendor', vial.vendor || 'Unspecified'],
        ['Restock lead time', formatLeadTime(vial.leadTimeDays)],
        ['Actual location', location(vial.location)],
        ['Recorded location', location(vial.recordedLocation)],
        ['Actual slot', `${formatSlotBreadcrumb(vial.actualSlot)} (${storageTempShort(slotStorageTemp(vial.actualSlot))})`],
        ['Recorded slot', `${formatSlotBreadcrumb(vial.recordedSlot)} (${storageTempShort(slotStorageTemp(vial.recordedSlot))})`],
        ['Actual volume', `${vial.volume} / ${vial.initialVolume} µL`],
        ['Recorded volume', `${vial.recordedVolume} µL (${vial.assayVolume} µL/assay)`],
        ['Actual RT exposure', `${formatDuration(phys.effectiveRtSeconds)} / ${formatDuration(vial.maxRtSeconds)}`],
        ['Recorded RT exposure', `${formatDuration(rec.effectiveRtSeconds)} / ${formatDuration(vial.maxRtSeconds)}`],
        ['Actual freeze-thaw', ftActual],
        ['Recorded freeze-thaw', ftRecorded],
        ['Active alarms', rec.alerts.length ? rec.alerts.map(code => alertLabels[code]).join('; ') : phys.alerts.length ? `Unrecorded: ${phys.alerts.map(code => alertLabels[code]).join('; ')}` : 'None'],
        ['Holder', vial.holder ? location(vial.holder) : 'None'],
      ],
    };
  }) : snapshot.specimens.filter(item => kind === 'slides' ? item.experiment === HISTOLOGY : item.experiment !== HISTOLOGY).map(item => ({
    id: item.id, target: item.experiment, slot: item.slot, boxKey: '', shelfId: '',
    stored: item.location === (kind === 'slides' ? SLIDE_RACK : SPECIMEN_FRIDGE),
    discarded: item.status === 'archived',
    name: item.experiment, zone: '', context: '',
    status: item.status === 'archived' ? 'Archived' : item.status === 'ready' ? 'Ready' : 'In progress',
    stabilitySeverity: 'ok' as const,
    search: [item.slot, location(item.location), item.holder ? location(item.holder) : ''].join(' '),
    mismatch: false,
    fields: [['Current location', location(item.location)], ['Storage slot', item.slot], ['Remaining runs', String(item.remaining)], ['Holder', item.holder ? location(item.holder) : 'None']],
  }));

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = records.filter(record => terms.every(term => `${record.id} ${record.name} ${record.context} ${record.status} ${record.search}`.toLowerCase().includes(term)));
  const selected = records.find(record => record.id === selectedId);
  const history = selected ? snapshot.events.filter(event => event.vialId === selected.id).slice(-5).reverse() : [];

  function selectShelf(shelfId: string) {
    setActiveShelf(shelfId);
    const firstBox = ALL_BOXES.find(b => b.shelfId === shelfId);
    if (firstBox) setActiveBoxKey(firstBox.key);
  }

  function selectAntibodyRecord(record: (typeof records)[number]) {
    setSelectedId(record.id);
    if (record.shelfId && record.boxKey) {
      setActiveShelf(record.shelfId);
      setActiveBoxKey(record.boxKey);
    }
  }

  const shelfBoxes = ALL_BOXES.filter(box => box.shelfId === activeShelf);
  const currentBox = ALL_BOXES.find(box => box.key === activeBoxKey) ?? ALL_BOXES[0];
  const activeSlotRecord = new Map<string, (typeof records)[number]>();
  if (kind === 'antibody') {
    for (const record of records) {
      if (!record.discarded && !activeSlotRecord.has(record.slot)) {
        activeSlotRecord.set(record.slot, record);
      }
    }
  }

  const slots = kind === 'specimen' ? SPECIMEN_SLOTS : records.map(record => record.slot);

  return <section className="fridge-inventory" aria-label={title}>
    <div className="section-title"><h3>{title}</h3><span className="muted">{kind === 'slides' ? SLIDE_RACK : kind === 'antibody' ? `4 shelves · 10 boxes · ${matches.length}/${records.length}` : `${matches.length} / ${records.length}`}</span></div>
    <label className="fridge-inventory-search">Search {kind === 'antibody' ? 'vials' : kind === 'slides' ? 'slides' : 'specimens'}
      <input type="search" value={query} onChange={event => {setQuery(event.target.value); setSelectedId(null);}} placeholder={kind === 'antibody' ? 'ID, antibody, vendor, box, zone or slot' : 'ID, workflow, slot or holder'}/>
    </label>

    {kind === 'antibody' ? (
      terms.length > 0 ? (
        <div className="sim-search-results" role="list" aria-label="Matching vials">
          {matches.slice(0, 20).map(record => <button key={record.id} type="button"
            className={`sim-search-row${record.mismatch ? ' location-mismatch' : ''}${record.stabilitySeverity === 'alarm' ? ' stability-alarm' : record.stabilitySeverity === 'warning' ? ' stability-warning' : ''}`}
            aria-pressed={selectedId === record.id}
            onClick={() => selectAntibodyRecord(record)}>
            <span><strong>{record.id}</strong> · {record.name}</span>
            <small>{record.slot} ({record.zone}) · {record.status}</small>
          </button>)}
          {matches.length > 20 && <p className="inventory-empty">Showing first 20 of {matches.length} matches. Narrow your search.</p>}
        </div>
      ) : (
        <div className="sim-fridge-browser">
          <div className="sim-shelf-bar" role="group" aria-label="Fridge shelves">
            {FRIDGE_TOPOLOGY.map(shelf => {
              const shelfRecs = records.filter(r => !r.discarded && r.shelfId === shelf.id);
              const hasAlarm = shelfRecs.some(r => r.stabilitySeverity === 'alarm');
              const hasWarn = !hasAlarm && shelfRecs.some(r => r.stabilitySeverity === 'warning' || r.mismatch);
              return <button key={shelf.id} type="button"
                className={`sim-shelf-btn${shelf.storageTemp === '-20C' ? ' freezer' : ''}${hasAlarm ? ' has-alarm' : hasWarn ? ' has-warn' : ''}`}
                aria-pressed={activeShelf === shelf.id}
                onClick={() => selectShelf(shelf.id)}>
                <strong>{shelf.id}</strong>
                <small>{storageTempShort(shelf.storageTemp)}</small>
              </button>;
            })}
          </div>
          <label className="sim-box-select">Rack &amp; box
            <select value={activeBoxKey} onChange={event => setActiveBoxKey(event.target.value)}>
              {shelfBoxes.map(box => {
                const count = records.filter(r => r.stored && r.boxKey === box.key).length;
                const alarms = records.filter(r => !r.discarded && r.boxKey === box.key && r.stabilitySeverity === 'alarm').length;
                return <option key={box.key} value={box.key}>
                  {box.rackId} › {box.boxId} · {box.boxLabel} ({count}/25{alarms ? `, ${alarms} Q` : ''})
                </option>;
              })}
            </select>
          </label>
          <div className="sim-box-grid" role="group" aria-label={`5 by 5 grid for ${currentBox.boxLabel}`}>
            {BOX_ROWS.map(row => BOX_COLS.map(col => {
              const cellSlot = `${currentBox.key}-${row}${col}`;
              const record = activeSlotRecord.get(cellSlot);
              const stabilityClass = record?.stabilitySeverity === 'alarm' ? ' stability-alarm' : record?.stabilitySeverity === 'warning' ? ' stability-warning' : '';
              return <button key={cellSlot} type="button" disabled={!record}
                className={`sim-well${record ? (record.stored ? ' occupied' : ' vacant') : ' empty'}${record?.mismatch ? ' location-mismatch' : ''}${stabilityClass}`}
                title={record ? `${row}${col}: ${record.id} ${record.name} (${record.status})` : `${row}${col}: Empty`}
                aria-label={record ? `${row}${col}: ${record.id}, ${record.name}, ${record.status}` : `${row}${col}: Empty`}
                aria-pressed={record ? selectedId === record.id : undefined}
                aria-controls={record ? `${kind}-inventory-details` : undefined}
                onClick={() => record && setSelectedId(record.id)}>
                <span>{row}{col}</span>
                <strong>{record ? record.target : '·'}</strong>
              </button>;
            }))}
          </div>
        </div>
      )
    ) : (
      <div className="storage-map inventory-location-map">
        {slots.map((slot, index) => {
          const record = records.find(item => item.slot === slot);
          if (record ? !matches.includes(record) : terms.length > 0) return null;
          return <button key={record?.id ?? `${slot}-${index}`} type="button" disabled={!record}
            className={`${record?.stored ? 'occupied' : 'vacant'}`}
            aria-label={record ? `${slot}: ${record.id}, ${record.name}, ${record.status}` : `${slot}: Empty`}
            aria-pressed={record ? selectedId === record.id : undefined}
            aria-controls={record ? `${kind}-inventory-details` : undefined}
            onClick={() => setSelectedId(record!.id)}>
            <span className="mini-vial" aria-hidden="true"/>
            <strong>{slot}</strong>
            <small>{record?.id ?? 'Empty'}</small>
            <small>{record?.status ?? 'Available slot'}</small>
          </button>;
        })}
      </div>
    )}

    {matches.length === 0 && <p className="inventory-empty" role="status">No matching records.</p>}
    <div id={`${kind}-inventory-details`} className="inventory-selection" role="region" aria-label={`Selected ${kind === 'antibody' ? 'vial' : kind === 'slides' ? 'slide' : 'specimen'} details`}>
      {selected ? <article className={`inventory-record${selected.mismatch ? ' inventory-record-mismatch' : ''}${selected.stabilitySeverity === 'alarm' ? ' inventory-record-alarm' : ''}`}>
        <div className="inventory-detail-heading"><h4>{selected.id}</h4><button type="button" onClick={() => setSelectedId(null)} aria-label="Close inventory details">Close</button></div>
        <p className="inventory-record-name">{selected.name}</p>
        <p className="inventory-record-status">{selected.status}{selected.mismatch ? ' · Record mismatch' : ''}</p>
        {selected.context && <p className="inventory-record-context">{selected.context}</p>}
        <dl>{selected.fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <h4>Recent custody</h4>
        {history.length ? <ol className="inventory-history">{history.map(event => <li key={event.id}>
          <span>{event.action}</span><small>{Math.floor(event.time / 60)}m {Math.floor(event.time % 60)}s · {event.actor} · {event.recorded ? 'Recorded' : 'Physical'}</small>
        </li>)}</ol> : <p className="inventory-empty">No custody events yet.</p>}
      </article> : <p className="inventory-empty">Select a {kind === 'antibody' ? 'well' : 'location'} to view its {kind === 'antibody' ? 'vial' : kind === 'slides' ? 'slide' : 'specimen'} details.</p>}
    </div>
  </section>;
}
