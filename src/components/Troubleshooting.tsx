import { perfOn, togglePerf } from '../lib/perf';
import { liteOn, setLite } from '../lib/lite';

/** The troubleshooting switches: reduce visual effects, and the performance readout. */
export default function Troubleshooting({ idPrefix = '' }: { idPrefix?: string }) {
  return (
    <>
      <label className="check">
        <input type="checkbox" id={`${idPrefix}lite-toggle`} checked={liteOn()} onChange={(e) => setLite(e.target.checked)} />
        Light mode for computers without graphics acceleration (no blur or animations, lighter map drawing; on
        automatically when the browser draws without a graphics card; the page reloads)
      </label>
      <label className="check">
        <input type="checkbox" id={`${idPrefix}perf-toggle`} checked={perfOn} onChange={togglePerf} />
        Show the performance readout (frame rate and drawing times, to find lag)
      </label>
    </>
  );
}
