import {useEffect, useRef, useState, type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowLeft, FlaskConical, LocateFixed, PackageOpen, QrCode, Refrigerator, Search, Upload} from 'lucide-react';
import Scanner from './Scanner';
import ActionForm from './ActionForm';
import Label from './Label';
import {actionLabels, statusLabels, FRIDGE_ID, fridgeMode, matchesVial, vialIdFromCode, vialUrl, SIMULATION_INVENTORY_QUERY, type SimulationInventoryPrompt, type SimulationInventoryState, type ActionDetails, type InventoryEvent, type VialAction, type VialRecord, type VialStatus} from './model';
import './fridge.css';

type Details = {vial: VialRecord; events: InventoryEvent[]};
const simulation = fridgeMode(new URL(location.href)) === 'simulation';
const simulationPath = './fridge.html?' + SIMULATION_INVENTORY_QUERY;
const pilotPath = './fridge.html?mode=pilot';
const fridgePath = simulation ? simulationPath : pilotPath;
const inventoryPath = simulation ? 'simulation/' : '';
type InventoryList = {vials: VialRecord[]} & Partial<SimulationInventoryState>;
type Filter = 'all' | VialStatus;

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

const actionsFor = (vial: VialRecord): VialAction[] => {
  if (vial.status === 'stored') return vial.volume > 0 ? ['checkout'] : [];
  if (vial.status === 'discarded') return [];
  return vial.volume > 0 ? ['usage', 'return', 'discard'] : ['discard'];
};
const readSelected = () => new URLSearchParams(location.search).get('vial')?.toUpperCase() ?? '';
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Inventory action failed.';
const rackLabel = (slot: string) => `Rack ${slot[0]} · Slot ${slot}`;
const quantity = (n: number) => `${n.toLocaleString(undefined, {maximumFractionDigits: 4})} µL`;

