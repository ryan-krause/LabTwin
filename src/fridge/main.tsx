import {useEffect, useRef, useState, type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {
  AlertTriangle, ArrowLeft, Box, FlaskConical, Grid3X3, List, LocateFixed,
  PackageOpen, QrCode, Refrigerator, Search, ShieldAlert, ShoppingCart, Snowflake, Thermometer, Upload,
} from 'lucide-react';
import Scanner from './Scanner';
import ActionForm from './ActionForm';
import Label from './Label';
import {
  actionLabels, alertLabels, ALL_BOXES, BOX_COLS, BOX_ROWS, computeReorderForecasts,
  evaluateVialStability, formatDaysShort, formatDuration, formatLabels, formatLeadTime,
  formatSlotBreadcrumb, formatSlotShort, FRIDGE_ID, FRIDGE_TOPOLOGY, fridgeMode,
  matchesVial, parseSlot, SIMULATION_INVENTORY_QUERY, statusLabels, storageTempLabel,
  storageTempShort, vialIdFromCode, vialUrl,
  type ActionDetails, type InventoryEvent, type SimulationInventoryPrompt,
  type SimulationInventoryState, type SimulationSchedule, type StabilityEvaluation,
  type VialAction, type VialRecord, type VialStatus,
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
type ViewMode = 'browse' | 'list' | 'quarantine' | 'reorder';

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
  const [schedule, setSchedule] = useState<SimulationSchedule | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [view, setView] = useState<ViewMode>('browse');
  const [activeShelf, setActiveShelf] = useState(FRIDGE_TOPOLOGY[0].id);
  const [activeBoxKey, setActiveBoxKey] = useState(ALL_BOXES[0].key);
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
      if (data.schedule !== undefined) setSchedule(data.schedule ?? null);
      if (simulation && data.prompts && data.submitted) {
        setRun({runId: data.runId ?? null, prompts: data.prompts, submitted: data.submitted, schedule: data.schedule ?? null});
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
    if (id && items) {
      const targetVial = items.find(v => v.id === id);
      const parsed = targetVial ? parseSlot(targetVial.slot) : null;
      if (parsed) {
        setActiveShelf(parsed.shelfId);
        setActiveBoxKey(parsed.boxKey);
      }
    }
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
  function selectShelf(shelfId: string) {
    setActiveShelf(shelfId);
    const firstBox = ALL_BOXES.find(b => b.shelfId === shelfId);
    if (firstBox) setActiveBoxKey(firstBox.key);
  }
  function openQuarantineMap() {
    setQuery('');
    setView('quarantine');
    const firstQuarantined = evaluatedItems?.find(({stability}) => stability.quarantined);
    const parsed = firstQuarantined ? parseSlot(firstQuarantined.item.slot) : null;
    if (parsed) {
      setActiveShelf(parsed.shelfId);
      setActiveBoxKey(parsed.boxKey);
    }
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
  const reorderForecasts = items && schedule ? computeReorderForecasts(items, schedule, {nowMs}) : [];
  const criticalReorderCount = reorderForecasts.filter(f => f.urgency === 'critical').length;
  const urgentReorderCount = reorderForecasts.filter(f => f.urgency !== 'ok').length;

  const occupiedSlots = new Map<string, string>();
  const slotMap = new Map<string, {item: VialRecord; stability: StabilityEvaluation}>();
  evaluatedItems?.forEach(entry => {
    if (entry.item.status === 'stored') {
      occupiedSlots.set(entry.item.slot, entry.item.id);
    }
    if (entry.item.status !== 'discarded' && !slotMap.has(entry.item.slot)) {
      slotMap.set(entry.item.slot, entry);
    }
  });

  const effectiveView: ViewMode = query.trim() ? 'list' : view;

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
    sort === 'leadTime' ? (b.item.leadTimeDays - a.item.leadTimeDays) || a.item.name.localeCompare(b.item.name, undefined, {numeric: true}) :
    a.item.name.localeCompare(b.item.name, undefined, {numeric: true}) || a.item.id.localeCompare(b.item.id),
  );

  const currentShelfSpec = FRIDGE_TOPOLOGY.find(s => s.id === activeShelf) ?? FRIDGE_TOPOLOGY[0];
  const currentBoxInfo = ALL_BOXES.find(b => b.key === activeBoxKey) ?? ALL_BOXES[0];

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
          <p className="fr-location"><LocateFixed size={15}/>{FRIDGE_ID} · 4 shelves (S1–S2 4 °C · S3–S4 −20 °C) · 10 boxes (5×5) · {simulation ? 'LabTwin simulation' : 'Pilot inventory'}</p>
          <h1>Antibody fridge</h1>
          <p className="fr-subtitle">Browse shelf → rack → box → 5×5 grid, track cumulative RT exposure and freeze-thaw cycles, and quarantine breached stock.</p>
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
          {effectiveView !== 'quarantine' && <button type="button" onClick={openQuarantineMap}>Locate in fridge</button>}
        </div>}
        {quarantinedCount === 0 && warningCount > 0 && <div className="fr-warn-banner" role="status">
          <AlertTriangle size={17}/><span><strong>{warningCount} {warningCount === 1 ? 'vial' : 'vials'}</strong> approaching thermal or freeze-thaw limits.</span>
        </div>}
        <div className="fr-top-controls">
          <div className="fr-view-toggle" role="group" aria-label="Inventory view">
            <button type="button" aria-pressed={effectiveView === 'browse'} onClick={() => {setQuery(''); setView('browse');}}><Grid3X3 size={16}/>Browse fridge</button>
            <button type="button" aria-pressed={effectiveView === 'list'} onClick={() => {setQuery(''); setFilter('all'); setView('list');}}><List size={16}/>All vials{items ? ` (${items.length})` : ''}</button>
            <button type="button" className={quarantinedCount > 0 ? 'fr-quarantine-tab' : undefined} aria-pressed={effectiveView === 'quarantine'} onClick={openQuarantineMap}><ShieldAlert size={16}/>Quarantine{quarantinedCount ? ` (${quarantinedCount})` : ''}</button>
            <button type="button" className={criticalReorderCount > 0 ? 'fr-quarantine-tab' : urgentReorderCount > 0 ? 'fr-reorder-warn-tab' : undefined} aria-pressed={effectiveView === 'reorder'} onClick={() => {setQuery(''); setView('reorder');}}><ShoppingCart size={16}/>Reorder{urgentReorderCount ? ` (${urgentReorderCount})` : ''}</button>
          </div>
          <label className="fr-search"><Search size={20}/><input aria-label="Search antibody inventory" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search antibody, target, vendor, box, lot or slot"/></label>
        </div>

        {showImport && <form className="fr-card fr-import" onSubmit={importInventory}>
          <strong>Import Excel inventory</strong>
          <p>Use the 15-column CSV template with vendor lead times and hierarchical slots (e.g. S1-R1-B1-A1). Existing vial IDs and occupied slots are rejected.</p>
          <a href="./fridge-inventory-template.csv" download>Download CSV template</a>
          {actorField}
          <label>Inventory CSV<input type="file" accept=".csv,text/csv" required onChange={event => setFile(event.currentTarget.files?.[0] ?? null)}/></label>
          <button className="fr-primary" disabled={busy}>Import vials</button>
        </form>}
        {!selected && feedback && <p className="fr-feedback" role="status">{feedback}</p>}
        {listError && <p className="fr-error" role="alert">{listError} {!items && <button onClick={refreshList}>Retry</button>}</p>}
        {!items && !listError && <p role="status">Loading inventory…</p>}

        {items && (effectiveView === 'browse' || effectiveView === 'quarantine') && (() => {
          const quarantineOverlay = effectiveView === 'quarantine';
          return <div className={`fr-browser${quarantineOverlay ? ' fr-quarantine-overlay' : ''}`} aria-label={quarantineOverlay ? 'Quarantine fridge location overlay' : 'Fridge shelf, rack, box and grid browser'}>
          {quarantineOverlay && <div className="fr-card fr-quarantine-map-bar">
            <div>
              <strong>Quarantine location overlay</strong>
              <p>{quarantinedCount > 0 ? `${quarantinedCount} quarantined ${quarantinedCount === 1 ? 'vial is' : 'vials are'} highlighted in red across the fridge. Select any red shelf, box, or well to inspect or discard.` : 'No quarantined vials currently in the fridge. All active vials are within allowable RT and freeze-thaw limits.'}</p>
            </div>
            <button type="button" onClick={() => {setView('list'); setFilter('quarantine');}}>Table view</button>
          </div>}
          <div className="fr-shelf-tabs" role="group" aria-label="Shelves">
            {FRIDGE_TOPOLOGY.map(shelf => {
              const shelfVials = evaluatedItems?.filter(({item}) => item.status !== 'discarded' && parseSlot(item.slot)?.shelfId === shelf.id) ?? [];
              const shelfQuarantined = shelfVials.filter(({stability}) => stability.quarantined).length;
              const shelfWarn = shelfVials.filter(({stability}) => !stability.quarantined && stability.severity === 'warning').length;
              const qClass = quarantineOverlay ? (shelfQuarantined > 0 ? ' quarantine-hit' : ' quarantine-muted') : '';
              return <button key={shelf.id} type="button" className={`fr-shelf-tab${shelf.storageTemp === '-20C' ? ' freezer' : ''}${qClass}`} aria-pressed={activeShelf === shelf.id} onClick={() => selectShelf(shelf.id)}>
                <span className="fr-shelf-head"><strong>{shelf.id}</strong><em className={`fr-zone-pill ${shelf.storageTemp === '-20C' ? 'freezer' : 'fridge'}`}>{storageTempShort(shelf.storageTemp)}</em></span>
                <small>{shelf.label}</small>
                <span className="fr-shelf-meta">{shelfVials.length} vials{shelfQuarantined > 0 ? <strong className="fr-text-alarm"> · {shelfQuarantined} Q</strong> : shelfWarn > 0 ? <strong className="fr-text-warn"> · {shelfWarn} !</strong> : ''}</span>
              </button>;
            })}
          </div>

          <div className="fr-racks">
            {currentShelfSpec.racks.map(rack => <div key={rack.id} className="fr-rack-group">
              <div className="fr-rack-heading"><strong>{currentShelfSpec.id} › {rack.id}</strong><span>{rack.label}</span></div>
              <div className="fr-box-cards">
                {rack.boxes.map(box => {
                  const key = `${currentShelfSpec.id}-${rack.id}-${box.id}`;
                  const boxVials = evaluatedItems?.filter(({item}) => item.status !== 'discarded' && parseSlot(item.slot)?.boxKey === key) ?? [];
                  const boxStored = boxVials.filter(({item}) => item.status === 'stored').length;
                  const boxQ = boxVials.filter(({stability}) => stability.quarantined).length;
                  const boxW = boxVials.filter(({stability}) => !stability.quarantined && stability.severity === 'warning').length;
                  const qClass = quarantineOverlay ? (boxQ > 0 ? ' quarantine-hit' : ' quarantine-muted') : '';
                  return <button key={key} type="button" className={`fr-box-card${boxQ > 0 ? ' has-alarm' : boxW > 0 ? ' has-warn' : ''}${qClass}`} aria-pressed={activeBoxKey === key} onClick={() => setActiveBoxKey(key)}>
                    <span className="fr-box-card-head"><Box size={15}/><strong>{box.id} · {box.label}</strong></span>
                    <span className="fr-box-card-meta">
                      <span>{boxStored} / 25 wells</span>
                      {box.backup && <em className="fr-tag">Backup</em>}
                      {boxQ > 0 && <em className="fr-tag alarm">{boxQ} quarantined</em>}
                      {boxQ === 0 && boxW > 0 && <em className="fr-tag warn">{boxW} warning</em>}
                    </span>
                  </button>;
                })}
              </div>
            </div>)}
          </div>

          <section className="fr-card fr-grid-card" aria-label={`5 by 5 grid for ${currentBoxInfo.boxLabel}`}>
            <div className="fr-grid-header">
              <div>
                <p className="fr-grid-crumb">{FRIDGE_ID} › {currentBoxInfo.shelfId} ({storageTempShort(currentBoxInfo.storageTemp)}) › {currentBoxInfo.rackId} › {currentBoxInfo.boxId}</p>
                <h2>{currentBoxInfo.boxLabel}</h2>
              </div>
              <span className="fr-grid-legend">
                {quarantineOverlay ? <>
                  <span><i className="dot alarm"/>Quarantined</span>
                  <span><i className="dot stored"/>Other vials (dimmed)</span>
                </> : <>
                  <span><i className="dot stored"/>Stored</span>
                  <span><i className="dot out"/>Out</span>
                  <span><i className="dot warn"/>Warn</span>
                  <span><i className="dot alarm"/>Quarantine</span>
                </>}
              </span>
            </div>
            <div className="fr-well-grid">
              <span className="fr-grid-corner" aria-hidden="true"/>
              {BOX_COLS.map(col => <span key={col} className="fr-grid-col-head" aria-hidden="true">{col}</span>)}
              {BOX_ROWS.map(row => <div key={row} className="fr-well-row">
                <span className="fr-grid-row-head" aria-hidden="true">{row}</span>
                {BOX_COLS.map(col => {
                  const cellSlot = `${currentBoxInfo.key}-${row}${col}`;
                  const entry = slotMap.get(cellSlot);
                  const stateClass = !entry ? 'empty' :
                    entry.stability.quarantined ? 'quarantined' :
                    entry.item.status === 'checked-out' ? 'checked-out' :
                    entry.stability.severity === 'warning' ? 'warning' : 'stored';
                  const qClass = quarantineOverlay ? (entry?.stability.quarantined ? ' quarantine-hit' : ' quarantine-muted') : '';
                  return <button
                    key={cellSlot}
                    type="button"
                    disabled={!entry}
                    className={`fr-well ${stateClass}${qClass}${entry?.item.id === selected ? ' selected' : ''}`}
                    aria-label={entry ? `${row}${col}: ${entry.item.id}, ${entry.item.name}, ${stabilityStatusText(entry.item, entry.stability)}` : `${row}${col}: Empty well`}
                    aria-current={entry?.item.id === selected ? 'true' : undefined}
                    onClick={() => entry && open(entry.item.id)}
                  >
                    <span className="fr-well-coord">{row}{col}</span>
                    {entry ? <>
                      <strong>{entry.item.target}</strong>
                      <small>{entry.item.id}</small>
                    </> : <small>Empty</small>}
                  </button>;
                })}
              </div>)}
            </div>
          </section>
        </div>;
        })()}

        {items && effectiveView === 'reorder' && <section className="fr-reorder" aria-label="Predictive stockouts and reorder forecasts">
          <div className="fr-card fr-reorder-header">
            <div>
              <strong>Predictive stockouts (DES → Fridge App)</strong>
              {schedule ? <p>Forecasting from LabTwin's constrained <strong>{schedule.horizonDays}-day visible schedule horizon</strong> ({schedule.plateRequiredVolume} µL / 96-well plate) against each vendor's restock lead time.</p>
                : <p>No experiment schedule synced yet. Open LabTwin to start or reset a simulation run so upcoming scheduled assays feed into this forecast.</p>}
            </div>
            {schedule && <span className="fr-tag">{schedule.horizonDays}d horizon</span>}
          </div>
          {schedule && reorderForecasts.length === 0 && <div className="fr-empty"><ShoppingCart size={26}/><strong>No scheduled antibody assays</strong><span>Increase antibody arrival rates in LabTwin to generate predictive stockout forecasts.</span></div>}
          {schedule && reorderForecasts.length > 0 && <div className="fr-reorder-list">
            {reorderForecasts.map(forecast => <article key={forecast.target} className={`fr-card fr-reorder-card ${forecast.urgency}`}>
              <div className="fr-reorder-card-head">
                <span className="fr-reorder-badges">
                  <strong>Anti-{forecast.target}</strong>
                  <em className={`fr-tag ${forecast.urgency === 'critical' ? 'alarm' : forecast.urgency === 'reorder' ? 'warn' : ''}`}>
                    {forecast.urgency === 'critical' ? 'Stockout before restock' : forecast.urgency === 'reorder' ? 'Order soon' : 'Adequate within horizon'}
                  </em>
                </span>
                <button type="button" onClick={() => open(forecast.vialId)}>Inspect {forecast.vialId}</button>
              </div>
              <p className="fr-reorder-headline">{forecast.headline}</p>
              <dl className="fr-reorder-metrics">
                <div><dt>Target runway</dt><dd>{forecast.targetDaysUntilStockout !== null ? formatDaysShort(forecast.targetDaysUntilStockout) : '—'} <small>({forecast.targetUsableVials} usable · {forecast.targetUsableVolumeUl.toLocaleString()} µL)</small></dd></div>
                <div><dt>Vendor lead time</dt><dd>{formatLeadTime(forecast.leadTimeDays)} <small>({forecast.vendor})</small></dd></div>
                <div><dt>Scheduled demand</dt><dd>{forecast.scheduledAssays.toLocaleString()} assays <small>({forecast.assaysPerDay}/day in {forecast.horizonDays}d window)</small></dd></div>
              </dl>
            </article>)}
          </div>}
        </section>}

        {items && effectiveView === 'list' && <>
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
            <label className="fr-sort">Sort<select value={sort} onChange={event => setSort(event.target.value)}><option value="name">Antibody A–Z</option><option value="volume">Volume: low first</option><option value="slot">Location</option><option value="stability">RT exposure: high first</option><option value="leadTime">Restock lead time: longest first</option></select></label>
          </div>
          {visible && <p className="fr-count" role="status">{visible.length} of {items.length} vials</p>}
          {visible?.length === 0 && <div className="fr-empty"><PackageOpen size={26}/><strong>{filter === 'quarantine' ? 'No quarantined vials' : 'No matching vials'}</strong><span>{filter === 'quarantine' ? 'All active vials are currently within allowable RT exposure and freeze-thaw limits.' : items.length ? 'Try a different search or filter.' : 'Import a CSV to add inventory.'}</span></div>}
          <table className="fr-table">
            <thead><tr><th scope="col">Antibody / vial</th><th scope="col">Location / stability</th><th scope="col" className="fr-quantity">Remaining</th></tr></thead>
            <tbody>{visible?.map(({item, stability}) => <tr key={item.id} className={`${item.id === selected ? 'fr-selected-row' : ''} ${stability.quarantined ? 'fr-quarantined-row' : stability.severity === 'warning' && item.status !== 'discarded' ? 'fr-warning-row' : ''}`}>
              <td><button onClick={() => open(item.id)} disabled={busy} aria-current={item.id === selected ? 'true' : undefined}>
                <strong>{item.name}</strong>
                <small>{item.id}{item.vendor ? ` · ${item.vendor}` : ''} · {formatLeadTime(item.leadTimeDays)} restock · Lot {item.lot} · <span className={`fr-zone-pill ${item.storageTemp === '-20C' ? 'freezer' : 'fridge'}`}>{storageTempShort(item.storageTemp)}</span></small>
              </button></td>
              <td>
                <strong>{item.status === 'stored' ? formatSlotShort(item.slot) : item.holder ?? '—'}</strong>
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
                <span className="fr-result-name"><strong>{item.name}</strong><small>{item.id}{item.vendor ? ` · ${item.vendor}` : ''} · {formatLeadTime(item.leadTimeDays)} restock · {storageTempShort(item.storageTemp)}</small></span>
                <span className="fr-result-location"><strong>{item.status === 'stored' ? formatSlotShort(item.slot) : item.holder ? `With ${item.holder}` : statusLabels[item.status]}</strong><small>{quantity(item.volume)} · {stabilityStatusText(item, stability)}</small></span>
              </button>
            </li>)}
          </ul>
        </>}
        <div className="fr-inventory-footer"><span>4 °C: S1–S2 (6 boxes) · −20 °C: S3–S4 (4 boxes) · 5×5 grids</span><span>µL · microliters</span></div>
        <div className="fr-mobile-scan"><button className="fr-primary" onClick={() => {setScan(!scan); setScanError(''); window.scrollTo({top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});}} aria-expanded={scan}><QrCode size={20}/>Scan vial</button></div>
      </section>
      {!selected && <aside className="fr-detail-placeholder"><FlaskConical size={28}/><h2>Select a vial</h2><p>Pick any occupied well in the 5×5 box grid or list to inspect thermal stability, vendor, and custody history.</p></aside>}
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
            <div><span>{vial.status === 'stored' ? 'Location' : 'Custody'}</span><strong>{vial.status === 'stored' ? formatSlotBreadcrumb(vial.slot) : vial.holder ?? 'Discarded'}</strong>{vial.status === 'stored' && <small className="fr-fact-sub">{FRIDGE_ID} · {vial.slot}</small>}</div>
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
            <div><dt>Restock lead time</dt><dd>{formatLeadTime(vial.leadTimeDays)}</dd></div>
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
              <ActionForm key={run?.runId + ':' + pendingTask.id} action={pendingTask.action} slot={vial.slot} vialId={vial.id} volume={vial.volume} suggestedAmount={pendingTask.amount ?? vial.assayVolume} storageTemp={vial.storageTemp} maxFreezeThaw={vial.maxFreezeThaw} quarantined={vialStability.quarantined} occupiedSlots={occupiedSlots} busy={busy} onSubmit={input => confirmTask(pendingTask, input)}/>}
          </section>}

          {availableActions.length > 0 && <div className="fr-vial-actions">
            <h3>{vialStability.quarantined && vial.status === 'stored' ? 'Quarantine disposal' : 'Record an action'}</h3>
            {actorField}
            {availableActions.length > 1 && <div className="fr-filters" role="group" aria-label="Vial action">
              {availableActions.map(value => <button key={value} aria-pressed={displayAction === value} onClick={() => {setAction(value); setDetailError('');}} disabled={busy}>{actionLabels[value]}</button>)}
            </div>}
            {displayAction && availableActions.includes(displayAction) && <ActionForm key={`${vial.id}-${displayAction}-${formVersion}`} action={displayAction} slot={vial.slot} vialId={vial.id} volume={vial.volume} suggestedAmount={vial.assayVolume} storageTemp={vial.storageTemp} maxFreezeThaw={vial.maxFreezeThaw} quarantined={vialStability.quarantined} occupiedSlots={occupiedSlots} onSubmit={input => record(displayAction, input)} busy={busy}/>}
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
