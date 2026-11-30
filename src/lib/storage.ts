import { get, set, del } from 'idb-keyval';
import type { GridConfig } from '../types';

const KEY = 'battlegrounds:current-map';

export interface SavedMap {
  name: string;
  blob: Blob;
  grid: GridConfig;
}

export async function saveMap(m: SavedMap): Promise<void> {
  await set(KEY, m);
}

export async function loadMap(): Promise<SavedMap | undefined> {
  return get<SavedMap>(KEY);
}

export async function clearMap(): Promise<void> {
  await del(KEY);
}
