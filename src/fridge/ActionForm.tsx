import {useState, type FormEvent} from 'react';
import {actionLabels, slotStorageTemp, SLOT_PATTERN, storageTempShort, type ActionDetails, type StorageTemp, type VialAction} from './model';

interface Props {
  action: VialAction;
  slot: string;
  volume: number;
  suggestedAmount?: number;
  storageTemp?: StorageTemp;
  maxFreezeThaw?: number;
  quarantined?: boolean;
  onSubmit: (details: ActionDetails) => void;
  busy?: boolean;
}

export default function ActionForm({action, slot, volume, suggestedAmount, storageTemp, maxFreezeThaw, quarantined, onSubmit, busy}: Props) {
  const [amount, setAmount] = useState('');
  const [experiment, setExperiment] = useState('');
  const [returnSlot, setReturnSlot] = useState(slot);
  const [error, setError] = useState('');

  const trimmedSlot = returnSlot.trim().toUpperCase();
  const slotValid = SLOT_PATTERN.test(trimmedSlot);
  const targetZone = slotValid ? slotStorageTemp(trimmedSlot) : null;
  const freezeWarning = action === 'return' && targetZone === '-20C' && maxFreezeThaw === 0;
  const wrongZoneWarning = action === 'return' && targetZone !== null && storageTemp && targetZone !== storageTemp && !freezeWarning;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action === 'usage' && (!experiment.trim() || !Number.isFinite(Number(amount)) || Number(amount) < .01 || Number(amount) > volume)) {
      setError('Enter an experiment ID and a volume within the available stock.');
      return;
    }
    if (action === 'return' && !SLOT_PATTERN.test(trimmedSlot)) {
      setError('Enter a rack letter and position, such as A1.');
      return;
    }
    setError('');
    onSubmit(action === 'usage' ? {amount: Number(amount), experiment: experiment.trim()} : action === 'return' ? {slot: trimmedSlot} : {});
  }

  return <form className="fr-action-form" onSubmit={submit}>
    {action === 'usage' && <div className="fr-field-row">
      <label>Experiment ID<input value={experiment} maxLength={100} required onChange={event => setExperiment(event.target.value)}/></label>
      <label>Volume used (µL){suggestedAmount ? <small className="fr-hint">Standard draw: {suggestedAmount} µL</small> : null}
        <input value={amount} placeholder={suggestedAmount ? String(suggestedAmount) : undefined} type="number" inputMode="decimal" min=".01" max={volume} step="any" required onChange={event => setAmount(event.target.value)}/>
      </label>
    </div>}
    {action === 'usage' && amount !== '' && Number(amount) >= .01 && Number(amount) <= volume && <p className="fr-volume-preview" role="status">{volume.toLocaleString()} µL − {Number(amount).toLocaleString()} µL = <strong>{Number((volume - Number(amount)).toFixed(4)).toLocaleString()} µL remaining</strong></p>}
    {action === 'return' && <label>Return slot<small className="fr-hint">4 °C: Racks A, B, D · −20 °C: Racks C, E</small>
      <input value={returnSlot} placeholder="A1" maxLength={3} required onChange={event => setReturnSlot(event.target.value.toUpperCase())}/>
    </label>}
    {freezeWarning && <p className="fr-error" role="alert">Slot {trimmedSlot} is in the −20 °C freezer. Returning a 4 °C conjugate here will freeze it and immediately quarantine the vial.</p>}
    {wrongZoneWarning && <p className="fr-warn" role="status">Slot {trimmedSlot} is {storageTempShort(targetZone!)} (expected {storageTempShort(storageTemp!)}).</p>}
    {action === 'discard' && <label className="fr-checkbox"><input type="checkbox" required/>Confirm disposal{quarantined ? ` of quarantined vial (${volume} µL remaining)` : volume > 0 ? ` of ${volume} µL remaining` : ' of this empty vial'}</label>}
    {error && <p className="fr-error" role="alert">{error}</p>}
    <button type="submit" className={`fr-primary ${action === 'discard' ? 'fr-danger' : ''}`} disabled={busy}>{busy ? 'Saving…' : actionLabels[action]}</button>
  </form>;
}
