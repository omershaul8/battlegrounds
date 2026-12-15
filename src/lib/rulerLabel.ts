import type { Ruler, RulerRule, Template } from '../types';
import { groundAt, heightDiffLabel, type ElevationMap } from './elevation';
import { pathDistanceFt, stepPathLimited } from './distance';
import { difficultCells } from './areaEffects';

/** What a square-to-square measurement needs to know (the DM's scenario, or what a player's screen got). */
export interface RulerWorld {
  elevation?: ElevationMap;
  templates: Template[];
  rulerRule: RulerRule;
  diagonalLimit: number | null;
  climbCost?: boolean;
}

/**
 * Square-to-square measuring on foot: ground height changes are climbed and difficult terrain costs double.
 * Returns the ruler with its label, or as it is when nothing changes the plain grid distance (the renderer works
 * that out).
 */
export function squareRuler(ruler: Ruler, w: RulerWorld): Ruler {
  const elev = w.elevation;
  const difficult = difficultCells(w.templates);
  const hasElev = !!elev && Object.keys(elev).length > 0;
  if (!hasElev && !difficult.size) return ruler;
  const route = [ruler.a, ...stepPathLimited(ruler.a, ruler.b, w.diagonalLimit)].map((c, i, all) => {
    const z = groundAt(elev, c);
    const climb = i > 0 ? Math.abs(z - groundAt(elev, all[i - 1])) : 0;
    return { ...c, z, ...(climb ? { climb } : {}), ...(i > 0 && difficult.has(`${c.x},${c.y}`) ? { difficult: true } : {}) };
  });
  const ft = pathDistanceFt(route, w.rulerRule, { climbing: w.climbCost !== false });
  const diff = hasElev ? heightDiffLabel(groundAt(elev, ruler.a), groundAt(elev, ruler.b)) : '';
  return { ...ruler, label: diff ? `${ft} ft (${diff})` : `${ft} ft` };
}
