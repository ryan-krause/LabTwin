import {useState, type FormEvent} from 'react';
import {actionLabels, SLOT_PATTERN, type ActionDetails, type VialAction} from './model';

interface Props {
  action: VialAction;
  slot: string;
  volume: number;
  onSubmit: (details: ActionDetails) => void;
  busy?: boolean;
}

export default function ActionForm({action, slot, volume, onSubmit, busy}: Props) {
  const [amount, setAmount] = useState('');
  const [experiment, setExperiment] = useState('');
  const [returnSlot, setReturnSlot] = useState(slot);
  const [error, setError] = useState('');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action === 'usage' && (!experiment.trim() || !Number.isFinite(Number(amount)) || Number(amount) < .01 || Number(amount) > volume)) {
      setError('Enter an experiment ID and a volume within the available stock.');
      return;
    }
    if (action === 'return' && !SLOT_PATTERN.test(returnSlot.trim())) {
      setError('Enter a rack letter and position, such as A1.');
      return;
    }
    setError('');
    onSubmit(action === 'usage' ? {amount: Number(amount), experiment: experiment.trim()} : action === 'return' ? {slot: returnSlot.trim()} : {});
  }

  return <form className="fr-action-form" onSubmit={submit}>
    {action === 'usage' && <div className="fr-field-row">
      <label>Experiment ID<input value={experiment} maxLength={100} required onChange={event => setExperiment(event.target.value)}/></label>
      <label>Volume used (µL)<input value={amount} type="number" inputMode="decimal" min=".01" max={volume} step="any" required onChange={event => setAmount(event.target.value)}/></label>
    </div>}
    {action === 'return' && <label>Return slot<input value={returnSlot} placeholder="A1" maxLength={3} required onChange={event => setReturnSlot(event.target.value.toUpperCase())}/></label>}
    {action === 'discard' && <label className="fr-checkbox"><input type="checkbox" required/>Confirm disposal{volume > 0 ? ` of ${volume} µL remaining` : ' of this empty vial'}</label>}
    {error && <p className="fr-error" role="alert">{error}</p>}
    <button type="submit" className={`fr-primary ${action === 'discard' ? 'fr-danger' : ''}`} disabled={busy}>{busy ? 'Saving…' : actionLabels[action]}</button>
  </form>;
}
