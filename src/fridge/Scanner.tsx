import {useEffect, useRef, useState} from 'react';
import {Camera, ImageUp} from 'lucide-react';

type Decode = (data: Uint8ClampedArray, width: number, height: number, options: {inversionAttempts: 'dontInvert' | 'attemptBoth'}) => {data: string} | null;

// jsQR ships CommonJS. Some bundlers wrap its default export twice.
async function loadDecoder(): Promise<Decode> {
  const {default: decoder} = await import('jsqr');
  return typeof decoder === 'function' ? decoder : (decoder as {default: Decode}).default;
}

export default function Scanner({onCode}: {onCode: (code: string) => void}) {
  const [live, setLive] = useState(false);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const handler = useRef(onCode);
  handler.current = onCode;
  const photo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!live) return;
    const element = video.current!;
    let stopped = false;
    let timer: number | undefined;
    let stream: MediaStream | undefined;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', {willReadFrequently: true})!;
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Live camera needs localhost or trusted HTTPS. Use a QR photo or enter the vial ID.');
      }
      const decode = await loadDecoder();
      if (stopped) return;
      stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: 'environment'}}, audio: false});
      if (stopped) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      element.srcObject = stream;
      await element.play();
      function scan() {
        if (stopped) return;
        if (element.readyState >= 2 && element.videoWidth) {
          const scale = Math.min(1, 960 / element.videoWidth);
          canvas.width = Math.round(element.videoWidth * scale);
          canvas.height = Math.round(element.videoHeight * scale);
          context.drawImage(element, 0, 0, canvas.width, canvas.height);
          const {data} = context.getImageData(0, 0, canvas.width, canvas.height);
          const result = decode(data, canvas.width, canvas.height, {inversionAttempts: 'dontInvert'});
          if (result) {
            setLive(false);
            handler.current(result.data);
            return;
          }
        }
        timer = window.setTimeout(scan, 180);
      }
      scan();
    }
    start().catch((failure: unknown) => {
      if (stopped) return;
      setError(failure instanceof DOMException ? 'Camera unavailable. Check permissions or try a QR photo.' : (failure as Error).message);
      setLive(false);
    });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      element.srcObject = null;
    };
  }, [live]);

  async function readPhoto(file: File) {
    setError('');
    try {
      const decode = await loadDecoder();
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d')!;
      try {
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      } finally {
        bitmap.close();
      }
      const result = decode(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, {inversionAttempts: 'attemptBoth'});
      if (!result) throw new Error();
      handler.current(result.data);
    } catch {
      setError('No QR code found. Try a closer, well-lit photo.');
    }
  }

  return <div className="fr-scanner">
    {live && <video ref={video} autoPlay muted playsInline aria-label="QR camera preview"/>}
    <div className="fr-scan-controls">
      <button type="button" onClick={() => {setError(''); setLive(!live);}}><Camera size={17}/>{live ? 'Stop camera' : 'Scan QR'}</button>
      <button type="button" onClick={() => {setLive(false); photo.current?.click();}}><ImageUp size={17}/>QR photo</button>
      <input ref={photo} type="file" accept="image/*" capture="environment" hidden onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void readPhoto(file);
      }}/>
    </div>
    {error && <p className="fr-error" role="alert">{error}</p>}
  </div>;
}
