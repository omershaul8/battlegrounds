import { useRef, useState } from 'react';

interface Props {
  onFile: (file: File) => void;
}

const ACCEPT = ['image/png', 'image/jpeg', 'image/webp'];

export default function MapUploader({ onFile }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');

  const handle = (file?: File) => {
    if (!file) return;
    if (!ACCEPT.includes(file.type)) {
      setError('Please choose a PNG, JPG or WebP image.');
      return;
    }
    setError('');
    onFile(file);
  };

  return (
    <div
      className={`drop${over ? ' over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); handle(e.dataTransfer.files[0]); }}
    >
      <div>
        <p>Drag &amp; drop a battle map here</p>
        <button className="primary" onClick={() => input.current?.click()}>Choose image…</button>
        <input
          ref={input}
          type="file"
          accept={ACCEPT.join(',')}
          hidden
          data-testid="file-input"
          onChange={(e) => handle(e.target.files?.[0])}
        />
        {error && <p role="alert" style={{ color: '#ff7b7b' }}>{error}</p>}
      </div>
    </div>
  );
}
