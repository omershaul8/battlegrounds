export interface GridConfig {
  /** Pixels (in map-image space) per 5 ft square. */
  cellSize: number;
  offsetX: number;
  offsetY: number;
  visible: boolean;
  opacity: number;
  color: string;
}

export interface View {
  /** Screen position of the image origin. */
  x: number;
  y: number;
  /** Screen pixels per image pixel. */
  scale: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Integer grid square coordinates. Square (x, y) spans grid units [x, x+1) × [y, y+1). */
export interface Cell {
  x: number;
  y: number;
}

/**
 * A square on a token's trail. `z` is the token's absolute height there (ground + elevation, feet);
 * `over` is how many feet it climbed to get over a low wall on the step into this square.
 */
export interface TrailPoint extends Cell {
  z?: number;
  over?: number;
  /** Feet climbed up or down on foot (ground height change) on the step into this square. */
  climb?: number;
  /** The step into this square entered difficult terrain (costs double). */
  difficult?: boolean;
}

/** How lit a square is. `magic` = magical darkness (no light, no darkvision). */
export type LightLevel = 'bright' | 'dim' | 'dark' | 'magic';

/** A light source: bright light out to `bright` ft, then dim light for `dim` ft more. */
export interface LightSpec {
  /** Catalog id (see LIGHT_PRESETS), or "custom". */
  preset: string;
  bright: number;
  dim: number;
  /** Cone lights (bullseye lantern): direction in degrees, 0 = east, 90 = south. */
  angle?: number;
}

/** A light placed on the map, at the centre of square (x, y). */
export interface MapLight extends LightSpec {
  id: string;
  x: number;
  y: number;
  on: boolean;
  name?: string;
  /** A party member has stood in its light: the players screen draws its glow from then on. */
  entered?: boolean;
}

export type RulerRule = '5-5-5' | '5-10-5';

/** Footprint in squares: 1 = Tiny/Small/Medium, 2 = Large, 3 = Huge, 4 = Gargantuan. */
export type TokenSize = 1 | 2 | 3 | 4;

/** 5e size category. Tiny, Small and Medium take one square. */
export type CreatureSize = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';

/** Whose side a token is on: decides who can move through whom. */
export type TokenSide = 'party' | 'ally' | 'enemy' | 'neutral' | 'summon' | 'object';

export interface Token {
  id: string;
  name: string;
  /** Short text drawn on the token (1–3 chars). Empty means use initials. */
  label: string;
  color: string;
  /** Optional portrait as a data URL. Takes precedence over `icon`. */
  image?: string;
  /** Optional creature silhouette id from TOKEN_ICONS. */
  icon?: string;
  /** Active status conditions, in the order they were added. */
  conditions?: TokenCondition[];
  /** DM-only: not shown on the players screen. */
  hidden?: boolean;
  /** Name the players see instead of `name`. Empty means the real name. */
  playerName?: string;
  /** Players don't see this token's conditions. */
  secretConditions?: boolean;
  /** Added to d20 when rolling initiative. */
  initBonus?: number;
  /** A player character. Absent on older tokens: then Party-blue tokens count as party. */
  party?: boolean;
  /** Has appeared on the players screen at least once (split mode), so players know it by name. */
  discovered?: boolean;
  /** Reveals fog from this token's point of view (split/remote mode). rangeFt null = unlimited. */
  vision?: { on: boolean; rangeFt: number | null };
  /** Feet above the ground it stands on (flying, climbing). Absent = 0. */
  elevation?: number;
  /** Has a climb speed (or the DM waives climbing): climbing costs no extra movement. */
  climbSpeed?: boolean;
  /** Walking (or flying) speed in feet per turn. Set = its movement range is shown on its turn. */
  speed?: number;
  /** A light the creature carries (torch, lantern, Light spell…). */
  light?: LightSpec;
  /** Special senses, ranges in feet. magicSight = Devil's Sight / Truesight (sees in magical darkness). */
  senses?: { darkvision?: number; blindsight?: number; magicSight?: number };
  size: TokenSize;
  /** Size category; absent = from `size` (1 Medium, 2 Large, 3 Huge, 4 Gargantuan). */
  creatureSize?: CreatureSize;
  /** Side; absent = from the colour (palette colours), else neutral. */
  side?: TokenSide;
  /** Can move through the space of any creature larger than itself (Halfling Nimbleness and the like). */
  nimble?: boolean;
  /** Top-left square of the footprint. */
  x: number;
  y: number;
  /** Where the token stood when the current turn started. */
  start: Cell;
  /** Top-left positions visited this turn, starting with `start`. */
  trail: TrailPoint[];
}

/**
 * A condition on a token. `id` is a catalog id (see CONDITIONS) or starts with "custom:".
 * `level` is used by Exhaustion (1–6); `name` and `color` by custom conditions.
 */
export interface TokenCondition {
  id: string;
  /** Rounds left; counts down at the start of this creature's turns. Absent = until removed. */
  rounds?: number;
  level?: number;
  name?: string;
  color?: string;
}

export type TemplateKind = 'circle' | 'cone' | 'line' | 'cube';

export interface Template {
  id: string;
  kind: TemplateKind;
  /** Origin in grid units, snapped to half squares. */
  origin: Point;
  sizeFt: number;
  /** Direction in degrees, 0 = east, 90 = south (screen coordinates). */
  angle: number;
  color: string;
  /** DM-only: not shown on the players screen. */
  hidden?: boolean;
  /** Spell or effect name shown on the map, e.g. "Spike Growth". */
  name?: string;
  /** Token whose turn counts the effects' durations down. Absent = they count by round. */
  caster?: string;
  /** Durations count down at the start (default) or end of the caster's turn (or of the round, without a caster). */
  tick?: 'start' | 'end';
  damage?: AreaDamage;
  movement?: AreaMovement;
}

export const DAMAGE_TYPES = [
  'acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder',
] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

/** Damage a creature takes from the area (rolled by the DM; there is no HP tracking). */
export interface AreaDamage {
  dice: string;
  type: DamageType;
  /** Rounds left; absent = until removed. */
  rounds?: number;
}

/** Difficult terrain (every foot costs 1 extra) or a speed reduction note such as "−10 ft" or "halved". */
export interface AreaMovement {
  kind: 'difficult' | 'speed';
  note?: string;
  /** Rounds left; absent = until removed. */
  rounds?: number;
}

export interface Scenario {
  name: string;
  map: { name: string; blob: Blob };
  grid: GridConfig;
  tokens: Token[];
  templates: Template[];
  rulerRule: RulerRule;
  /** Diagonal steps a token may take per turn; further diagonals are walked as L-shapes. null = no limit. */
  diagonalLimit: number | null;
  /** Fog of war for the players screen. Absent means off. */
  fog?: FogState;
  /** Walls and doors that block token vision. */
  walls?: Wall[];
  /** Ground height in feet per square ("x,y"); only non-zero squares are stored. Negative = pit. */
  elevation?: Record<string, number>;
  /**
   * Climbing costs extra movement (PHB: 1 extra foot per foot): walking up or down ground heights and over low
   * walls, except for creatures with a climb speed. Absent = on.
   */
  climbCost?: boolean;
  /** Light everywhere that isn't painted or lit. Absent = bright (daylight). */
  ambientLight?: 'bright' | 'dim' | 'dark';
  /** Painted light levels per square ("x,y"); they replace the ambient level there. */
  lightAreas?: Record<string, LightLevel>;
  /** Light sources placed on the map. */
  lights?: MapLight[];
  /** How token heights are shown and typed: above the ground under them, or absolute. Absent = absolute. */
  elevationMode?: 'absolute' | 'relative';
  /** Walls and closed doors stop tokens being dragged through them (split/remote mode). Absent means on. */
  blockMovement?: boolean;
  /** Other creatures stop or slow movement (dragging and the movement range). Absent means on. */
  creaturesBlock?: boolean;
  /** Which rules for moving through creatures' spaces. Absent = 2014. */
  creatureRules?: '2014' | '2024';
  /** A creature may end its move in another creature's space. Absent = no (the rules). */
  endInOccupied?: boolean;
  /** Initiative order while a combat is running. Absent = no combat. */
  combat?: Combat;
  /** What the players screen shows. Absent means DEFAULT_PLAYERS. */
  players?: PlayersSettings;
}

export interface CombatEntry {
  tokenId: string;
  /** Initiative result; null until rolled or typed in. */
  value: number | null;
  /** Dice breakdown when rolled in the app, e.g. "1d20 + 2 = [14] + 2". */
  roll?: string;
}

export interface Combat {
  round: number;
  /** Token whose turn it is; null before the first turn. */
  turn: string | null;
  /** Turn sequence. */
  order: CombatEntry[];
}

export interface FogState {
  enabled: boolean;
  /** Squares the DM revealed by hand, as "x,y" keys. Always fully visible. */
  revealed: string[];
  /** Reveal by what tokens with vision can see. */
  vision?: boolean;
  /** Squares seen by token vision at some point; shown dimmed when not currently seen. */
  explored?: string[];
  /** Remote play with private views: squares each player's token has seen (token id → keys). */
  exploredBy?: Record<string, string[]>;
}

/** A wall segment in grid units (corners at whole or half squares). Doors block only while closed. */
export interface Wall {
  id: string;
  a: Point;
  b: Point;
  door?: boolean;
  open?: boolean;
  /** Feet above the ground it stands on. Absent = full height (blocks everything). */
  height?: number;
}

export interface PlayersSettings {
  /** The players screen shows what the DM is looking at. */
  followDm: boolean;
  shareRuler: boolean;
  shareTrails: boolean;
  /** Show painted elevation on the players screen. Absent = true. */
  showElevation?: boolean;
  /** Show the active creature's movement range on the players screen. Absent = true. */
  showReach?: boolean;
  /** Remote play: the tokens each player moves, by player name (trimmed, lower case) → token ids (older saves: one id). */
  assign?: Record<string, string | string[]>;
  /** Remote play: players may drag their own token. Absent = true. */
  playersMove?: boolean;
  /** Remote play with token vision: each player sees only what their own character sees. Absent = true. */
  privateView?: boolean;
  /** With privateView: players always see where the other party members are. Absent = false (only while seen). */
  showAllies?: boolean;
  /** Remote play: players may show their measurements to everyone. Absent = true. */
  playerRulers?: boolean;
}

export const DEFAULT_PLAYERS: PlayersSettings = { followDm: true, shareRuler: true, shareTrails: true };

/** Part of the map shown on a screen, in map-image pixels. */
export interface Camera {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface Ruler {
  a: Cell;
  b: Cell;
  /** Token-to-token measuring: the two tokens. */
  from?: string;
  to?: string;
  /** Distance text worked out by the DM screen (includes height). */
  label?: string;
  /** Cover text (DM only; not sent to players). */
  cover?: string;
}

export const DEFAULT_DIAGONAL_LIMIT = 1;

export const DEFAULT_GRID: GridConfig = {
  cellSize: 50,
  offsetX: 0,
  offsetY: 0,
  visible: true,
  opacity: 0.6,
  color: '#ff3b3b',
};
