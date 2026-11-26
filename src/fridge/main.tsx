import {useEffect, useRef, useState, type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {AlertTriangle, ArrowLeft, FlaskConical, LocateFixed, PackageOpen, QrCode, Refrigerator, Search, ShieldAlert, Snowflake, Thermometer, Upload} from 'lucide-react';
import Scanner from './Scanner';
import ActionForm from './ActionForm';
import Label from './Label';
import {
  actionLabels, alertLabels, evaluateVialStability, formatDuration, formatLabels,
  FRIDGE_ID, fridgeMode, matchesVial, SIMULATION_INVENTORY_QUERY, slotStorageTemp,
  statusLabels, storageTempLabel, storageTempShort, vialIdFromCode, vialUrl,
  type ActionDetails, type InventoryEvent, type SimulationInventoryPrompt,
  type SimulationInventoryState, type StabilityEvaluation, type VialAction,
  type VialRecord, type VialStatus,
} from './model';
import './fridge.css';

type Details = {vial: VialRecord; events: InventoryEvent[]};
const simulation = fridgeMode(new URL(location.href)) === 'simulation';
const simulationPath = './fridge.html?' + SIMULATION_INVENTORY_QUERY;
const pilotPath = './fridge.html?mode=pilot';
const fridgePath = simulation ? simulationPath : pilotPath;
const inventoryPath = simulation ? 'simulation/' : '';
type InventoryList = {vials: VialRecord[]} & Partial<SimulationInventoryState>;
type Filter = 'all' | VialStatus | 'quarantine';

class ApiError extends Error {
  constructor(message: string, readonly status: number) {super(message);}
}

async function api<T>(path: string, payload?: object): Promise<T> {
  const response = await fetch(`./api/fridge/${path}`, payload ? {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
  } : undefined);
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Inventory API unavailable. Open the app from the local LabTwin server.');
  }
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error, response.status);
  return data;
}

const actionsFor = (vial: VialRecord, stability: StabilityEvaluation): VialAction[] => {
  if (vial.status === 'stored') {
    if (stability.quarantined) return ['discard'];
    return vial.volume > 0 ? ['checkout'] : ['discard'];
  }
  if (vial.status === 'discarded') return [];
  return vial.volume > 0 ? ['usage', 'return', 'discard'] : ['discard'];
};
const readSelected = () => new URLSearchParams(location.search).get('vial')?.toUpperCase() ?? '';
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Inventory action failed.';
const rackLabel = (slot: string) => `Rack ${slot[0]} · ${slot} (${storageTempShort(slotStorageTemp(slot))})`;
const quantity = (n: number) => `${n.toLocaleString(undefined, {maximumFractionDigits: 4})} µL`;

function stabilityStatusText(vial: VialRecord, stability: StabilityEvaluation) {
  if (stability.quarantined) return 'Quarantined';
  if (vial.status !== 'discarded' && stability.severity === 'warning') return `${statusLabels[vial.status]} · Warning`;
  return statusLabels[vial.status];
}

