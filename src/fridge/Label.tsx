import {useEffect, useState} from 'react';
import {fridgeMode, isLoopback, vialLabelTarget} from './model';

export default function Label({id, name, rehearsal = false}: {id: string; name: string; rehearsal?: boolean}) {
  const [label, setLabel] = useState<{image: string; target: string} | null>(null);
  const [error, setError] = useState(false);
  const base = window.location.href;
  useEffect(() => {
    let current = true;
    setLabel(null);
    setError(false);
    async function generate() {
      const page = new URL(base);
      let origin: string | null = null;
      let hasInventoryApi = false;
      if (rehearsal || (isLoopback(page) && fridgeMode(page) === 'simulation')) {
        try {
          const response = await fetch(new URL('./api/fridge/label-origin', page), {signal: AbortSignal.timeout(4000)});
          if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
            ({origin} = await response.json());
            hasInventoryApi = true;
          }
        } catch {
          // Use the current address when there is no configured phone host.
        }
      }
      const target = rehearsal && !hasInventoryApi ? id : vialLabelTarget(id, base, origin, rehearsal);
      const {default: QRCode} = await import('qrcode');
      const image = await QRCode.toDataURL(target, {width: 300, margin: 4, errorCorrectionLevel: 'M'});
      if (current) setLabel({image, target});
    }
    generate().catch(() => {if (current) setError(true);});
    return () => {current = false;};
  }, [base, id, rehearsal]);

  const url = label?.target.startsWith('http') ? new URL(label.target) : null;
  return <figure className="fr-label">
    {label && <img src={label.image} width="166" height="166" alt={`QR code for ${id}`}/>}
    {error && <p className="fr-error" role="alert">Could not generate this label.</p>}
    {!label && !error && <p role="status">Generating QR label…</p>}
    <figcaption><strong>{id}</strong><span>{name}</span>
      {url && !isLoopback(url) && <a href={url.href}>Vial link · {url.host}</a>}
      {url && isLoopback(url) && <span>Local link. Open the fridge on Wi-Fi to generate a phone label.</span>}
      {label && !url && <span>Vial ID only. Scan it inside the fridge app.</span>}
    </figcaption>
    {label && <a className="fr-download" href={label.image} download={`${id}.png`}>Download QR</a>}
  </figure>;
}
