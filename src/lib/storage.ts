import { del, get, set } from 'idb-keyval';
import { DEFAULT_DIAGONAL_LIMIT, DEFAULT_GRID, type GridConfig, type Scenario } from '../types';
import { newScenario } from './scenario';

const KEY = 'battlegrounds:scenario';
/** Page-1 format: a single map with its grid. */
const LEGACY_KEY = 'battlegrounds:current-map';

/** Fill in fields older saves may lack. */
export function normalizeScenario(s: Scenario): Scenario {
  return {
    ...s,
    grid: { ...DEFAULT_GRID, ...s.grid },
    tokens: s.tokens ?? [],
    templates: s.templates ?? [],
    rulerRule: s.rulerRule ?? '5-5-5',
    diagonalLimit: s.diagonalLimit === undefined ? DEFAULT_DIAGONAL_LIMIT : s.diagonalLimit,
  };
}

/** The single autosaved scenario of versions before campaigns (kept as a backup after migrating). */
export async function loadScenario(): Promise<Scenario | undefined> {
  const s = await get<Scenario>(KEY);
  if (s) return normalizeScenario(s);
  const legacy = await get<{ name: string; blob: Blob; grid: GridConfig }>(LEGACY_KEY);
  if (!legacy) return undefined;
  const migrated = newScenario(legacy.name, legacy.blob, { ...DEFAULT_GRID, ...legacy.grid });
  await set(KEY, migrated);
  await del(LEGACY_KEY);
  return migrated;
}

export async function saveScenario(s: Scenario): Promise<void> {
  await set(KEY, s);
}

export async function clearScenario(): Promise<void> {
  await del(KEY);
}
