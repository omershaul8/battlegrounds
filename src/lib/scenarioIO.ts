import type { LightLevel, Scenario } from '../types';
import { DEFAULT_DIAGONAL_LIMIT, DEFAULT_GRID, DEFAULT_PLAYERS } from '../types';

export interface ExportedScenario extends Omit<Scenario, 'map'> {
  app: 'battlegrounds';
  version: 1;
  map: { name: string; dataUrl: string };
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(url: string): Blob {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url);
  if (!m) throw new Error('The map image in this file is not a valid data URL.');
  const type = m[1] || 'application/octet-stream';
  if (!m[2]) return new Blob([decodeURIComponent(m[3])], { type });
  const bin = atob(m[3]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export function exportScenario(s: Scenario, mapDataUrl: string): string {
  const out: ExportedScenario = {
    app: 'battlegrounds',
    version: 1,
    name: s.name,
    map: { name: s.map.name, dataUrl: mapDataUrl },
    grid: s.grid,
    tokens: s.tokens,
    templates: s.templates,
    rulerRule: s.rulerRule,
    diagonalLimit: s.diagonalLimit,
    fog: s.fog,
    players: s.players,
    walls: s.walls,
    blockMovement: s.blockMovement,
    creaturesBlock: s.creaturesBlock,
    creatureRules: s.creatureRules,
    endInOccupied: s.endInOccupied,
    combat: s.combat,
    elevation: s.elevation,
    climbCost: s.climbCost,
    elevationMode: s.elevationMode,
    ambientLight: s.ambientLight,
    lightAreas: s.lightAreas,
    lights: s.lights,
  };
  return JSON.stringify(out);
}

export function parseScenario(text: string): Scenario {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const d = raw as Partial<ExportedScenario>;
  if (!d || d.app !== 'battlegrounds') throw new Error('This is not a Battlegrounds scenario file.');
  if ((d as { kind?: string }).kind === 'tokens') throw new Error('This is a token file — use Load tokens… in Settings › File.');
  if (d.version !== 1) throw new Error(`Unsupported scenario version: ${String(d.version)}.`);
  if (!d.map?.dataUrl) throw new Error('The scenario file has no map image.');
  return {
    name: d.name || 'Imported scenario',
    map: { name: d.map.name || 'map', blob: dataUrlToBlob(d.map.dataUrl) },
    grid: { ...DEFAULT_GRID, ...d.grid },
    tokens: Array.isArray(d.tokens) ? d.tokens : [],
    templates: Array.isArray(d.templates) ? d.templates : [],
    rulerRule: d.rulerRule === '5-10-5' ? '5-10-5' : '5-5-5',
    diagonalLimit:
      d.diagonalLimit === null ? null : typeof d.diagonalLimit === 'number' && d.diagonalLimit >= 0 ? Math.floor(d.diagonalLimit) : DEFAULT_DIAGONAL_LIMIT,
    fog:
      d.fog && Array.isArray(d.fog.revealed)
        ? {
            enabled: !!d.fog.enabled,
            revealed: d.fog.revealed.filter((k) => typeof k === 'string'),
            ...(d.fog.vision ? { vision: true } : {}),
            ...(Array.isArray(d.fog.explored) ? { explored: d.fog.explored.filter((k) => typeof k === 'string') } : {}),
          }
        : undefined,
    blockMovement: d.blockMovement === false ? false : undefined,
    creaturesBlock: d.creaturesBlock === false ? false : undefined,
    creatureRules: d.creatureRules === '2024' ? '2024' : undefined,
    endInOccupied: d.endInOccupied === true ? true : undefined,
    combat:
      d.combat && Array.isArray(d.combat.order)
        ? {
            round: Math.max(1, Math.floor(Number(d.combat.round) || 1)),
            turn: typeof d.combat.turn === 'string' ? d.combat.turn : null,
            order: d.combat.order
              .filter((e) => e && typeof e.tokenId === 'string')
              .map((e) => ({ tokenId: e.tokenId, value: typeof e.value === 'number' ? e.value : null, ...(e.roll ? { roll: String(e.roll) } : {}) })),
          }
        : undefined,
    walls: Array.isArray(d.walls)
      ? d.walls.filter((w) => w && typeof w.a?.x === 'number' && typeof w.a?.y === 'number' && typeof w.b?.x === 'number' && typeof w.b?.y === 'number')
      : undefined,
    players: d.players ? { ...DEFAULT_PLAYERS, ...d.players } : undefined,
    elevation: parseElevation(d.elevation),
    climbCost: d.climbCost === false ? false : undefined,
    elevationMode: d.elevationMode === 'relative' ? 'relative' : undefined,
    ambientLight: d.ambientLight === 'dim' || d.ambientLight === 'dark' ? d.ambientLight : undefined,
    lightAreas: parseLightAreas(d.lightAreas),
    lights: Array.isArray(d.lights)
      ? d.lights.filter((l) => l && typeof l.x === 'number' && typeof l.y === 'number' && typeof l.bright === 'number' && typeof l.dim === 'number')
      : undefined,
  };
}

function parseElevation(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (/^-?\d+,-?\d+$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v !== 0) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

const LEVELS = new Set(['bright', 'dim', 'dark', 'magic']);
function parseLightAreas(raw: unknown): Record<string, LightLevel> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, LightLevel> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (/^-?\d+,-?\d+$/.test(k) && typeof v === 'string' && LEVELS.has(v)) out[k] = v as LightLevel;
  }
  return Object.keys(out).length ? out : undefined;
}
