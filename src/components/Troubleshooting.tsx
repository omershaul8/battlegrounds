import { useState } from 'react';
import { perfOn, togglePerf } from '../lib/perf';
import { liteOn, setLite } from '../lib/lite';

/** The troubleshooting switches: reduce visual effects, and the performance readout. */
export default function Troubleshooting({ idPrefix = '' }: { idPrefix?: string }) {
  const [lite, setLiteState] = useState(liteOn);
  return (
    <>
      <label className="check">
        <input type="checkbox" id={`${idPrefix}lite-toggle`} checked={lite} onChange={(e) => { setLite(e.target.checked); setLiteState(e.target.checked); }} />
        Reduce visual effects (no blur or animations; try this if moving the map is slow)
      </label>
      <label className="check">
        <input type="checkbox" id={`${idPrefix}perf-toggle`} checked={perfOn} onChange={togglePerf} />
        Show the performance readout (frame rate and drawing times, to find lag)
      </label>
    </>
  );
}
