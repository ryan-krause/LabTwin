import {useState, type FormEvent} from 'react';
import {
  actionLabels, ALL_BOXES, BOX_COLS, BOX_ROWS, DEFAULT_PLATE_VOLUME_UL, FRIDGE_TOPOLOGY, isValidSlot,
  parseSlot, slotStorageTemp, storageTempShort,
  type ActionDetails, type StorageTemp, type VialAction,
} from './model';

interface Props {
  action: VialAction;
  slot: string;
  vialId?: string;
  volume: number;
  suggestedAmount?: number;
  storageTemp?: StorageTemp;
  maxFreezeThaw?: number;
  quarantined?: boolean;
  occupiedSlots?: Map<string, string>;
  onSubmit: (details: ActionDetails) => void;
  busy?: boolean;
}

export default function ActionForm({
  action, slot, vialId, volume, suggestedAmount, storageTemp, maxFreezeThaw,
  quarantined, occupiedSlots, onSubmit, busy,
}: Props) {
  const [amount, setAmount] = useState('');
  const [experiment, setExperiment] = useState('');
  const [returnSlot, setReturnSlot] = useState(slot);
  const [requiredPlateVol, setRequiredPlateVol] = useState(String(Math.max(suggestedAmount ?? 5, DEFAULT_PLATE_VOLUME_UL)));
  const [error, setError] = useState('');

  const parsedReqVol = Number(requiredPlateVol);
  const reqVolValid = Number.isFinite(parsedReqVol) && parsedReqVol > 0;
  const insufficientForPlate = action === 'checkout' && reqVolValid && volume < parsedReqVol;

  const initialParsed = parseSlot(slot) ?? parseSlot(ALL_BOXES[0].key + '-A1')!;
  const [pickerShelf, setPickerShelf] = useState(initialParsed.shelfId);
  const [pickerBoxKey, setPickerBoxKey] = useState(initialParsed.boxKey);

  const trimmedSlot = returnSlot.trim().toUpperCase();
  const slotValid = isValidSlot(trimmedSlot);
  const targetZone = slotValid ? slotStorageTemp(trimmedSlot) : null;
  const freezeWarning = action === 'return' && targetZone === '-20C' && maxFreezeThaw === 0;
  const wrongZoneWarning = action === 'return' && targetZone !== null && storageTemp && targetZone !== storageTemp && !freezeWarning;

  const shelfBoxes = ALL_BOXES.filter(box => box.shelfId === pickerShelf);

  function selectShelf(nextShelf: string) {
    setPickerShelf(nextShelf);
    const firstBox = ALL_BOXES.find(box => box.shelfId === nextShelf);
    if (firstBox) setPickerBoxKey(firstBox.key);
  }

  function handleSlotText(value: string) {
    const upper = value.toUpperCase();
    setReturnSlot(upper);
    const parsed = parseSlot(upper);
    if (parsed) {
      setPickerShelf(parsed.shelfId);
      setPickerBoxKey(parsed.boxKey);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (insufficientForPlate) {
      setError(`Insufficient vial volume (${volume} µL available < ${parsedReqVol} µL required for 96-well plate).`);
      return;
    }
    if (action === 'usage' && (!experiment.trim() || !Number.isFinite(Number(amount)) || Number(amount) < .01 || Number(amount) > volume)) {
      setError('Enter an experiment ID and a volume within the available stock.');
      return;
    }
    if (action === 'return' && !isValidSlot(trimmedSlot)) {
      setError('Select a valid shelf, box, and 5×5 grid cell (e.g. S1-R1-B1-A1).');
      return;
    }
    setError('');
    onSubmit(action === 'usage' ? {amount: Number(amount), experiment: experiment.trim()} : action === 'return' ? {slot: trimmedSlot} : {});
  }

  return <form className="fr-action-form" onSubmit={submit}>
    {action === 'checkout' && <div className="fr-field-row">
      <label>96-well plate required volume (µL)<small className="fr-hint">Verifies adequate stock before starting plate</small>
        <input value={requiredPlateVol} type="number" inputMode="decimal" min="1" step="any" onChange={event => setRequiredPlateVol(event.target.value)} disabled={busy}/>
      </label>
    </div>}
    {action === 'checkout' && reqVolValid && !insufficientForPlate && <p className="fr-volume-preview" role="status">Adequate volume for 96-well plate: <strong>{volume.toLocaleString()} µL available</strong> (≥ {parsedReqVol.toLocaleString()} µL required)</p>}
    {insufficientForPlate && <p className="fr-error" role="alert">Insufficient volume for 96-well plate: only {volume.toLocaleString()} µL remaining (&lt; {parsedReqVol.toLocaleString()} µL required). Select another vial or lower the required volume.</p>}
    {action === 'usage' && <div className="fr-field-row">
      <label>Experiment ID<input value={experiment} maxLength={100} required onChange={event => setExperiment(event.target.value)}/></label>
      <label>Volume used (µL){suggestedAmount ? <small className="fr-hint">Standard draw: {suggestedAmount} µL</small> : null}
        <input value={amount} placeholder={suggestedAmount ? String(suggestedAmount) : undefined} type="number" inputMode="decimal" min=".01" max={volume} step="any" required onChange={event => setAmount(event.target.value)}/>
      </label>
    </div>}
    {action === 'usage' && amount !== '' && Number(amount) >= .01 && Number(amount) <= volume && <p className="fr-volume-preview" role="status">{volume.toLocaleString()} µL − {Number(amount).toLocaleString()} µL = <strong>{Number((volume - Number(amount)).toFixed(4)).toLocaleString()} µL remaining</strong></p>}
    {action === 'return' && <div className="fr-slot-picker">
      <div className="fr-picker-selects">
        <label>Shelf
          <select value={pickerShelf} onChange={event => selectShelf(event.target.value)} disabled={busy}>
            {FRIDGE_TOPOLOGY.map(shelf => <option key={shelf.id} value={shelf.id}>
              {shelf.id} ({storageTempShort(shelf.storageTemp)}) · {shelf.label}
            </option>)}
          </select>
        </label>
        <label>Rack / Box
          <select value={pickerBoxKey} onChange={event => setPickerBoxKey(event.target.value)} disabled={busy}>
            {shelfBoxes.map(box => <option key={box.key} value={box.key}>
              {box.rackId} › {box.boxId} · {box.boxLabel}
            </option>)}
          </select>
        </label>
      </div>
      <div className="fr-picker-grid" role="group" aria-label="Select 5 by 5 box well">
        <span className="fr-grid-corner" aria-hidden="true"/>
        {BOX_COLS.map(col => <span key={col} className="fr-grid-col-head" aria-hidden="true">{col}</span>)}
        {BOX_ROWS.map(row => <div key={row} className="fr-picker-row">
          <span className="fr-grid-row-head" aria-hidden="true">{row}</span>
          {BOX_COLS.map(col => {
            const cellSlot = `${pickerBoxKey}-${row}${col}`;
            const occupant = occupiedSlots?.get(cellSlot);
            const takenByOther = Boolean(occupant && occupant !== vialId);
            const isSelected = trimmedSlot === cellSlot;
            const isHome = slot === cellSlot;
            return <button
              key={cellSlot}
              type="button"
              disabled={busy || takenByOther}
              className={`fr-picker-cell${isSelected ? ' selected' : ''}${takenByOther ? ' occupied' : ''}${isHome ? ' home' : ''}`}
              title={takenByOther ? `Occupied by ${occupant}` : isHome ? `${row}${col} (home slot)` : `${row}${col} (available)`}
              aria-pressed={isSelected}
              onClick={() => setReturnSlot(cellSlot)}
            >{row}{col}</button>;
          })}
        </div>)}
      </div>
      <label>Return slot code<small className="fr-hint">Format: S1-R1-B1-A1 · 4 °C: S1–S2 · −20 °C: S3–S4</small>
        <input value={returnSlot} placeholder="S1-R1-B1-A1" maxLength={20} required onChange={event => handleSlotText(event.target.value)}/>
      </label>
    </div>}
    {freezeWarning && <p className="fr-error" role="alert">Slot {trimmedSlot} is in the −20 °C freezer. Returning a 4 °C conjugate here will freeze it and immediately quarantine the vial.</p>}
    {wrongZoneWarning && <p className="fr-warn" role="status">Slot {trimmedSlot} is {storageTempShort(targetZone!)} (expected {storageTempShort(storageTemp!)}).</p>}
    {action === 'discard' && <label className="fr-checkbox"><input type="checkbox" required/>Confirm disposal{quarantined ? ` of quarantined vial (${volume} µL remaining)` : volume > 0 ? ` of ${volume} µL remaining` : ' of this empty vial'}</label>}
    {error && <p className="fr-error" role="alert">{error}</p>}
    <button type="submit" className={`fr-primary ${action === 'discard' ? 'fr-danger' : ''}`} disabled={busy || insufficientForPlate}>{busy ? 'Saving…' : actionLabels[action]}</button>
  </form>;
}