function Fridge() {
  const [items, setItems] = useState<VialRecord[] | null>(null);
  const [selected, setSelected] = useState(readSelected);
  const [run, setRun] = useState<SimulationInventoryState | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [actor, setActor] = useState(() => localStorage.getItem('fridge-operator') ?? '');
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
    return () => {window.removeEventListener('popstate', onHistory);window.clearInterval(timer);};
  }, []);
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
    return () => {current = false;window.clearInterval(timer);};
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

  async function record(action: VialAction, input: ActionDetails) {
    if (!details) return;
    if (!actor.trim()) {setDetailError('Enter your name to record this action.'); return;}
    const {vial} = details;
    setBusy(true);
    setDetailError('');
    setFeedback('');
    try {
      const result = await api<Details>(`vials/${vial.id}/actions`, {...input, action, actor, revision: vial.revision});
      setDetails(result);
      setAction(null);
      setFeedback(`${actionLabels[action]} recorded for ${vial.id}.`);
      await refreshList();
    } catch (error) {
      setDetailError(errorText(error));
      if (error instanceof ApiError && error.status === 409) {
        await Promise.all([
          api<Details>(`vials/${vial.id}`).then(data => {
            setDetails(data);
            if (!actionsFor(data.vial).includes(action)) setAction(null);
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

  const visible = items?.filter(vial =>
    (filter === 'all' || vial.status === filter) && matchesVial(vial, query, [vial.holder, statusLabels[vial.status]].join(' '))
  );
  const vial = details?.vial.id === selected ? details.vial : null;
  const tasks = run?.prompts ?? [];
  const pendingTask = tasks.find(task => task.vialId === selected);
  const availableActions = !simulation && vial ? actionsFor(vial) : [];
  const displayAction = action ?? (availableActions.length === 1 ? availableActions[0] : null);
  const actorField = <label className="fr-operator">Operator name<input autoComplete="name" value={actor} maxLength={80} onChange={event => saveActor(event.target.value)} placeholder="Your name" disabled={busy}/></label>;

  return <>
    <header className="fr-header">
      <div className="fr-header-inner">
        <a href={fridgePath} className="fr-brand"><span><Refrigerator size={22}/></span>Antibody Fridge</a>
        <a href={simulation ? pilotPath : simulationPath} className="fr-labtwin"><FlaskConical size={16}/>{simulation ? 'Pilot inventory' : 'LabTwin inventory'}</a>
      </div>
    </header>
    <main className={`fr-main ${selected ? 'fr-has-detail' : ''}`}>
      <section className="fr-inventory" aria-label="Antibody inventory">
        <div className="fr-title">
          <div><p className="fr-location"><LocateFixed size={15}/>{FRIDGE_ID} · Open wet lab</p><h1>{simulation ? 'LabTwin inventory' : 'Vial inventory'}</h1></div>
          <button className="fr-primary" onClick={() => {setScan(!scan); setScanError('');}} aria-expanded={scan}><QrCode size={19}/>Scan vial</button>
        </div>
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
        <label className="fr-search"><Search size={20}/><input aria-label="Search antibody inventory" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search antibody, target, lot or vial ID"/></label>
        <div className="fr-toolbar">
          <div className="fr-filters" role="group" aria-label="Filter inventory">
            {(['all', 'stored', 'checked-out', 'discarded'] as const).map(value =>
              <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === 'all' ? 'All vials' : statusLabels[value]}</button>
            )}
          </div>
          {!simulation && <button className="fr-import-button" aria-expanded={showImport} onClick={() => {setShowImport(!showImport); setListError('');}}><Upload size={17}/>Import CSV</button>}
        </div>
        {showImport && <form className="fr-card fr-import" onSubmit={importInventory}>
          <strong>Import Excel inventory</strong>
          <p>Use one row per vial and save as CSV. Existing vial IDs and occupied slots are rejected.</p>
          <a href="./fridge-inventory-template.csv" download>Download CSV template</a>
          {actorField}
          <label>Inventory CSV<input type="file" accept=".csv,text/csv" required onChange={event => setFile(event.currentTarget.files?.[0] ?? null)}/></label>
          <button className="fr-primary" disabled={busy}>Import vials</button>
        </form>}
        {!selected && feedback && <p className="fr-feedback" role="status">{feedback}</p>}
        {listError && <p className="fr-error" role="alert">{listError} {!items && <button onClick={refreshList}>Retry</button>}</p>}
        {!items && !listError && <p role="status">Loading inventory…</p>}
        {visible && <p className="fr-count" role="status">{visible.length} {visible.length === 1 ? 'vial' : 'vials'}</p>}
        {visible?.length === 0 && <div className="fr-empty"><PackageOpen size={26}/><strong>No matching vials</strong><span>{items?.length ? 'Try a different search or filter.' : 'Import a CSV to add inventory.'}</span></div>}
        <ul className="fr-results">
          {visible?.map(item => <li key={item.id}>
            <button className="fr-result" onClick={() => open(item.id)} disabled={busy} aria-current={item.id === selected ? 'true' : undefined}>
              <span className={`fr-vial-icon ${item.status}`} aria-hidden="true"><FlaskConical size={20}/></span>
              <span className="fr-result-name"><strong>{item.name}</strong><small>{item.id} · Lot {item.lot}</small></span>
              <span className="fr-result-location"><strong>{item.status === 'stored' ? rackLabel(item.slot) : statusLabels[item.status]}</strong><small>{quantity(item.volume)}{item.holder ? ` · ${item.holder}` : ''}</small></span>
            </button>
          </li>)}
        </ul>
      </section>
      {selected && <section className="fr-detail" aria-label="Vial details">
        <button className="fr-back" onClick={() => open('')} disabled={busy}><ArrowLeft size={17}/>Inventory</button>
        {!vial && !detailError && <p role="status">Loading {selected}…</p>}
        {vial && <div className="fr-card fr-vial-card">
          <div className="fr-vial-heading">
            <div><span className="fr-count">{vial.id} · Lot {vial.lot}</span><h2 ref={detailTitle} tabIndex={-1}>{vial.name}</h2></div>
            <button className="fr-label-toggle" aria-expanded={showLabel} onClick={() => setShowLabel(!showLabel)}><QrCode size={18}/>QR label</button>
          </div>
          {showLabel && <Label key={vial.id} id={vial.id} name={vial.name}/>}
          <div className="fr-facts">
            <div><span>Remaining</span><strong>{quantity(vial.volume)}</strong></div>
            <div><span>{vial.status === 'stored' ? 'Location' : 'Custody'}</span><strong>{vial.status === 'stored' ? `${FRIDGE_ID} · ${rackLabel(vial.slot)}` : vial.holder ?? 'Discarded'}</strong></div>
          </div>
          {pendingTask && <section className="fr-vial-actions" aria-label="LabTwin task">
            <strong>{actionLabels[pendingTask.action]} · {pendingTask.actor}</strong>
            {pendingTask.action === 'usage' && <span>{pendingTask.experiment} · 25 µL</span>}
            {pendingTask.action === 'return' && <span>Vial placed in slot {pendingTask.slot}.</span>}
            {run?.submitted.includes(pendingTask.id) ? <p className="fr-feedback" role="status">Waiting for LabTwin to record the action…</p> :
              pendingTask.rejection ? <><p className="fr-error">{pendingTask.rejection}</p><button disabled={busy} onClick={() => confirmTask(pendingTask)}>Log rejected action</button></> :
              <ActionForm key={run?.runId + ':' + pendingTask.id} action={pendingTask.action} slot={vial.slot} volume={vial.volume} busy={busy} onSubmit={input => confirmTask(pendingTask, input)}/>}
          </section>}
          {availableActions.length > 0 && <div className="fr-vial-actions">
            {actorField}
            {availableActions.length > 1 && <div className="fr-filters" role="group" aria-label="Vial action">
              {availableActions.map(value => <button key={value} aria-pressed={displayAction === value} onClick={() => {setAction(value); setDetailError('');}} disabled={busy}>{actionLabels[value]}</button>)}
            </div>}
            {displayAction && availableActions.includes(displayAction) && <ActionForm key={`${vial.id}-${displayAction}`} action={displayAction} slot={vial.slot} volume={vial.volume} onSubmit={input => record(displayAction, input)} busy={busy}/>}
          </div>}
          {feedback && <p className="fr-feedback" role="status">{feedback}</p>}
          <h3>Custody history</h3>
          <ol className="fr-history">
            {details?.events.map(event => <li key={event.id}>
              <strong>{event.action === 'import' ? 'Added to inventory' : actionLabels[event.action]}</strong>
              <span>{event.actor} · {new Date(event.at).toLocaleString()}</span>
              <span>{event.experiment ? `${event.experiment} · ` : ''}{event.amount !== null ? `${quantity(event.amount)} removed · ` : ''}{quantity(event.volume)} remaining{event.action === 'return' || event.action === 'import' ? ` · ${event.slot}` : ''}</span>
            </li>)}
          </ol>
        </div>}
        {detailError && <p className="fr-error" role="alert">{detailError}</p>}
      </section>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<Fridge/>);
