import { useEffect, useState } from 'react';
import { onMapReady } from '../lib/draw';

/** A number that changes when a smaller copy of a big map is ready, so map canvases redraw with it. */
export function useMapReady(): number {
  const [n, setN] = useState(0);
  useEffect(() => onMapReady(() => setN((x) => x + 1)), []);
  return n;
}