function Fridge() {
  const [items, setItems] = useState<VialRecord[] | null>(null);
  const [selected, setSelected] = useState(readSelected);
  const [run, setRun] = useState<SimulationInventoryState | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState('name');
  const [actor, setActor] = useState(() => localStorage.getItem('fridge-operator') ?? '');
  const [formVersion, setFormVersion] = useState(0);
  const [action, setAction] = useState<VialAction | null>(null);
  const [scan, setScan] = useState(false);
  const [showLabel, setShowLabel] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [listError, setListError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [scanError, setScanError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const detailTitle = useRef<HTMLHeadingElement>(null);

  function refreshList() {
    return api<InventoryList>(inventoryPath + 'vials').then(data => {
      setListError('');
      setItems(data.vials);
      if (simulation && data.prompts && data.submitted) {
        setRun({runId: data.runId ?? null, prompts: data.prompts, submitted: data.submitted});
      }
    }).catch(error => setListError(errorText(error)));
  }
  useEffect(() => {
    void refreshList();
    const onHistory = () => setSelected(readSelected());
    window.addEventListener('popstate', onHistory);
    const timer = simulation ? window.setInterval(refreshList, 1000) : undefined;
    return () => {window.removeEventListener('popstate', onHistory); window.clearInterval(timer);};
  }, []);
  useEffect(() => {
    if (simulation) return;
    const hasLiveCheckout = items?.some(item => item.status === 'checked-out' && item.checkedOutAt) ||
      Boolean(details?.vial.status === 'checked-out' && details.vial.checkedOutAt);
    if (!hasLiveCheckout) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [items, details?.vial.status, details?.vial.checkedOutAt]);
  useEffect(() => {
    setDetails(null);
    setAction(null);
    setShowLabel(false);
    setDetailError('');
    if (!selected) return;
    let current = true;
    if (vialIdFromCode(selected) !== selected) {
      setDetailError('This link does not contain a valid vial ID.');
      return;
    }
    let polling = false;
    async function refreshDetail() {
      if (polling) return;
      polling = true;
      try {
        const data = await api<Details>(inventoryPath + `vials/${selected}`);
        if (current) setDetails(data);
      } catch (error) {
        if (current) setDetailError(errorText(error));
      } finally {polling = false;}
    }
    void refreshDetail();
    const timer = simulation ? window.setInterval(refreshDetail, 1000) : undefined;
    return () => {current = false; window.clearInterval(timer);};
  }, [selected]);
  useEffect(() => {
    if (details?.vial.id === selected) detailTitle.current?.focus({preventScroll: true});
  }, [details?.vial.id, selected]);

  function open(id: string) {
    history.pushState(null, '', id ? vialUrl(id) : new URL(fridgePath, location.href));
    setSelected(id);
    setScan(false);
    setFeedback('');
  }
  function onCode(code: string) {
    const id = vialIdFromCode(code);
    if (!id) {
      setScanError('This QR code does not identify an antibody vial.');
      return;
    }
    setScanError('');
    open(id);
  }
  function saveActor(value: string) {
    setActor(value);
    localStorage.setItem('fridge-operator', value);
  }

  async function confirmTask(task: SimulationInventoryPrompt, input: ActionDetails = {}) {
    if (!run?.runId) return;
    setBusy(true);
    setDetailError('');
    try {
      await api<SimulationInventoryState>('simulation/confirm', {id: task.id, runId: run.runId, ...input});
      await refreshList();
    } catch (error) {
      setDetailError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function record(nextAction: VialAction, input: ActionDetails) {
    if (!details) return;
    if (!actor.trim()) {setDetailError('Enter your name to record this action.'); return;}
    const {vial} = details;
    setBusy(true);
    setDetailError('');
    setFeedback('');
    try {
      const result = await api<Details>(`vials/${vial.id}/actions`, {...input, action: nextAction, actor, revision: vial.revision});
      setDetails(result);
      setNowMs(Date.now());
      setFormVersion(version => version + 1);
      setAction(null);
      setFeedback(`${actionLabels[nextAction]} recorded for ${vial.id}.`);
      await refreshList();
    } catch (error) {
      setDetailError(errorText(error));
      if (error instanceof ApiError && error.status === 409) {
        await Promise.all([
          api<Details>(`vials/${vial.id}`).then(data => {
            setDetails(data);
            const evalAfter = evaluateVialStability(data.vial, {nowMs: Date.now()});
            if (!actionsFor(data.vial, evalAfter).includes(nextAction)) setAction(null);
          }).catch(() => {}),
          refreshList(),
        ]);
      }
    } finally {
      setBusy(false);
    }
  }

  async function importInventory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !actor.trim()) {setListError('Enter your name and choose an Excel CSV export.'); return;}
    setBusy(true);
    setListError('');
    setFeedback('');
    try {
      if (file.size > 900000) throw new Error('Choose a CSV smaller than 900 KB.');
      const result = await api<{count: number}>('import', {actor, csv: await file.text()});
      setFile(null);
      setShowImport(false);
      setFeedback(`Imported ${result.count} ${result.count === 1 ? 'vial' : 'vials'}.`);
      await refreshList();
    } catch (error) {
      setListError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const evaluatedItems = items?.map(item => ({item, stability: evaluateVialStability(item, {nowMs})}));
  const quarantinedCount = evaluatedItems?.filter(({stability}) => stability.quarantined).length ?? 0;
  const warningCount = evaluatedItems?.filter(({item, stability}) => item.status !== 'discarded' && stability.severity === 'warning').length ?? 0;

  const visible = evaluatedItems?.filter(({item, stability}) => {
    const filterMatch =
      filter === 'all' ? true :
      filter === 'quarantine' ? stability.quarantined :
      filter === 'stored' ? item.status === 'stored' && !stability.quarantined :
      item.status === filter;
    const context = [
      item.holder, statusLabels[item.status], stability.quarantined ? 'quarantine alarm' : '',
      stability.alerts.map(code => alertLabels[code]).join(' '),
    ].join(' ');
    return filterMatch && matchesVial(item, query, context);
  }).sort((a, b) =>
    sort === 'volume' ? a.item.volume - b.item.volume || a.item.id.localeCompare(b.item.id) :
    sort === 'slot' ? a.item.slot.localeCompare(b.item.slot, undefined, {numeric: true}) :
    sort === 'stability' ? (b.stability.rtFraction - a.stability.rtFraction) || (b.item.freezeThawCycles - a.item.freezeThawCycles) :
    a.item.name.localeCompare(b.item.name, undefined, {numeric: true}) || a.item.id.localeCompare(b.item.id),
  );

  const vial = details?.vial.id === selected ? details.vial : null;
  const vialStability = vial ? evaluateVialStability(vial, {nowMs}) : null;
  const tasks = run?.prompts ?? [];
  const pendingTask = tasks.find(task => task.vialId === selected);
  const availableActions = !simulation && vial && vialStability ? actionsFor(vial, vialStability) : [];
  const displayAction = action ?? availableActions[0] ?? null;
  const actorField = <label className="fr-operator">Operator name<input autoComplete="name" value={actor} maxLength={80} onChange={event => saveActor(event.target.value)} placeholder="Your name" disabled={busy}/></label>;

  return <>
    <header className="fr-header">
      <div className="fr-header-inner">
        <a href={fridgePath} className="fr-brand"><span><Refrigerator size={22}/></span>LabTwin <span className="fr-brand-divider">/</span> Inventory</a>
        <a href={simulation ? pilotPath : simulationPath} className="fr-labtwin"><FlaskConical size={16}/>{simulation ? 'Pilot inventory' : 'LabTwin inventory'}</a>
      </div>
    </header>
    <main className={`fr-main ${selected ? 'fr-has-detail' : ''}`}>
      <div className="fr-title">
        <div>
          <p className="fr-location"><LocateFixed size={15}/>{FRIDGE_ID} · Dual zone (4 °C Racks A–B · −20 °C Rack C) · {simulation ? 'LabTwin simulation' : 'Pilot inventory'}</p>
          <h1>Antibody fridge</h1>
          <p className="fr-subtitle">Find a vial, track cumulative RT exposure and freeze-thaw cycles, and quarantine breached stock.</p>
        </div>
        <div className="fr-heading-actions">
          <button className="fr-scan-desktop" onClick={() => {setScan(!scan); setScanError('');}} aria-expanded={scan}><QrCode size={19}/>Scan vial</button>
          {!simulation && <details className="fr-manage"><summary>Manage</summary><button disabled={busy} onClick={() => {setShowImport(!showImport); setListError('');}} aria-expanded={showImport}><Upload size={17}/>Import CSV</button></details>}
        </div>
      </div>
      <section className="fr-inventory" aria-label="Antibody inventory">
        {scan && <section className="fr-card fr-scan-card" aria-label="Scan vial">
          <Scanner onCode={onCode}/>
          <form onSubmit={event => {event.preventDefault(); onCode(String(new FormData(event.currentTarget).get('code')));}}>
            <label>Vial ID<input name="code" placeholder="e.g. AB-001" autoCapitalize="characters" required/></label>
            <button type="submit">Open vial</button>
          </form>
          {scanError && <p className="fr-error" role="alert">{scanError}</p>}
        </section>}
        {simulation && <section className="fr-card fr-sim-tasks" aria-label="LabTwin tasks">
          <strong>Pending QR tasks</strong>
          {tasks.map(task => <button key={task.id} onClick={() => open(task.vialId)}>
            {actionLabels[task.action]} · {task.vialId} · {task.actor}
          </button>)}
          {tasks.length === 0 && <span>{run?.runId ? 'No pending tasks' : 'Start a run in LabTwin to see its tasks here.'}</span>}
        </section>}
        {quarantinedCount > 0 && <div className="fr-alarm-banner" role="alert">
          <span><ShieldAlert size={18}/><strong>{quarantinedCount} {quarantinedCount === 1 ? 'vial' : 'vials'} quarantined</strong> — stability limits exceeded. Checkout is blocked.</span>
          {filter !== 'quarantine' && <button type="button" onClick={() => setFilter('quarantine')}>View Quarantine</button>}
        </div>}
        {quarantinedCount === 0 && warningCount > 0 && <div className="fr-warn-banner" role="status">
          <AlertTriangle size={17}/><span><strong>{warningCount} {warningCount === 1 ? 'vial' : 'vials'}</strong> approaching thermal or freeze-thaw limits.</span>
        </div>}
        <label className="fr-search"><Search size={20}/><input aria-label="Search antibody inventory" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Antibody, target, vendor, lot, zone, vial or slot"/></label>
        <div className="fr-toolbar">
          <div className="fr-filters" role="group" aria-label="Filter inventory">
            {([
              ['all', 'All vials'],
              ['stored', statusLabels.stored],
              ['checked-out', statusLabels['checked-out']],
              ['quarantine', `Quarantine${quarantinedCount ? ` (${quarantinedCount})` : ''}`],
              ['discarded', statusLabels.discarded],
            ] as const).map(([value, label]) =>
              <button key={value} className={value === 'quarantine' && quarantinedCount > 0 ? 'fr-quarantine-tab' : undefined} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>,
            )}
          </div>
          <label className="fr-sort">Sort<select value={sort} onChange={event => setSort(event.target.value)}><option value="name">Antibody A–Z</option><option value="volume">Volume: low first</option><option value="slot">Location</option><option value="stability">RT exposure: high first</option></select></label>
        </div>
        {showImport && <form className="fr-card fr-import" onSubmit={importInventory}>
          <strong>Import Excel inventory</strong>
          <p>Use one row per vial and save as CSV. Existing vial IDs and occupied slots are rejected. Supports standard 6-column or extended stability headers.</p>
          <a href="./fridge-inventory-template.csv" download>Download CSV template</a>
          {actorField}
          <label>Inventory CSV<input type="file" accept=".csv,text/csv" required onChange={event => setFile(event.currentTarget.files?.[0] ?? null)}/></label>
          <button className="fr-primary" disabled={busy}>Import vials</button>
        </form>}
        {!selected && feedback && <p className="fr-feedback" role="status">{feedback}</p>}
        {listError && <p className="fr-error" role="alert">{listError} {!items && <button onClick={refreshList}>Retry</button>}</p>}
        {!items && !listError && <p role="status">Loading inventory…</p>}
        {visible && <p className="fr-count" role="status">{visible.length} of {items?.length} vials</p>}
        {visible?.length === 0 && <div className="fr-empty"><PackageOpen size={26}/><strong>{filter === 'quarantine' ? 'No quarantined vials' : 'No matching vials'}</strong><span>{filter === 'quarantine' ? 'All active vials are currently within allowable RT exposure and freeze-thaw limits.' : items?.length ? 'Try a different search or filter.' : 'Import a CSV to add inventory.'}</span></div>}
        <table className="fr-table">
          <thead><tr><th scope="col">Antibody / vial</th><th scope="col">Location / stability</th><th scope="col" className="fr-quantity">Remaining</th></tr></thead>
          <tbody>{visible?.map(({item, stability}) => <tr key={item.id} className={`${item.id === selected ? 'fr-selected-row' : ''} ${stability.quarantined ? 'fr-quarantined-row' : stability.severity === 'warning' && item.status !== 'discarded' ? 'fr-warning-row' : ''}`}>
            <td><button onClick={() => open(item.id)} disabled={busy} aria-current={item.id === selected ? 'true' : undefined}>
              <strong>{item.name}</strong>
              <small>{item.id}{item.vendor ? ` · ${item.vendor}` : ''} · Lot {item.lot} · <span className={`fr-zone-pill ${item.storageTemp === '-20C' ? 'freezer' : 'fridge'}`}>{storageTempShort(item.storageTemp)}</span></small>
            </button></td>
            <td>
              <strong>{item.status === 'stored' ? rackLabel(item.slot) : item.holder ?? '—'}</strong>
              <small className={stability.quarantined ? 'fr-text-alarm' : stability.severity === 'warning' && item.status !== 'discarded' ? 'fr-text-warn' : ''}>
                {stabilityStatusText(item, stability)} · RT {formatDuration(stability.effectiveRtSeconds)}/{formatDuration(item.maxRtSeconds)} · {item.maxFreezeThaw === 0 ? (item.freezeThawCycles > 0 ? 'Frozen!' : 'No freeze') : `F/T ${item.freezeThawCycles}/${item.maxFreezeThaw}`}
              </small>
            </td>
            <td className="fr-quantity"><strong>{quantity(item.volume)}</strong><small>{item.assayVolume} µL/assay</small></td>
          </tr>)}</tbody>
        </table>
        <ul className="fr-results">
          {visible?.map(({item, stability}) => <li key={item.id}>
            <button className={`fr-result ${stability.quarantined ? 'fr-quarantined-row' : ''}`} onClick={() => open(item.id)} disabled={busy} aria-current={item.id === selected ? 'true' : undefined}>
              <span className={`fr-vial-icon ${stability.quarantined ? 'quarantined' : item.status}`} aria-hidden="true">{stability.quarantined ? <ShieldAlert size={20}/> : <FlaskConical size={20}/>}</span>
              <span className="fr-result-name"><strong>{item.name}</strong><small>{item.id}{item.vendor ? ` · ${item.vendor}` : ''} · {storageTempShort(item.storageTemp)} · RT {formatDuration(stability.effectiveRtSeconds)}/{formatDuration(item.maxRtSeconds)}</small></span>
              <span className="fr-result-location"><strong>{item.status === 'stored' ? rackLabel(item.slot) : item.holder ? `With ${item.holder}` : statusLabels[item.status]}</strong><small>{quantity(item.volume)} · {stabilityStatusText(item, stability)}</small></span>
            </button>
          </li>)}
        </ul>
        <div className="fr-inventory-footer"><span>4 °C: Racks A, B, D · −20 °C: Racks C, E</span><span>µL · microliters</span></div>
        <div className="fr-mobile-scan"><button className="fr-primary" onClick={() => {setScan(!scan); setScanError(''); window.scrollTo({top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});}} aria-expanded={scan}><QrCode size={20}/>Scan vial</button></div>
      </section>
      {!selected && <aside className="fr-detail-placeholder"><FlaskConical size={28}/><h2>Select a vial</h2><p>View its storage zone, cumulative room-temperature exposure, freeze-thaw count, and custody history.</p></aside>}
      {selected && <section className="fr-detail" aria-label="Vial details">
        <button className="fr-back" onClick={() => open('')} disabled={busy}><ArrowLeft size={17}/>Inventory</button>
        {!vial && !detailError && <p role="status">Loading {selected}…</p>}
        {vial && vialStability && <div className="fr-card fr-vial-card">
          <div className="fr-record-heading">
            <span>VIAL RECORD</span>
            <span className={`fr-status ${vialStability.quarantined ? 'quarantined' : vialStability.severity === 'warning' && vial.status !== 'discarded' ? 'warning' : vial.status}`}>
              {vialStability.quarantined ? 'Quarantined' : statusLabels[vial.status]}
            </span>
          </div>
          <div className="fr-vial-heading">
            <div><span className="fr-count">{vial.id}{vial.vendor ? ` · ${vial.vendor}` : ''} · Lot {vial.lot} · {storageTempLabel(vial.storageTemp)}</span><h2 ref={detailTitle} tabIndex={-1}>{vial.name}</h2></div>
          </div>
          <div className="fr-facts">
            <div><span>Remaining</span><strong>{quantity(vial.volume)}</strong><small className="fr-fact-sub">of {quantity(vial.initialVolume)} · {vial.assayVolume} µL/assay</small></div>
            <div><span>{vial.status === 'stored' ? 'Location' : 'Custody'}</span><strong>{vial.status === 'stored' ? `${FRIDGE_ID} · ${rackLabel(vial.slot)}` : vial.holder ?? 'Discarded'}</strong></div>
          </div>

          <section className={`fr-stability-card ${vialStability.quarantined ? 'alarm' : vialStability.severity === 'warning' && vial.status !== 'discarded' ? 'warning' : ''}`} aria-label="Thermal stability">
            <div className="fr-stability-row">
              <span><Thermometer size={14}/> Cumulative RT exposure</span>
              <strong>{formatDuration(vialStability.effectiveRtSeconds)} / {formatDuration(vial.maxRtSeconds)}</strong>
            </div>
            <div className="fr-meter" aria-hidden="true"><span style={{width: `${Math.min(100, Math.round(vialStability.rtFraction * 100))}%`}}/></div>
            <div className="fr-stability-row">
              <span><Snowflake size={14}/> Freeze-thaw cycles</span>
              <strong>
                {vial.maxFreezeThaw === 0
                  ? (vial.freezeThawCycles > 0 ? `Frozen (${vial.freezeThawCycles}×) — Do not freeze` : 'Do not freeze (0 allowed)')
                  : `${vial.freezeThawCycles} / ${vial.maxFreezeThaw} cycles`}
              </strong>
            </div>
            {vial.maxFreezeThaw > 0 && <div className="fr-meter" aria-hidden="true"><span style={{width: `${Math.min(100, Math.round((vial.freezeThawCycles / vial.maxFreezeThaw) * 100))}%`}}/></div>}
            {vialStability.alerts.length > 0 && <ul className="fr-alert-list">
              {vialStability.alerts.map(code => <li key={code}>{alertLabels[code]}</li>)}
            </ul>}
          </section>

          <dl className="fr-metadata">
            <div><dt>Target</dt><dd>{vial.target}</dd></div>
            <div><dt>Vendor</dt><dd>{vial.vendor || 'Unspecified'}</dd></div>
            <div><dt>Format</dt><dd>{formatLabels[vial.format]}</dd></div>
            <div><dt>Required zone</dt><dd>{storageTempLabel(vial.storageTemp)}</dd></div>
            <div><dt>Lot</dt><dd>{vial.lot}</dd></div>
          </dl>

          {vialStability.quarantined && vial.status === 'stored' && !simulation && <p className="fr-error" role="alert">
            Checkout is blocked because this vial is quarantined. Discard it below to remove it from inventory.
          </p>}

          {pendingTask && <section className="fr-vial-actions" aria-label="LabTwin task">
            <strong>{actionLabels[pendingTask.action]} · {pendingTask.actor}</strong>
            {pendingTask.action === 'usage' && <span>{pendingTask.experiment} · {pendingTask.amount ?? vial.assayVolume} µL</span>}
            {pendingTask.action === 'return' && <span>Vial placed in slot {pendingTask.slot}.</span>}
            {run?.submitted.includes(pendingTask.id) ? <p className="fr-feedback" role="status">Waiting for LabTwin to record the action…</p> :
              pendingTask.rejection ? <><p className="fr-error">{pendingTask.rejection}</p><button disabled={busy} onClick={() => confirmTask(pendingTask)}>Log rejected action</button></> :
              <ActionForm key={run?.runId + ':' + pendingTask.id} action={pendingTask.action} slot={vial.slot} volume={vial.volume} suggestedAmount={pendingTask.amount ?? vial.assayVolume} storageTemp={vial.storageTemp} maxFreezeThaw={vial.maxFreezeThaw} quarantined={vialStability.quarantined} busy={busy} onSubmit={input => confirmTask(pendingTask, input)}/>}
          </section>}

          {availableActions.length > 0 && <div className="fr-vial-actions">
            <h3>{vialStability.quarantined && vial.status === 'stored' ? 'Quarantine disposal' : 'Record an action'}</h3>
            {actorField}
            {availableActions.length > 1 && <div className="fr-filters" role="group" aria-label="Vial action">
              {availableActions.map(value => <button key={value} aria-pressed={displayAction === value} onClick={() => {setAction(value); setDetailError('');}} disabled={busy}>{actionLabels[value]}</button>)}
            </div>}
            {displayAction && availableActions.includes(displayAction) && <ActionForm key={`${vial.id}-${displayAction}-${formVersion}`} action={displayAction} slot={vial.slot} volume={vial.volume} suggestedAmount={vial.assayVolume} storageTemp={vial.storageTemp} maxFreezeThaw={vial.maxFreezeThaw} quarantined={vialStability.quarantined} onSubmit={input => record(displayAction, input)} busy={busy}/>}
          </div>}

          {feedback && <p className="fr-feedback" role="status">{feedback}</p>}
          <details className="fr-disclosure" key={`${vial.id}-history`}><summary>Custody history <span>{details?.events.length}</span></summary>
            <ol className="fr-history">
              {details?.events.map(event => <li key={event.id}>
                <strong>{event.action === 'import' ? 'Added to inventory' : actionLabels[event.action]}</strong>
                <span>{event.actor} · {new Date(event.at).toLocaleString()}</span>
                <span>
                  {event.experiment ? `${event.experiment} · ` : ''}
                  {event.amount !== null ? `${quantity(event.amount)} removed · ` : ''}
                  {quantity(event.volume)} remaining
                  {event.action === 'return' || event.action === 'import' ? ` · ${event.slot}` : ''}
                  {event.rtDeltaSeconds ? ` · +${formatDuration(event.rtDeltaSeconds)} RT` : ''}
                  {event.ftDelta ? ` · +${event.ftDelta} F/T` : ''}
                </span>
                {event.alerts?.length > 0 && <span className="fr-text-alarm">{event.alerts.map(code => alertLabels[code]).join(' · ')}</span>}
              </li>)}
            </ol>
          </details>
          <details className="fr-disclosure" key={`${vial.id}-label`} onToggle={event => setShowLabel(event.currentTarget.open)}><summary><QrCode size={16}/>QR label</summary>
            {showLabel && <Label key={vial.id} id={vial.id} name={vial.name}/>}
          </details>
        </div>}
        {detailError && <p className="fr-error" role="alert">{detailError}</p>}
      </section>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<Fridge/>);
