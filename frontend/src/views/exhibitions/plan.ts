// An exhibition plan (backend 270/271, owner 2026-12-12): the floor plan in metres and what is placed in it. Plain JSON,
// saved whole (routes/site-exhibitions.js checks the same shape). Plan coordinates: x to the right, y downwards (as
// drawn); in 3D x stays x, y becomes z and the height is y. Also here, without three.js: the checks (spacing, walls,
// doors, light, sun), the light estimate in lux, the sun's direction, rooms on either side of a wall, the visitors' route
// and how a vitrine's contents are laid out — the panel, the floor plan, the print-out and the 3D view share them.
import type { Artwork } from '../../types';
import { stairShape, STAIR_WIDTH, toPlan, type StairShape, type StairStyle } from './stairs';

export interface Pt { x: number; y: number }
/** A wall from a to b, t thick; `color` paints its side 1 — to the right of a → b as drawn (the inside of a room drawn
 *  clockwise) —, `color2` its side −1; `free` = a free-standing wall; `rail` = a picture rail (works hang on wires). */
export interface Wall { id: string; a: Pt; b: Pt; t: number; h?: number; color?: string; color2?: string; free?: boolean; rail?: boolean; /** the floor it stands on (a Level's id; absent: the ground floor) */ floor?: string }
/** A door, an opening or a window in a wall: centred `at` metres from the wall's start; a window starts at its sill. */
export interface Opening { id: string; wall: string; at: number; w: number; h: number; kind: 'door' | 'opening' | 'window'; sill?: number }
/** A room's name where it is written; `h` = its own ceiling height (else the plan's). */
export interface Room { id: string; name: string; x: number; y: number; h?: number; floor?: string }
/** What the label and the checklist need of a work (kept from the database when it was placed). */
export interface EntryMeta { artist?: string; date?: string; medium?: string; dims?: string; lender?: string; inv?: string }
/** How sensitive to light: high = works on paper, textiles, photographs (50 lux); medium = paintings (200); low = stone, metal, ceramics (300). */
export type Sensitivity = 'high' | 'medium' | 'low';
/** What a placed entry keeps of the database (shown without asking the API again). */
export interface PlanEntry {
  ref: string; title: string; subtitle?: string | null; image?: string | null; url?: string | null;
  meta?: EntryMeta; size?: { w: number; h: number; d: number; guessed?: boolean }; sens?: Sensitivity;
}
export type FrameStyle = 'none' | 'black' | 'gold' | 'wood' | 'white' | 'silver';
/** A work's frame: its style and width, a passe-partout (mount) `mat` metres wide in `matColor`. */
export interface Frame { style: FrameStyle; w: number; mat?: number; matColor?: string }
/** On a wall: a work, a room text or a label — on side 1 or −1 (see Wall), centred `at` metres along, `y` metres high. */
export interface WallItem {
  id: string; kind: 'work' | 'text' | 'label'; wall: string; side: 1 | -1; at: number; y: number; w: number; h: number;
  entry?: PlanEntry | null; title?: string; text?: string; spot?: boolean; color?: string;
  /** a work: its size wasn't recorded (shown at a guess, marked) */
  guessed?: boolean;
  frame?: Frame; sens?: Sensitivity;
  /** the spotlight's light on it in lux (else as much as its sensitivity allows) */
  lux?: number;
  /** a room text written from the records (roomTextDraft), not yet read and checked by a person */
  draft?: boolean;
  /** a text panel's or a label's lettering (owner 2026-12-15): its colour (else dark on a light panel, white on a dark
   *  one — `inkOn`), its size (× the usual; else as large as fits, `FIT_STEPS`) and its alignment */
  ink?: string; size?: number; align?: 'left' | 'center';
}
/** On the floor: a plinth (with a work on it), a vitrine (with entries inside), a bench, a barrier (a rope between
 *  posts, `w` long), a skylight in the ceiling (w × d), a ceiling light (w across, hanging `h` below the ceiling, `power`
 *  times a room's own lamp) or a visitor (h tall) — centred at x, y, turned `rot` degrees. */
export interface FloorItem {
  id: string; kind: 'plinth' | 'vitrine' | 'bench' | 'barrier' | 'skylight' | 'light' | 'visitor' | 'stair'; x: number; y: number; rot?: number; w: number; d: number; h: number;
  /** the floor it stands on (a Level's id; absent: the ground floor) */
  floor?: string;
  /** a stair (owner 2026-12-14): its kind, its clear width, mirrored — its footprint (w × d) and the height it climbs
   *  (h, to the floor above) follow from them and the floors (fitStairs) */
  stair?: StairStyle; flight?: number; flip?: boolean;
  entry?: PlanEntry | null; work?: { w: number; h: number; d: number; guessed?: boolean } | null; entries?: PlanEntry[];
  title?: string; text?: string; spot?: boolean; color?: string; sens?: Sensitivity; lux?: number;
  /** a visitor: an adult (the default), a child or someone in a wheelchair */
  who?: Who;
  /** a ceiling light: its brightness as a share of a room's own lamp (1 when absent) */
  power?: number;
}
/** in the ceiling, not on the floor: skylights and lights — nothing to walk round or stand in */
export const onCeiling = (it: Item) => it.kind === 'skylight' || it.kind === 'light';
/** at most this many lamps light the rooms (each costs every surface in 3D): the rest are left dark and said so */
export const MAX_LAMPS = 16;
export type Item = WallItem | FloorItem;
/** The light: overall brightness 0–3, warmth in kelvin, daylight through the windows 0–3 at an hour, spotlights 0–3. */
export interface Light { ambient?: number; kelvin?: number; daylight?: number; hour?: number; spots?: number }
export type Outside = 'park' | 'city' | 'court' | 'sky';
export interface Plan {
  v: 1; wallHeight: number; light?: Light; floorColor?: string; ceilingColor?: string; /** every wall side not painted on its own */ wallColor?: string;
  /** the least space between two works on a wall (m) */
  gap?: number;
  /** the least clear width between two walls for visitors (m), and how long a stretch may be narrower — a passage
   *  between two rooms, the end of a free wall (m) */
  passage?: number; narrow?: number;
  /** the rooms in the visitors' order (room ids; rooms not in it follow in the plan's order) */
  route?: string[]; showRoute?: boolean;
  /** what the windows look out on */
  outside?: Outside;
  /** a floor plan image under the drawing, to trace over (backend 272): its top left corner and size in metres, how
   *  faint, and which upload (`v`; the image itself from GET /site/exhibitions/:id/underlay) */
  underlay?: Underlay | null;
  /** opening hours (from, to) and days open a year — for the light a work gets in a year */
  open?: [number, number]; days?: number;
  /** the roof's thickness above the ceilings (m) — and of the floors between storeys */
  roof?: number;
  /** the floors above the ground floor, from the lowest up */
  floors?: Level[];
  walls: Wall[]; openings: Opening[]; rooms: Room[]; items: Item[];
}

export interface Underlay { x: number; y: number; w: number; h: number; opacity?: number; v: string }
/** a floor above the ground floor (owner 2026-12-14: "add floors connected with stairs"): its name and its rooms'
 *  height (else the plan's wallHeight); the ground floor is the plan itself, id '' */
export interface Level { id: string; name: string; h?: number }
/** exhibition rooms are high: 5 m unless set otherwise (owner 2026-12-12) */
export const EMPTY: Plan = { v: 1, wallHeight: 5, walls: [], openings: [], rooms: [], items: [] };
export const LIGHT: Required<Light> = { ambient: 1, kelvin: 3500, daylight: 1, hour: 14, spots: 1 };
export const WALL_COLOR = '#f4f2ee';
export const FLOOR_COLOR = '#9a8f80';
export const CEILING_COLOR = '#fbfbfa';
/** an angle in whole degrees from 0 to 359 (owner 2026-12-12: 360° is 0°, 400° is 40°, −30° is 330°) */
export const turnOf = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;
/** a wall side's colour: its own, else the plan's colour for walls */
export const wallColour = (p: Plan, w?: Wall, side: 1 | -1 = 1) => (w ? (side === 1 ? w.color : w.color2) : undefined) ?? p.wallColor ?? WALL_COLOR;
export const GAP = 0.6;
/** the least clear width between walls: 1.8 m lets two wheelchairs or a wheelchair and a group pass (SIA 500 asks
 *  1.2 m for a corridor, 1.8 m where wheelchairs pass); narrower is fine for up to 2 m — a passage, a doorway */
export const PASSAGE = 1.8;
export const NARROW = 2;
/** a gap narrower than this between two objects is no way through */
const GAP_PASS = 0.6;
/** museum practice: a picture's centre at about 1.55 m */
export const CENTRE_HEIGHT = 1.55;
export const OPENING_SIZE: Record<Opening['kind'], { w: number; h: number; sill?: number }> = {
  door: { w: 1.2, h: 2.4 }, opening: { w: 2.4, h: 3.2 }, window: { w: 1.4, h: 1.8, sill: 0.9 },
};
export const FRAME_COLOR: Record<FrameStyle, string> = { none: '#000000', black: '#1f1d1b', gold: '#b8913f', wood: '#7d5232', white: '#f2f0ea', silver: '#a9adb1' };
export const FRAME_NAME: Record<FrameStyle, string> = { none: 'No frame', black: 'Black', gold: 'Gold', wood: 'Wood', white: 'White', silver: 'Silver' };
/** the most light a work should get (lux) by how sensitive it is — CIE 157:2004 / museum practice */
export const LUX: Record<Sensitivity, number> = { high: 50, medium: 200, low: 300 };
export const SENS_NAME: Record<Sensitivity, string> = {
  high: 'Very sensitive — works on paper, textiles, photographs (≤ 50 lux)',
  medium: 'Sensitive — paintings in oil, tempera, on wood (≤ 200 lux)',
  low: 'Little sensitive — stone, metal, ceramics, glass (≤ 300 lux)',
};
/** the 3D view's light units per lux (spotlights in candela, decay 2: E = I·cos θ / d²) */
export const LUX_K = 0.04;
/** a room's ceiling lamp: intensity per metre of room height and per unit of Brightness; its decay */
export const LAMP = 2.8; export const LAMP_DECAY = 1.6;   // 5 until the bounced light came in (2026-12-12): the same room light in all, shared out more evenly
export const VISITOR_COLORS = ['#3c4a63', '#7a2e2a', '#2f4a3a', '#8a7a62', '#1f1d1b', '#c9a96e', '#5d7a64', '#4f6d8f', '#b05a3c', '#6b5b7b'];

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const isWallItem = (it: Item): it is WallItem => it.kind === 'work' || it.kind === 'text' || it.kind === 'label';

// ---- geometry ------------------------------------------------------------------------------------------------
export const len = (w: Wall) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
/** the wall's direction (unit) and the normal of its side 1 (to the right of a → b as drawn, y pointing down) */
export function frame(w: Wall): { ux: number; uy: number; nx: number; ny: number; l: number } {
  const l = len(w) || 1e-9;
  const ux = (w.b.x - w.a.x) / l; const uy = (w.b.y - w.a.y) / l;
  return { ux, uy, nx: -uy, ny: ux, l };
}
/** the point `at` metres along the wall, `off` metres out on side `side` */
export function along(w: Wall, at: number, side: 1 | -1 = 1, off = 0): Pt {
  const f = frame(w);
  return { x: w.a.x + f.ux * at + f.nx * side * off, y: w.a.y + f.uy * at + f.ny * side * off };
}
/** where a point lies against a wall: metres along it, distance from its centre line, and on which side */
export function project(w: Wall, p: Pt): { at: number; dist: number; side: 1 | -1 } {
  const f = frame(w);
  const dx = p.x - w.a.x; const dy = p.y - w.a.y;
  const at = dx * f.ux + dy * f.uy;
  const off = dx * f.nx + dy * f.ny;
  return { at, dist: Math.abs(off) + Math.max(0, -at, at - f.l), side: off >= 0 ? 1 : -1 };
}
export const snap = (v: number, step = 0.1) => Math.round(v / step) * step;
export const bounds = (p: Plan) => {
  const xs = p.walls.flatMap((w) => [w.a.x, w.b.x]); const ys = p.walls.flatMap((w) => [w.a.y, w.b.y]);
  return xs.length ? { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } : { x0: 0, y0: 0, x1: 10, y1: 8 };
};
/** do the segments ab and cd cross (touching ends don't count) */
export function crosses(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a); const d2 = o(c, d, b); const d3 = o(a, b, c); const d4 = o(a, b, d);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}
/** can one see from a to b without a wall in between (doors and openings let one through when `doors`) */
function clear(p: Plan, a: Pt, b: Pt, doors = false): boolean {
  for (const w of p.walls) {
    if (!crosses(a, b, w.a, w.b)) continue;
    if (doors) {
      // where the line crosses the wall: through a door or an opening is clear
      // where the line meets the wall's line: (a + t·(b − a) − w.a) · n = 0
      const f = frame(w); const den = (b.x - a.x) * f.nx + (b.y - a.y) * f.ny;
      if (Math.abs(den) > 1e-9) {
        const t = ((w.a.x - a.x) * f.nx + (w.a.y - a.y) * f.ny) / den;
        const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const at = (q.x - w.a.x) * f.ux + (q.y - w.a.y) * f.uy;
        if (p.openings.some((o) => o.wall === w.id && o.kind !== 'window' && Math.abs(at - o.at) < o.w / 2)) continue;
      }
    }
    return false;
  }
  return true;
}
/** the room a point lies in: the nearest room name one can see from it without crossing a wall */
export function roomAt(p: Plan, q: Pt): Room | null {
  const rs = [...p.rooms].sort((a, b) => Math.hypot(a.x - q.x, a.y - q.y) - Math.hypot(b.x - q.x, b.y - q.y));
  return rs.find((r) => clear(p, q, r)) ?? null;
}
/** the room on one side of a wall (at a point along it), or null (outside) */
export function sideRoom(p: Plan, w: Wall, side: 1 | -1, at = len(w) / 2): Room | null {
  return roomAt(p, along(w, at, side, w.t / 2 + 0.3));
}
export const roomHeight = (p: Plan, r: Room | null) => r?.h ?? p.wallHeight;
/** a wall's height: its own, else the higher of the rooms on its two sides, else the plan's */
export function wallHeight(p: Plan, w: Wall): number {
  if (w.h) return w.h;
  if (!p.rooms.some((r) => r.h)) return p.wallHeight;
  const rs = [sideRoom(p, w, 1), sideRoom(p, w, -1)].filter((r): r is Room => !!r);
  return rs.length ? Math.max(...rs.map((r) => roomHeight(p, r))) : p.wallHeight;
}
/** the ceilings: one over everything, or (rooms with their own height) one per room over the walls around it */
export function ceilings(p: Plan): { x0: number; y0: number; x1: number; y1: number; h: number }[] {
  if (!p.walls.length) return [];
  const b = bounds(p);
  if (!p.rooms.some((r) => r.h)) return [{ x0: b.x0 - 0.3, y0: b.y0 - 0.3, x1: b.x1 + 0.3, y1: b.y1 + 0.3, h: p.wallHeight }];
  return p.rooms.flatMap((r) => {
    const ws = p.walls.filter((w) => !w.free && [1, -1].some((s) => sideRoom(p, w, s as 1 | -1)?.id === r.id));
    if (!ws.length) return [];
    const xs = ws.flatMap((w) => [w.a.x, w.b.x]); const ys = ws.flatMap((w) => [w.a.y, w.b.y]);
    return [{ x0: Math.min(...xs) - 0.1, y0: Math.min(...ys) - 0.1, x1: Math.max(...xs) + 0.1, y1: Math.max(...ys) + 0.1, h: roomHeight(p, r) }];
  });
}
/** the roof (owner 2026-12-12: "give the roof a height as well"): this thick above the ceilings unless the plan says */
export const ROOF = 0.4;
const ROOF_CELL = 0.25;
const roofMemo = new Map<string, RoofPart[]>();   // by holes + walls, rooms, height, skylights: one per floor
export interface RoofPart {
  x0: number; y0: number; x1: number; y1: number; h: number;
  /** where its left and right ends lie at y0 and at y1 when they follow a slanted wall (owner 2026-12-13: the roof over
   *  walls at an angle stepped like stairs) — absent: x0 / x1 straight down */
  l?: [number, number]; r?: [number, number];
}
/** a roof part's outline: at y0 from left to right, then back along y1 */
export function partCorners(c: RoofPart): Pt[] {
  const l = c.l ?? [c.x0, c.x0]; const r = c.r ?? [c.x1, c.x1];
  return [{ x: l[0], y: c.y0 }, { x: r[0], y: c.y0 }, { x: r[1], y: c.y1 }, { x: l[1], y: c.y1 }];
}
/** the building's footprint as rectangles, each with its ceiling height — over the rooms only (an L-shaped plan has no
 *  roof over its empty corner), with the skylights left open. A point is under the roof when walls (not free-standing
 *  ones) lie on both sides of it across and along: rows of 25 cm give the width exactly (to the walls' outer faces),
 *  columns of cells exclude a courtyard open on one side. Kept while walls, rooms and skylights stay the same. */
export function roofParts(p: Plan, holes = true): RoofPart[] {   // holes: the skylights left open (not for the floor)
  const outer = p.walls.filter((w) => !w.free && len(w) > 0.01);
  if (!outer.length) return [];
  const sky = holes ? p.items.filter((x): x is FloorItem => x.kind === 'skylight') : [];
  const key = JSON.stringify([outer.map((w) => [w.a, w.b, w.t]), p.rooms.map((r) => [r.x, r.y, r.h]), p.wallHeight, sky.map((x) => [x.x, x.y, x.w, x.d, x.rot])]);
  const mk = `${holes ? 1 : 0}${key}`; const was = roofMemo.get(mk); if (was) return was;
  const b = bounds(p); const ceil = ceilings(p);
  // where a horizontal (or vertical) line at v crosses the walls: the outermost crossings, widened to the walls' faces
  const span = (v: number, horiz: boolean): [number, number] | null => {
    let lo = Infinity; let hi = -Infinity;
    for (const w of outer) {
      const [a0, a1, b0, b1] = horiz ? [w.a.y, w.b.y, w.a.x, w.b.x] : [w.a.x, w.b.x, w.a.y, w.b.y];
      if ((a0 - v) * (a1 - v) > 0 || a0 === a1) {
        // along the line: its ends count when it lies on it
        if (Math.abs(a0 - v) <= w.t / 2 && Math.abs(a1 - v) <= w.t / 2) { lo = Math.min(lo, b0, b1); hi = Math.max(hi, b0, b1); }
        continue;
      }
      const u = b0 + ((v - a0) / (a1 - a0)) * (b1 - b0);
      // half its thickness out, measured across the line (a slanted wall is wider along it)
      const ang = Math.abs(a1 - a0) / Math.hypot(a1 - a0, b1 - b0); const half = w.t / 2 / Math.max(0.05, ang);   // 0.2 until 2026-12-13: a shallow wall's roof stopped short of its outer face
      lo = Math.min(lo, u - half); hi = Math.max(hi, u + half);
    }
    return hi - lo > 0.05 ? [lo, hi] : null;
  };
  const nx = Math.ceil((b.x1 - b.x0 + 0.6) / ROOF_CELL); const ny = Math.ceil((b.y1 - b.y0 + 0.6) / ROOF_CELL);
  const X0 = b.x0 - 0.3; const Y0 = b.y0 - 0.3;
  const cols = Array.from({ length: nx }, (_, i) => span(X0 + (i + 0.5) * ROOF_CELL, false));
  const height = (q: Pt) => (ceil.length === 1 ? ceil[0].h : Math.max(p.wallHeight * 0, ...ceil.filter((c) => q.x >= c.x0 && q.x <= c.x1 && q.y >= c.y0 && q.y <= c.y1).map((c) => c.h)) || p.wallHeight);
  const underSky = (q: Pt) => sky.some((k) => pointInPoly(q, corners(k)));
  // runs per row: [x0, x1, h]
  type Run = { x0: number; x1: number; h: number; l?: [number, number]; r?: [number, number] };
  const rows: { y0: number; y1: number; runs: Run[] }[] = [];
  for (let j = 0; j < ny; j++) {
    const y = Y0 + (j + 0.5) * ROOF_CELL; const row = span(y, true);
    const runs: Run[] = [];
    if (row) {
      let cur: Run | null = null;
      for (let i = 0; i < nx; i++) {
        const x = X0 + (i + 0.5) * ROOF_CELL; const c = cols[i];
        const inside = x > row[0] && x < row[1] && !!c && y > c[0] && y < c[1] && !underSky({ x, y });
        const h = inside ? height({ x, y }) : 0;
        const cx0 = Math.max(row[0], X0 + i * ROOF_CELL); const cx1 = Math.min(row[1], X0 + (i + 1) * ROOF_CELL);
        if (inside && cur && cur.h === h) cur.x1 = cx1;
        else { if (cur) runs.push(cur); cur = inside ? { x0: cx0, x1: cx1, h } : null; }
      }
      if (cur) runs.push(cur);
      // the row's first and last runs reach the walls' outer faces exactly
      if (runs.length) {
        // … and follow them across the row: where the walls cross its top and bottom edges (a slanted wall: no steps)
        // (sampled just inside the edges, then carried on along the line to the edges themselves — so the next row
        // starts exactly where this one ends and the two join into one part)
        const e = 1e-3; const sTop = span(Y0 + j * ROOF_CELL + e, true); const sBot = span(Y0 + (j + 1) * ROOF_CELL - e, true);
        const out = (a: number, b: number) => [a - ((b - a) * e) / (ROOF_CELL - 2 * e), b + ((b - a) * e) / (ROOF_CELL - 2 * e)].map((v) => Math.round(v * 1e6) / 1e6);
        const [tl, bl] = sTop && sBot ? out(sTop[0], sBot[0]) : [row[0], row[0]]; const [tr, br] = sTop && sBot ? out(sTop[1], sBot[1]) : [row[1], row[1]];
        const top: [number, number] = [tl, tr]; const bot: [number, number] = [bl, br];
        const f = runs[0]; const l = runs[runs.length - 1];
        if (f.x0 - row[0] < ROOF_CELL) { f.x0 = row[0]; if (top[0] !== row[0] || bot[0] !== row[0]) f.l = [top[0], bot[0]]; }
        if (row[1] - l.x1 < ROOF_CELL) { l.x1 = row[1]; if (top[1] !== row[1] || bot[1] !== row[1]) l.r = [top[1], bot[1]]; }
        for (const r of runs) { const xs = [r.x0, r.x1, ...(r.l ?? []), ...(r.r ?? [])]; r.x0 = Math.min(...xs); r.x1 = Math.max(...xs); }
      }
    }
    rows.push({ y0: Y0 + j * ROOF_CELL, y1: Y0 + (j + 1) * ROOF_CELL, runs });
  }
  // rows of the same runs one under the other become one rectangle; the first and last rows reach the walls' faces
  const parts: RoofPart[] = []; let open: RoofPart[] = [];
  // a slanted end continues the one above when it starts where that one ended and runs at the same slope
  const ends = (x: { x0: number; x1: number; l?: [number, number]; r?: [number, number] }) => ({ l: x.l ?? [x.x0, x.x0], r: x.r ?? [x.x1, x.x1] });
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;
  const same = (a: RoofPart, r: Run) => {
    if (a.h !== r.h) return false;
    const A = ends(a); const R = ends(r); const ka = (a.y1 - a.y0) / ROOF_CELL;
    return near(A.l[1], R.l[0]) && near(A.r[1], R.r[0]) && near((A.l[1] - A.l[0]) / ka, R.l[1] - R.l[0]) && near((A.r[1] - A.r[0]) / ka, R.r[1] - R.r[0]);
  };
  for (const row of rows) {
    const next: RoofPart[] = [];
    for (const r of row.runs) {
      const o = open.find((x) => Math.abs(x.y1 - row.y0) < 1e-6 && same(x, r));
      if (o) {
        const R = ends(r);
        if (o.l || r.l) o.l = [ends(o).l[0], R.l[1]];
        if (o.r || r.r) o.r = [ends(o).r[0], R.r[1]];
        o.y1 = row.y1; o.x0 = Math.min(o.x0, r.x0); o.x1 = Math.max(o.x1, r.x1); next.push(o);
      } else { const n: RoofPart = { x0: r.x0, x1: r.x1, y0: row.y0, y1: row.y1, h: r.h, ...(r.l ? { l: r.l } : {}), ...(r.r ? { r: r.r } : {}) }; parts.push(n); next.push(n); }
    }
    open = next;
  }
  // top and bottom edges: to the walls' faces along each part's middle
  for (const q of parts) {
    const c = span((q.x0 + q.x1) / 2, false); if (!c) continue;
    if (q.y0 - c[0] < ROOF_CELL && q.y0 > c[0] - ROOF_CELL) q.y0 = Math.min(q.y0, Math.max(c[0], q.y0 - ROOF_CELL));
    if (c[1] - q.y1 < ROOF_CELL && q.y1 < c[1] + ROOF_CELL) q.y1 = Math.max(q.y1, Math.min(c[1], q.y1 + ROOF_CELL));
  }
  if (roofMemo.size > 24) roofMemo.clear();
  roofMemo.set(mk, parts);
  return parts;
}
function pointInPoly(q: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]; const c = poly[j];
    if ((a.y > q.y) !== (c.y > q.y) && q.x < ((c.x - a.x) * (q.y - a.y)) / (c.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
/** a floor item's corners (turned) */
export function corners(it: { x: number; y: number; w: number; d: number; rot?: number }): Pt[] {
  const a = ((it.rot ?? 0) * Math.PI) / 180; const c = Math.cos(a); const s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ({ x: it.x + (u * it.w / 2) * c - (v * it.d / 2) * s, y: it.y + (u * it.w / 2) * s + (v * it.d / 2) * c }));
}
/** do two convex outlines overlap (separating axes) */
function overlaps(A: Pt[], B: Pt[]): boolean {
  for (const poly of [A, B]) for (let i = 0; i < poly.length; i++) {
    const p1 = poly[i]; const p2 = poly[(i + 1) % poly.length];
    const nx = p2.y - p1.y; const ny = p1.x - p2.x;
    const pa = A.map((q) => q.x * nx + q.y * ny); const pb = B.map((q) => q.x * nx + q.y * ny);
    if (Math.max(...pa) <= Math.min(...pb) + 1e-6 || Math.max(...pb) <= Math.min(...pa) + 1e-6) return false;
  }
  return true;
}
/** How far each face of a wall reaches past its ends so that walls meeting at an end close like a mitred frame:
 *  `a[side]`, `b[side]` in metres along the wall (positive = longer, negative = shorter). For each face the neighbour is
 *  the next wall ending there turning towards that face; the face stops where it meets that wall's facing face. Walls in
 *  one line, or at less than 20°, keep a square end. */
export function wallEnds(p: Plan, w: Wall): { a: Record<1 | -1, number>; b: Record<1 | -1, number> } {
  const out = { a: { 1: 0, [-1]: 0 } as Record<1 | -1, number>, b: { 1: 0, [-1]: 0 } as Record<1 | -1, number> };
  const fw = frame(w); if (fw.l < 0.01) return out;
  const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
  for (const end of ['a', 'b'] as const) {
    const P = w[end];
    const dA = end === 'a' ? { x: fw.ux, y: fw.uy } : { x: -fw.ux, y: -fw.uy };
    const others = p.walls.filter((o) => o !== w && len(o) > 0.01).flatMap((o) => {
      const ends: { o: Wall; d: Pt }[] = [];
      const fo = frame(o);
      if (Math.hypot(o.a.x - P.x, o.a.y - P.y) < 0.01) ends.push({ o, d: { x: fo.ux, y: fo.uy } });
      if (Math.hypot(o.b.x - P.x, o.b.y - P.y) < 0.01) ends.push({ o, d: { x: -fo.ux, y: -fo.uy } });
      return ends;
    });
    if (!others.length) continue;
    for (const side of [1, -1] as const) {
      const nA = { x: fw.nx * side, y: fw.ny * side };
      const rot = Math.sign(cross(dA, nA));   // turning from the wall towards this face
      let best: { o: Wall; d: Pt; ang: number } | null = null;
      for (const x of others) {
        let ang = Math.atan2(rot * cross(dA, x.d), dA.x * x.d.x + dA.y * x.d.y);
        if (ang <= 1e-6) ang += 2 * Math.PI;
        if (!best || ang < best.ang) best = { ...x, ang };
      }
      if (!best) continue;
      const deg = (best.ang * 180) / Math.PI;
      if (Math.abs(deg - 180) < 2 || deg < 20 || deg > 340) continue;
      // the neighbour's face towards this wall
      const fo = frame(best.o);
      const sB = Math.sign(cross(best.d, { x: fo.nx, y: fo.ny })) === -rot ? 1 : -1;
      const oA = { x: nA.x * w.t / 2, y: nA.y * w.t / 2 };
      const oB = { x: fo.nx * sB * best.o.t / 2, y: fo.ny * sB * best.o.t / 2 };
      const den = cross(dA, best.d); if (Math.abs(den) < 1e-9) continue;
      const k = cross({ x: oB.x - oA.x, y: oB.y - oA.y }, best.d) / den;
      out[end][side] = Math.max(-3 * Math.max(w.t, best.o.t), Math.min(3 * Math.max(w.t, best.o.t), -k));
    }
  }
  return out;
}
/** a wall's outline on the plan with its mitred ends: a's side 1, b's side 1, b's side −1, a's side −1 */
export function wallPolygon(p: Plan, w: Wall): Pt[] {
  const e = wallEnds(p, w); const l = len(w);
  return [along(w, -e.a[1], 1, w.t / 2), along(w, l + e.b[1], 1, w.t / 2), along(w, l + e.b[-1], -1, w.t / 2), along(w, -e.a[-1], -1, w.t / 2)];
}
const wallOutline = (w: Wall): Pt[] => [along(w, 0, 1, w.t / 2), along(w, len(w), 1, w.t / 2), along(w, len(w), -1, w.t / 2), along(w, 0, -1, w.t / 2)];

/** a rectangular room as four walls (clockwise as drawn, so side 1 faces inwards) */
export function roomWalls(x0: number, y0: number, x1: number, y1: number, t = 0.2): Wall[] {
  const [l, r] = [Math.min(x0, x1), Math.max(x0, x1)]; const [tp, bt] = [Math.min(y0, y1), Math.max(y0, y1)];
  const c = [{ x: l, y: tp }, { x: r, y: tp }, { x: r, y: bt }, { x: l, y: bt }];
  return c.map((a, i) => ({ id: uid(), a, b: c[(i + 1) % 4], t }));
}

// ---- walls joined, never on top of each other ----------------------------------------------------------------------
/** the stretch of `n` (from, to in metres along it) that lies on wall `e`: near-parallel (< 10°) and their bodies
 *  overlapping across — else null */
function coveredBy(n: Wall, e: Wall): [number, number] | null {
  const fn = frame(n); const fe = frame(e);
  if (fn.l < 0.01 || fe.l < 0.01 || Math.abs(fn.ux * fe.ux + fn.uy * fe.uy) < Math.cos(Math.PI / 18)) return null;
  const off = (q: Pt) => (q.x - n.a.x) * fn.nx + (q.y - n.a.y) * fn.ny;
  const at = (q: Pt) => (q.x - n.a.x) * fn.ux + (q.y - n.a.y) * fn.uy;
  if (Math.max(Math.abs(off(e.a)), Math.abs(off(e.b))) >= (n.t + e.t) / 2 - 0.005) return null;
  const u0 = Math.max(0, Math.min(at(e.a), at(e.b))); const u1 = Math.min(fn.l, Math.max(at(e.a), at(e.b)));
  return u1 - u0 > 0.02 ? [u0, u1] : null;
}
/** the first wall that `n` lies on (any of `p`'s walls but those in `skip`) */
export function lyingOn(p: Plan, n: Wall, skip: Wall[] = []): Wall | null {
  return p.walls.find((e) => e !== n && !skip.includes(e) && coveredBy(n, e)) ?? null;
}
/** split a wall at `u` metres: it keeps a → cut, a new wall takes cut → b with what hangs and opens there */
export function splitWall(p: Plan, w: Wall, u: number): Wall | null {
  const l = len(w); if (u < 0.02 || u > l - 0.02) return null;
  const cut = along(w, u);
  const nw: Wall = { ...structuredClone(w), id: uid(), a: { ...cut }, b: { ...w.b } };
  w.b = { ...cut };
  p.walls.splice(p.walls.indexOf(w) + 1, 0, nw);
  for (const it of p.items) if (isWallItem(it) && it.wall === w.id && it.at > u) { it.wall = nw.id; it.at -= u; }
  for (const o of p.openings) if (o.wall === w.id && o.at > u) { o.wall = nw.id; o.at -= u; }
  return nw;
}
/** walls that cross, or where one ends on the other's length, split there so that they meet at a joint (and their
 *  corners close: `wallEnds`) */
export function connect(p: Plan, w: Wall): void {
  const tol = 0.02;
  // a wall meeting another in a door or window closes it: the opening goes
  const shut = (x: Wall, u: number, half: number) => { p.openings = p.openings.filter((o) => o.wall !== x.id || Math.abs(o.at - u) >= o.w / 2 + half); };
  for (let guard = 0; guard < 200; guard++) {
    let done = true;
    for (const e of p.walls) {
      if (e === w) continue;
      const r = { x: w.b.x - w.a.x, y: w.b.y - w.a.y }; const q = { x: e.b.x - e.a.x, y: e.b.y - e.a.y };
      const den = r.x * q.y - r.y * q.x; if (Math.abs(den) < 1e-9) continue;
      const d = { x: e.a.x - w.a.x, y: e.a.y - w.a.y };
      const t = (d.x * q.y - d.y * q.x) / den; const v = (d.x * r.y - d.y * r.x) / den;
      const lw = len(w); const le = len(e);
      const tw = t * lw; const ve = v * le;
      if (tw < -tol || tw > lw + tol || ve < -tol || ve > le + tol) continue;
      const wInside = tw > tol && tw < lw - tol; const eInside = ve > tol && ve < le - tol;
      if (eInside) {
        // w ends on e's length: the end put exactly on it
        if (!wInside) { const end = tw <= tol ? 'a' : 'b'; w[end] = along(e, ve); }
        shut(e, ve, w.t / 2);
        splitWall(p, e, ve); done = false;
      }
      if (wInside) {
        if (!eInside) { const end = ve <= tol ? 'a' : 'b'; e[end] = along(w, tw); }
        shut(w, tw, e.t / 2);
        const nw = splitWall(p, w, tw); if (nw) connect(p, nw);
        done = false;
      }
      if (!done) break;
    }
    if (done) return;
  }
}
/** add walls: the stretches lying on existing walls left out (two rooms share their wall), then joined. Returns the
 *  walls added (none when all of it lay on walls already). */
export function addWalls(p: Plan, ws: Wall[]): Wall[] {
  const added: Wall[] = [];
  for (const n of ws) {
    const l = len(n); if (l < 0.05) continue;
    let pieces: [number, number][] = [[0, l]];
    for (const e of p.walls) {
      const c = coveredBy(n, e); if (!c) continue;
      // drawn along a doorway or a window: closed
      const fe = frame(e); const on = (u: number) => { const q = along(n, u); return (q.x - e.a.x) * fe.ux + (q.y - e.a.y) * fe.uy; };
      const [e0, e1] = [Math.min(on(c[0]), on(c[1])), Math.max(on(c[0]), on(c[1]))];
      p.openings = p.openings.filter((o) => o.wall !== e.id || o.at + o.w / 2 <= e0 + 0.01 || o.at - o.w / 2 >= e1 - 0.01);
      pieces = pieces.flatMap(([s0, s1]) => [[s0, Math.min(s1, c[0])], [Math.max(s0, c[1]), s1]] as [number, number][]).filter(([s0, s1]) => s1 - s0 > 0.05);
    }
    for (const [s0, s1] of pieces) {
      const w: Wall = { ...n, id: pieces.length === 1 && s0 === 0 && s1 === l ? n.id : uid(), a: along(n, s0), b: along(n, s1) };
      p.walls.push(w); added.push(w);
    }
  }
  for (const w of added) if (p.walls.includes(w)) connect(p, w);
  return added;
}
const same = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 0.005;
/** two walls meeting in a straight line with nothing else at the joint and alike (thickness, colours, height,
 *  rail, free): one wall again — after erasing what split them */
export function mergeStraight(p: Plan, at: Pt[]): void {
  for (let guard = 0; guard < 500; guard++) {
    let merged = false;
    outer: for (const w of p.walls) {
      for (const e of p.walls) {
        if (e === w || !same(w.b, e.a) || !at.some((q) => same(q, w.b))) continue;
        if (p.walls.filter((x) => same(x.a, w.b) || same(x.b, w.b)).length !== 2) continue;
        const fw = frame(w); const fe = frame(e);
        if (fw.ux * fe.ux + fw.uy * fe.uy < 0.9999) continue;
        if (w.t !== e.t || w.color !== e.color || w.color2 !== e.color2 || w.h !== e.h || !!w.rail !== !!e.rail || !!w.free !== !!e.free) continue;
        const l = len(w);
        for (const it of p.items) if (isWallItem(it) && it.wall === e.id) { it.wall = w.id; it.at += l; }
        for (const o of p.openings) if (o.wall === e.id) { o.wall = w.id; o.at += l; }
        w.b = { ...e.b };
        p.walls.splice(p.walls.indexOf(e), 1);
        merged = true; break outer;
      }
    }
    if (!merged) return;
  }
}
/** a wall erased with its doors, windows and what hangs on it */
export function eraseWall(p: Plan, id: string): void {
  const w = p.walls.find((x) => x.id === id); if (!w) return;
  p.walls = p.walls.filter((x) => x.id !== id);
  p.openings = p.openings.filter((x) => x.wall !== id);
  p.items = p.items.filter((x) => !isWallItem(x) || x.wall !== id);
  mergeStraight(p, [w.a, w.b]);
}

// ---- hanging a whole list of works -----------------------------------------------------------------------------------
export interface ToHang {
  entry: PlanEntry; size: { w: number; h: number; d: number; guessed?: boolean }; standing: boolean;
  /** not an artwork (a person, an institution, an event …): a panel about it — its picture, name and a few lines */
  panel?: { title: string; text: string };
}
/** a panel about an entry that is not an artwork (owner 2026-12-12: people, institutions, events in an exhibition) */
export const PANEL_SIZE = { w: 0.8, h: 1.1, d: 0.01 };
/** the panel's lines: what the entry is, then the start of its text, cut at a sentence */
export function panelText(subtitle: string | null | undefined, excerpt: string | null | undefined): string {
  let ex = (excerpt ?? '').replace(/\s+/g, ' ').trim();
  if (ex.length > 420) { const cut = ex.slice(0, 420); const dot = cut.lastIndexOf('. '); ex = dot > 160 ? cut.slice(0, dot + 1) : `${cut.replace(/\s+\S*$/, '')} …`; }
  return [subtitle?.trim(), ex].filter(Boolean).join('\n\n');
}
/** the entries' panels in the plan (texts with an entry), in the order they were added */
export const panelsOf = (p: Plan) => p.items.filter((x): x is WallItem => x.kind === 'text' && !!x.entry);
/** Works hung along the walls in the route's order of rooms, room by room and wall by wall, each at its real size with
 *  its default frame, centred at 1.55 m; around doors, windows and what hangs already, the plan's space between works
 *  at least, spread evenly over each free stretch. Sculptures and works too large for any wall come back in `left`. */
export function hangAll(p: Plan, works: ToHang[]): { items: WallItem[]; left: { entry: PlanEntry; why: string }[] } {
  const gap = p.gap ?? GAP; const END = 0.3;
  const left: { entry: PlanEntry; why: string }[] = [];
  const queue = works.filter((x) => (x.standing ? (left.push({ entry: x.entry, why: 'stands on the floor — put it on a plinth' }), false) : true))
    .map((x) => {
      const sens = x.entry.sens ?? 'medium'; const frame: Frame = x.panel ? { style: 'none', w: 0 } : defaultFrame(sens);
      const add = 2 * (frame.w + (frame.mat ?? 0));
      return { ...x, sens, frame, ow: x.size.w + add, oh: x.size.h + add };
    });
  // the faces to hang on, in the visitors' order: each room's walls, then the rest (free walls on both sides)
  const faces: { w: Wall; side: 1 | -1 }[] = [];
  const add = (w: Wall, side: 1 | -1) => { if (!faces.some((f) => f.w === w && f.side === side)) faces.push({ w, side }); };
  for (const r of routeRooms(p)) for (const w of p.walls) for (const side of [1, -1] as const) if (sideRoom(p, w, side)?.id === r.id) add(w, side);
  if (!p.rooms.length) for (const w of p.walls) add(w, 1);
  for (const w of p.walls.filter((x) => x.free)) { add(w, 1); add(w, -1); }
  const items: WallItem[] = [];
  for (const { w, side } of faces) {
    if (!queue.length) break;
    const l = len(w); const H = wallHeight(p, w);
    // what is taken on this face: doors and windows (both faces), what hangs already
    const taken: [number, number][] = [
      ...p.openings.filter((o) => o.wall === w.id).map((o) => [o.at - o.w / 2 - 0.3, o.at + o.w / 2 + 0.3] as [number, number]),
      ...p.items.filter((x): x is WallItem => isWallItem(x) && x.wall === w.id && x.side === side).map((x) => { const o = outerOf(x); return [x.at - o.w / 2 - gap, x.at + o.w / 2 + gap] as [number, number]; }),
    ].sort((a, b) => a[0] - b[0]);
    const free: [number, number][] = []; let cur = END;
    for (const [a, b] of taken) { if (a > cur) free.push([cur, a]); cur = Math.max(cur, b); }
    if (l - END > cur) free.push([cur, l - END]);
    for (const [a, b] of free) {
      // as many as fit, in order, then spread evenly
      const here: typeof queue = []; let used = 0;
      while (queue.length) {
        const x = queue[0];
        if (x.oh + 0.3 > H) { left.push({ entry: x.entry, why: `too tall for the walls (${Math.round(x.oh * 100)} cm with its frame)` }); queue.shift(); continue; }
        const need = used + (here.length ? gap : 0) + x.ow;
        if (need > b - a) break;
        here.push(queue.shift()!); used = need;
      }
      if (!here.length) continue;
      const spare = (b - a) - here.reduce((s2, x) => s2 + x.ow, 0);
      // evenly — unless that leaves less than the plan's space between works: then that space, the rest at the ends
      const even = spare / (here.length + 1);
      const space = even >= gap ? even : gap;
      let u = a + (even >= gap ? even : (spare - (here.length - 1) * gap) / 2);
      for (const x of here) {
        if (x.panel) items.push({ id: uid(), kind: 'text', wall: w.id, side, at: u + x.ow / 2, y: Math.max(CENTRE_HEIGHT, x.oh / 2 + 0.3), w: x.size.w, h: x.size.h, entry: x.entry, title: x.panel.title, text: x.panel.text });
        else items.push({ id: uid(), kind: 'work', wall: w.id, side, at: u + x.ow / 2, y: Math.max(CENTRE_HEIGHT, x.oh / 2 + 0.3), w: x.size.w, h: x.size.h,
          entry: x.entry, spot: true, frame: x.frame, sens: x.sens, ...(x.size.guessed ? { guessed: true } : {}) });
        u += x.ow + space;
      }
    }
  }
  for (const x of queue) left.push({ entry: x.entry, why: 'no wall space left — add walls or a room' });
  return { items, left };
}

/** Plan shapes to start from: one room, an L, two rooms with a passage. */
export function preset(kind: 'room' | 'l' | 'two'): Plan {
  const p: Plan = structuredClone(EMPTY);
  if (kind === 'room') { p.walls = roomWalls(0, 0, 10, 7); p.rooms = [{ id: uid(), name: 'Room 1', x: 5, y: 3.5 }]; }
  if (kind === 'l') {
    const pts = [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 11 }, { x: 0, y: 11 }];
    p.walls = pts.map((a, i) => ({ id: uid(), a, b: pts[(i + 1) % pts.length], t: 0.2 }));
    p.rooms = [{ id: uid(), name: 'Room 1', x: 3, y: 5 }];
  }
  if (kind === 'two') {
    p.walls = [...roomWalls(0, 0, 9, 7), ...roomWalls(9, 0, 17, 7)];
    // the shared wall twice is one too many: drop the second room's left wall, open a passage in the first room's right
    const right = p.walls[1];
    p.walls.splice(7, 1);
    p.openings = [{ id: uid(), wall: right.id, at: 3.5, w: OPENING_SIZE.opening.w, h: OPENING_SIZE.opening.h, kind: 'opening' }];
    p.rooms = [{ id: uid(), name: 'Room 1', x: 4.5, y: 3.5 }, { id: uid(), name: 'Room 2', x: 13, y: 3.5 }];
  }
  return p;
}

// ---- entries ----------------------------------------------------------------------------------------------------
/** A work's size in metres from its record (height × width, depth for sculpture); a guess when none is recorded. */
export function sizeOf(a: Artwork): { w: number; h: number; d: number; guessed: boolean } {
  const d = a.dimensions;
  const h = d?.height_cm ? d.height_cm / 100 : null;
  const w = d?.width_cm ? d.width_cm / 100 : null;
  const depth = d?.depth_cm ? d.depth_cm / 100 : null;
  if (h && w) return { w, h, d: depth ?? 0.04, guessed: false };
  if (h) return { w: h * 0.75, h, d: depth ?? 0.04, guessed: true };
  if (w) return { w, h: w * 0.75, d: depth ?? 0.04, guessed: true };
  return { w: 0.6, h: 0.75, d: 0.04, guessed: true };
}
/** Free-standing works go on a plinth: sculpture and objects with a depth of their own. */
export function standsFree(a: Artwork): boolean {
  const kind = `${a.kind ?? ''} ${a.kind_term?.name ?? ''}`.toLowerCase();
  if (/sculpt|statue|bust|relief|vase|vessel|object|figure|ceramic|bronze|installation|plastik|skulptur/.test(kind)) return !/relief/.test(kind);
  const d = a.dimensions;
  return !!(d?.depth_cm && d.width_cm && d.depth_cm > d.width_cm * 0.3);
}
/** how sensitive to light a work is, from its kind and material */
export function sensOf(a: Artwork): Sensitivity {
  const s = `${a.kind ?? ''} ${a.kind_term?.name ?? ''} ${a.medium ?? ''} ${(a.materials ?? []).join(' ')}`.toLowerCase();
  if (/paper|papier|drawing|zeichnung|print|druck|woodcut|woodblock|holzschnitt|etching|radierung|engraving|stich|lithograph|watercolou?r|aquarell|gouache|pastel|photograph|fotografie|textile|tapestry|silk|seide|ink|tusche|manuscript|handschrift|parchment|pergament|vellum|ukiyo|japonais|book|buch/.test(s)) return 'high';
  if (/stone|stein|marble|marmor|granite|bronze|metal|iron|eisen|gold|silver|silber|ceramic|keramik|porcelain|porzellan|terracotta|glass|glas/.test(s) && !/paint|malerei|oil|öl|tempera/.test(s)) return 'low';
  return 'medium';
}
/** what the label and the checklist need, from the record */
export function metaOf(a: Artwork): EntryMeta {
  const who = a.creators?.length ? a.creators.map((c) => c.name).join(', ') : a.creator?.name ?? a.attribution_label ?? '';
  return {
    artist: who || undefined, date: a.created?.label ?? undefined,
    medium: a.medium ?? (a.materials?.length ? a.materials.join(', ') : undefined),
    dims: a.dimensions?.label ?? undefined, lender: a.institution?.name ?? undefined, inv: a.inventory_number ?? undefined,
  };
}
/** The label beside a work, as museums write it: artist, title, date, material, size, holder, number. */
export function labelText(a: Artwork): { title: string; text: string } {
  const m = metaOf(a);
  const lines = [m.date ?? '', m.medium ?? '', m.dims ?? '', [m.lender, m.inv ? `Inv. ${m.inv}` : ''].filter(Boolean).join(', ')].filter(Boolean);
  return { title: [m.artist, a.title].filter(Boolean).join('\n'), text: lines.join('\n') };
}
/** the frame a work gets when it is hung: works on paper behind a mount in a thin frame, others in a plain one */
export function defaultFrame(sens: Sensitivity): Frame {
  return sens === 'high' ? { style: 'black', w: 0.025, mat: 0.08, matColor: '#f7f4ec' } : { style: 'black', w: 0.05 };
}
/** a work's frame (works hung before frames could be chosen had a thin dark one) */
export const frameOf = (it: WallItem): Frame => it.frame ?? { style: 'black', w: 0.025 };
/** a wall item's outer size: a work with its mount and frame */
export function outerOf(it: WallItem): { w: number; h: number } {
  if (it.kind !== 'work') return { w: it.w, h: it.h };
  const f = frameOf(it); const add = 2 * ((f.style === 'none' ? 0 : f.w) + (f.mat ?? 0));
  return { w: it.w + add, h: it.h + add };
}
export const sensOfItem = (it: Item): Sensitivity => it.sens ?? it.entry?.sens ?? 'medium';

/** works on the plan, for the list of works and lenders: in the route's order, numbered */
export interface PlacedWork { entry: PlanEntry; where: string; item: Item; room: Room | null; wall: number | null }
export function worksOf(p: Plan): PlacedWork[] {
  const order = routeRooms(p).map((r) => r.id);
  const rank = (r: Room | null) => (r ? order.indexOf(r.id) : 999);
  const out = p.items.flatMap((it): PlacedWork[] => {
    if (isWallItem(it)) {
      if (it.kind !== 'work' || !it.entry) return [];
      const w = p.walls.find((x) => x.id === it.wall); if (!w) return [];
      const room = sideRoom(p, w, it.side, it.at); const n = p.walls.indexOf(w) + 1;
      return [{ entry: it.entry, where: `${room?.name ?? 'Outside'} · wall ${n}`, item: it as Item, room, wall: n }];
    }
    const room = roomAt(p, it);
    if (it.kind === 'plinth' && it.entry) return [{ entry: it.entry, where: `${room?.name ?? 'the floor'} · plinth`, item: it as Item, room, wall: null }];
    if (it.kind === 'vitrine') return (it.entries ?? []).map((e) => ({ entry: e, where: `${room?.name ?? 'the floor'} · vitrine`, item: it as Item, room, wall: null }));
    return [];
  });
  return out.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x.room) - rank(b.x.room) || a.i - b.i).map(({ x }) => x);
}
export function nearestRoom(p: Plan, pt: Pt): Room | null {
  let best: Room | null = null; let d = Infinity;
  for (const r of p.rooms) { const x = Math.hypot(r.x - pt.x, r.y - pt.y); if (x < d) { d = x; best = r; } }
  return best;
}

// ---- vitrines: the contents at their real size ---------------------------------------------------------------------
export interface Placed { e: PlanEntry; x: number; z: number; w: number; d: number; h: number; flat: boolean }
/** how a vitrine's entries lie in it (metres from its centre): flat things (paper, books) lying, objects standing,
 *  row after row from the back; `fits` = all inside, `need` = the depth they take. */
export function layoutVitrine(it: FloorItem): { placed: Placed[]; fits: boolean; need: number; tallest: number } {
  const pad = 0.05; const inner = it.w - 2 * pad;
  let x = 0; let z = 0; let row = 0; let tallest = 0;
  const placed: Placed[] = [];
  for (const e of it.entries ?? []) {
    const s = e.size ?? { w: 0.21, h: 0.28, d: 0.02, guessed: true };
    const flat = s.d < Math.min(s.w, s.h) * 0.35;
    const fw = s.w; const fd = flat ? s.h : Math.max(s.d, 0.02); const fh = flat ? Math.max(s.d, 0.005) : s.h;
    if (x > 0 && x + fw > inner) { z += row + pad; x = 0; row = 0; }
    placed.push({ e, x: -it.w / 2 + pad + x + fw / 2, z: -it.d / 2 + pad + z + fd / 2, w: fw, d: fd, h: fh, flat });
    x += fw + pad; row = Math.max(row, fd); tallest = Math.max(tallest, fh);
  }
  const need = z + row + 2 * pad;
  return { placed, fits: need <= it.d + 1e-6 && placed.every((q) => q.w <= inner + 1e-6), need, tallest };
}

// ---- light ----------------------------------------------------------------------------------------------------
/** the sun's direction (unit vector toward it: x east, y south as drawn, up) at an hour: rises in the east (the plan's
 *  right), stands in the south (below) at noon; `up` ≤ 0 = night */
export function sunDir(hour: number): { x: number; y: number; up: number; el: number } {
  const el = Math.sin(((hour - 6) / 12) * Math.PI);
  const az = ((hour - 12) / 12) * Math.PI; const elev = Math.max(0, el) * (Math.PI / 3);
  return { x: -Math.sin(az) * Math.cos(elev), y: Math.cos(az) * Math.cos(elev), up: el > 0 ? Math.sin(elev) : -1, el };
}
/** the rooms' ceiling lamps (as the 3D view hangs them) */
export function lamps(p: Plan): { x: number; y: number; z: number; i: number; id?: string }[] {
  const L = { ...LIGHT, ...p.light };
  // placed ceiling lights (owner 2026-12-13): a room with its own lights loses the lamp it would have had by itself
  const placed = p.items.filter((x): x is FloorItem => x.kind === 'light');
  const lit = new Set(placed.map((x) => roomAt(p, x)?.id ?? ''));
  const at = p.rooms.length ? p.rooms.slice(0, 12) : p.walls.length && !placed.length ? [{ ...(() => { const b = bounds(p); return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }; })(), id: '', name: '' } as Room] : [];
  const own = placed.map((x) => { const h = roomHeight(p, roomAt(p, x)); return { x: x.x, y: x.y, z: Math.max(0.5, h - x.h), i: LAMP * L.ambient * h * (x.power ?? 1), id: x.id }; });
  const rooms = at.filter((r) => !lit.has(r.id)).map((r) => { const h = roomHeight(p, p.rooms.includes(r) ? r : null); return { x: r.x, y: r.y, z: h - 0.3, i: LAMP * L.ambient * h }; });
  return [...own, ...rooms].slice(0, MAX_LAMPS);
}
/** a colour's share of light it sends back (linear luminance of an sRGB hex) */
export function reflectance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return 0.7;
  const lin = (i: number) => { const c = parseInt(m[1].slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
}
/** light bounced off floor, walls and ceiling (owner 2026-12-12: surfaces light each other — no black corners):
 *  the split-flux estimate of the indirect light, E = Φ · ρ̄ / (A · (1 − ρ̄)) — the lamps' flux Φ, the surfaces' area A
 *  and their mean reflectance ρ̄ — evenly over every surface; `BOUNCE` scales it to the lamps' decay of 1.6. */
export const BOUNCE = 0.35;
export function bounce(p: Plan): { e: number; floor: number; wall: number; ceiling: number } {
  const floor = reflectance(p.floorColor ?? FLOOR_COLOR); const ceiling = reflectance(p.ceilingColor ?? CEILING_COLOR);
  const wall = reflectance(wallColour(p));
  const flux = lamps(p).reduce((s, l) => s + 4 * Math.PI * l.i, 0);
  if (!flux || !p.walls.length) return { e: 0, floor, wall, ceiling };
  const b = bounds(p); const area = Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0));
  const walls = p.walls.reduce((s, w) => {
    const sides = w.free ? 2 : [1, -1].filter((k) => sideRoom(p, w, k as 1 | -1)).length || 1;
    return s + len(w) * wallHeight(p, w) * sides;
  }, 0);
  const total = 2 * area + walls;
  const rho = Math.min(0.9, (area * (floor + ceiling) + walls * wall) / total);
  return { e: BOUNCE * flux * rho / (total * (1 - rho)), floor, wall, ceiling };
}
/** where an item is lit: its centre, the direction its face looks (null = up) */
function litPoint(p: Plan, it: Item): { q: Pt; z: number; n: Pt | null; wall?: Wall } | null {
  if (isWallItem(it)) {
    const w = p.walls.find((x) => x.id === it.wall); if (!w) return null;
    const f = frame(w);
    return { q: along(w, it.at, it.side, w.t / 2 + 0.02), z: it.y, n: { x: f.nx * it.side, y: f.ny * it.side }, wall: w };
  }
  return { q: { x: it.x, y: it.y }, z: it.h + (it.work?.h ?? 0.3) / 2, n: null };
}
/** the light on a work in lux, as the 3D view gives it: the room's light, and the spotlight filling up to its limit */
export function luxOf(p: Plan, it: Item): { total: number; room: number; spot: number; limit: number } {
  const L = { ...LIGHT, ...p.light }; const limit = LUX[sensOfItem(it)];
  const lp = litPoint(p, it); if (!lp) return { total: 0, room: 0, spot: 0, limit };
  let room = (0.55 * L.ambient * 0.6 + bounce(p).e) / LUX_K;   // the soft overall light (half sky, half floor on an upright face) and the bounced light
  for (const l of lamps(p)) {
    if (!clear(p, l, lp.q)) continue;
    const dx = l.x - lp.q.x; const dy = l.y - lp.q.y; const dz = l.z - lp.z; const d = Math.hypot(dx, dy, dz) || 1;
    const cos = lp.n ? (dx * lp.n.x + dy * lp.n.y) / d : dz / d;
    if (cos > 0) room += (l.i * cos) / d ** LAMP_DECAY / LUX_K;
  }
  const spot = it.spot && L.spots > 0 ? spotLux(p, it, room) : 0;
  return { total: room + spot, room, spot, limit };
}
/** what an item's spotlight gives it (lux): what was asked, else up to the work's limit beside the room's light */
export function spotLux(p: Plan, it: Item, room?: number): number {
  const L = { ...LIGHT, ...p.light };
  if (it.lux !== undefined) return it.lux * L.spots;
  const r = room ?? luxOf(p, { ...it, spot: false } as Item).room;
  // texts get enough to read; works what is left up to their limit (nothing when the room alone gives that)
  return (isWallItem(it) && it.kind !== 'work' ? Math.max(80, 150 - r) : Math.max(0, LUX[sensOfItem(it)] - r)) * L.spots;
}
/** is the point in the sun at an hour: the sun on its side, the way to it through a window (or a skylight) */
function sunlit(p: Plan, lp: { q: Pt; z: number; n: Pt | null; wall?: Wall }, hour: number): boolean {
  const s = sunDir(hour); if (s.up <= 0.02) return false;
  const hl = Math.hypot(s.x, s.y) || 1e-9; const dx = s.x / hl; const dy = s.y / hl; const rise = s.up / hl;
  if (lp.n && dx * lp.n.x + dy * lp.n.y <= 0.02) return false;
  const far = { x: lp.q.x + dx * 500, y: lp.q.y + dy * 500 };
  let best = Infinity; let hit: { w: Wall; at: number; z: number } | null = null;
  for (const w of p.walls) {
    if (w === lp.wall || !crosses(lp.q, far, w.a, w.b)) continue;
    const f = frame(w); const den = dx * f.nx + dy * f.ny; if (Math.abs(den) < 1e-9) continue;
    const t = ((w.a.x - lp.q.x) * f.nx + (w.a.y - lp.q.y) * f.ny) / den;
    if (t > 0.01 && t < best) { best = t; const q = { x: lp.q.x + dx * t, y: lp.q.y + dy * t }; hit = { w, at: (q.x - w.a.x) * f.ux + (q.y - w.a.y) * f.uy, z: lp.z + rise * t }; }
  }
  const room = roomAt(p, lp.q);
  const ceilT = (roomHeight(p, room) - lp.z) / rise;
  if (hit && best < ceilT) {
    if (hit.z > wallHeight(p, hit.w)) return true;
    return p.openings.some((o) => o.wall === hit!.w.id && o.kind === 'window' && Math.abs(hit!.at - o.at) < o.w / 2 && hit!.z > (o.sill ?? 0.9) && hit!.z < (o.sill ?? 0.9) + o.h);
  }
  if (!p.walls.length) return true;
  const c = { x: lp.q.x + dx * ceilT, y: lp.q.y + dy * ceilT };
  return p.items.some((x) => x.kind === 'skylight' && overlaps(corners(x as FloorItem), [c, { x: c.x + 0.01, y: c.y }, { x: c.x + 0.01, y: c.y + 0.01 }, { x: c.x, y: c.y + 0.01 }]));
}
// ---- the light over a year (owner 2026-12-12: "the light over a day … total exposure for light-sensitive works") -----
/** opening hours and days a year when the plan doesn't say: 10:00–18:00, six days a week */
export const OPEN: [number, number] = [10, 18];
export const DAYS = 310;
/** the most light a work should get in a year (lux hours), after CIE 157:2004 (Control of damage to museum objects by
 *  optical radiation): works on paper, textiles, photographs ("medium responsivity") 150,000 lx·h — the most fugitive
 *  among them ("high responsivity": watercolours with fugitive colours, early colour photographs) only 15,000; paintings
 *  ("low responsivity") 600,000; stone, metal, ceramics ("irresponsive") no limit. */
export const LUX_HOURS: Record<Sensitivity, number | null> = { high: 150000, medium: 600000, low: null };
/** the light on a work in a year: its lux through the opening hours, the days open; the hours of direct sun in them
 *  (a work in the sun gets thousands of lux — counted apart, never as an ordinary hour) */
export function exposure(p: Plan, it: Item): { luxHours: number; limit: number | null; hours: number; sunHours: number } {
  const [from, to] = p.open ?? OPEN; const days = p.days ?? DAYS; const hours = Math.max(0, to - from);
  const lx = luxOf(p, it).total; const lp = litPoint(p, it);
  let sun = 0;
  if (lp && ({ ...LIGHT, ...p.light }).daylight > 0) for (let h = from; h < to - 1e-6; h += 0.5) if (sunlit(p, lp, h + 0.25)) sun += 0.5;
  return { luxHours: lx * hours * days, limit: LUX_HOURS[sensOfItem(it)], hours, sunHours: sun };
}
/** lux hours as people write them: 150,000 lx·h */
export const lxh = (v: number) => `${(v >= 10000 ? Math.round(v / 1000) * 1000 : Math.round(v)).toLocaleString('en')} lx·h`;
/** the works in the sun at an hour (for "Play the day") */
export function inSunAt(p: Plan, hour: number): Item[] {
  if (({ ...LIGHT, ...p.light }).daylight <= 0) return [];
  return p.items.filter((it) => {
    const isWork = (it.kind === 'work' && !!it.entry) || (it.kind === 'plinth' && !!it.entry) || (it.kind === 'vitrine' && !!it.entries?.length);
    const lp = isWork ? litPoint(p, it) : null;
    return !!lp && sunlit(p, lp, hour);
  });
}

// ---- a room text written from the records (owner 2026-12-12) ------------------------------------------------------
/** what the draft needs of each work in the room: from the plan (meta) and the record (movements, kind) */
export interface DraftWork { title: string; meta?: EntryMeta; movements?: string[]; kind?: string | null }
const listing = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const count = (n: number) => WORDS[n] ?? String(n);
/** an English plural, good enough for a draft a person reads: prints, sketches, glasses, tapestries */
const plural = (k: string) => k.replace(/(\w+)(\W*)$/, (_, w: string, t: string) => `${/(s|x|z|ch|sh)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`}${t}`);
/** the most frequent values first, with their counts */
function tally(xs: (string | undefined | null)[]): [string, number][] {
  const m = new Map<string, number>();
  for (const x of xs) { const k = x?.trim(); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
/** a draft of a room text from what the records say of the works in the room — who made them, when, in what, which
 *  movements, who lent them. Only facts from the records; a person reads, changes and checks it (WallItem.draft). */
export function roomTextDraft(room: string | null, works: DraftWork[]): { title: string; text: string } {
  if (!works.length) return { title: room ?? 'Room text', text: 'There are no works from the database in this room yet.' };
  const artists = tally(works.flatMap((w) => (w.meta?.artist ? w.meta.artist.split(/,\s*/) : [])));
  const years = works.flatMap((w) => (w.meta?.date?.match(/\b(1\d{3}|20\d{2}|[5-9]\d{2})\b/g) ?? []).map(Number));
  const span = years.length ? (Math.min(...years) === Math.max(...years) ? `in ${Math.min(...years)}` : `between ${Math.min(...years)} and ${Math.max(...years)}`) : '';
  const named = artists.slice(0, 3).map(([a, n]) => (artists.length > 1 && n > 1 ? `${a} (${n})` : a));
  const others = artists.length - named.length;
  const who = artists.length ? ` by ${listing([...named, ...(others ? [`${count(others)} other${others > 1 ? 's' : ''}`] : [])])}` : '';
  const out: string[] = [];
  out.push(`This room ${works.length > 1 ? 'brings together' : 'shows'} ${count(works.length)} work${works.length > 1 ? 's' : ''}${who}${span ? `, made ${span}` : ''}.`);
  // the kinds of work (painting, woodblock print …), else the media (oil on canvas …)
  const kinds = tally(works.map((w) => w.kind?.toLowerCase()));
  if (kinds.length) {
    const many = kinds.map(([k, n]) => (n === 1 ? `${/^[aeiou]/.test(k) ? 'an' : 'a'} ${k}` : `${count(n)} ${plural(k)}`));
    out.push(kinds.length === 1 && kinds[0][1] === works.length ? (works.length > 1 ? `All are ${plural(kinds[0][0])}.` : `It is ${many[0]}.`) : `There ${kinds[0][1] > 1 ? 'are' : 'is'} ${listing(many.slice(0, 4))}${kinds.length > 4 ? ' and others' : ''}.`);
  } else {
    const media = tally(works.map((w) => w.meta?.medium?.toLowerCase()));
    if (media.length) out.push(`${media.length > 1 ? 'Media' : 'Medium'}: ${listing(media.slice(0, 3).map(([k, n]) => (media.length > 1 ? `${k} (${n})` : k)))}${media.length > 3 ? ' and more' : ''}.`);
  }
  const moves = tally(works.flatMap((w) => w.movements ?? []));
  if (moves.length) out.push(`${moves.length > 1 ? 'Movements' : 'Movement'}: ${listing(moves.slice(0, 3).map(([m]) => m))}${moves.length > 3 ? ' and others' : ''}.`);
  const lenders = tally(works.map((w) => w.meta?.lender));
  if (lenders.length) out.push(`${lenders.length === 1 && lenders[0][1] === works.length ? 'All are lent by' : 'With loans from'} ${listing(lenders.slice(0, 4).map(([l]) => l))}${lenders.length > 4 ? ` and ${count(lenders.length - 4)} more` : ''}.`);
  const title = room && !/^room \d+$/i.test(room) ? room : artists.length === 1 ? artists[0][0] : span ? `Works made ${span}` : room ?? 'Room text';
  return { title, text: out.join(' ') };
}

const hh = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
/** the hours direct sun falls on an item ("10:00–12:30"), checked every half hour */
export function sunHours(p: Plan, it: Item): string[] {
  const lp = litPoint(p, it); if (!lp) return [];
  const out: string[] = []; let from: number | null = null;
  for (let h = 5; h <= 21.01; h += 0.5) {
    const on = sunlit(p, lp, h);
    if (on && from === null) from = h;
    if (!on && from !== null) { out.push(`${hh(from)}–${hh(h - 0.5)}`); from = null; }
  }
  if (from !== null) out.push(`${hh(from)}–21:00`);
  return out;
}

// ---- checks ---------------------------------------------------------------------------------------------------
/** a finding: about an item or a wall (`id`), and where on the plan when it is a stretch of floor (`area`) */
export interface Issue { id: string; text: string; area?: Pt[]; also?: string }
export const KIND_NAME: Record<Item['kind'], string> = { work: 'Work', text: 'Room text', label: 'Label', plinth: 'Plinth', vitrine: 'Vitrine', bench: 'Bench', barrier: 'Barrier', skylight: 'Skylight', light: 'Ceiling light', visitor: 'Visitor', stair: 'Stair' };
const nameOf = (it: Item) => it.entry?.title ?? (it.kind === 'text' || it.kind === 'label' ? it.title : undefined) ?? KIND_NAME[it.kind];
const cm = (m: number) => (m >= 1 ? `${(Math.round(m * 100) / 100).toFixed(2)} m` : `${Math.round(m * 100)} cm`);
/** something visitors can't walk through, as a line: a wall (its centre line, `t` thick, both faces) or a side of a
 *  plinth, vitrine, bench or barrier (`t` 0, facing out on `out` only) */
interface Obstacle { a: Pt; b: Pt; t: number; wall?: Wall; item?: FloorItem; out?: 1 | -1 }
const OBSTACLE_KINDS = new Set(['plinth', 'vitrine', 'bench', 'barrier']);
function obstacles(p: Plan): Obstacle[] {
  const out: Obstacle[] = p.walls.filter((w) => len(w) > 0.05).map((w) => ({ a: w.a, b: w.b, t: w.t, wall: w }));
  const sides = (it: FloorItem, q: Pt[]) => {
    // corners go round: each side faces out to the right or the left of its direction, the same for all
    const area = q.reduce((sum, c, i) => sum + c.x * q[(i + 1) % q.length].y - q[(i + 1) % q.length].x * c.y, 0);
    for (let i = 0; i < q.length; i++) out.push({ a: q[i], b: q[(i + 1) % q.length], t: 0, item: it, out: area > 0 ? -1 : 1 });
  };
  for (const it of p.items) {
    if (isWallItem(it) || (!OBSTACLE_KINDS.has(it.kind) && it.kind !== 'stair')) continue;
    for (const q of footprint(it)) sides(it, q);
  }
  // a stair coming up from below: its hole and balustrade stand in this floor
  for (const it of arrivalsOf(p)) for (const q of stairVoids(it)) sides(it, q);
  return out;
}
export interface Narrow { from: Obstacle; to: Obstacle; width: number; length: number; area: Pt[] }
/** Where visitors have less clear space than the plan's passage width for longer than its allowed narrow stretch (a
 *  passage, a doorway): from each face of every wall and object straight out to the nearest wall or object across;
 *  the stretches where that is narrower, joined along the face whatever stands across (a row of vitrines counts as
 *  one). Clear = between the faces. */
export function narrows(p: Plan): Narrow[] {
  const min = p.passage ?? PASSAGE; const allowed = p.narrow ?? NARROW; const step = 0.1;
  const obs = obstacles(p);
  const found: Narrow[] = [];
  const cross = (u: Pt, v: Pt) => u.x * v.y - u.y * v.x;
  for (const A of obs) {
    const l = Math.hypot(A.b.x - A.a.x, A.b.y - A.a.y); if (l < 0.05) continue;
    const d = { x: (A.b.x - A.a.x) / l, y: (A.b.y - A.a.y) / l };
    for (const side of A.item ? [A.out!] : ([1, -1] as const)) {
      const n = { x: -d.y * side, y: d.x * side };
      let run: { q: Pt; h: Pt; c: number; to: Obstacle; u: number }[] = []; let miss = 0;
      const close = () => {
        if (run.length) {
          const length = run[run.length - 1].u - run[0].u + step;
          if (length > allowed + 1e-6) {
            const count = new Map<Obstacle, number>(); for (const r of run) count.set(r.to, (count.get(r.to) ?? 0) + 1);
            const to = [...count].sort((x, y) => y[1] - x[1])[0][0];
            const f = run[0]; const e = run[run.length - 1];
            found.push({ from: A, to, width: Math.min(...run.map((r) => r.c)), length, area: [f.q, e.q, e.h, f.h] });
          }
        }
        run = [];
      };
      for (let u = step / 2; u < l; u += step) {
        const q = { x: A.a.x + d.x * u + n.x * A.t / 2, y: A.a.y + d.y * u + n.y * A.t / 2 };
        // the nearest obstacle straight out from this face
        let best: { s: number; B: Obstacle; h: Pt } | null = null;
        for (const B of obs) {
          if (B === A || (A.item && B.item === A.item)) continue;
          const r = { x: B.b.x - B.a.x, y: B.b.y - B.a.y };
          const den = cross(n, r); if (Math.abs(den) < 1e-9) continue;
          const w = { x: B.a.x - q.x, y: B.a.y - q.y };
          const s = cross(w, r) / den; const v = cross(w, n) / den;
          if (v < 0 || v > 1 || s <= 0.005) continue;
          // to B's face: its half thickness along the ray
          const lb = Math.hypot(r.x, r.y); const cos = Math.abs(n.x * (-r.y / lb) + n.y * (r.x / lb));
          const sf = s - (B.t / 2) / Math.max(cos, 0.2);
          if (!best || sf < best.s) best = { s: sf, B, h: { x: q.x + n.x * sf, y: q.y + n.y * sf } };
        }
        // a gap nobody fits through (between two vitrines in a row) doesn't end the stretch
        if (best && best.s > 0.01 && best.s < min - 1e-6) { run.push({ q, h: best.h, c: best.s, to: best.B, u }); miss = 0; }
        else if ((miss += step) > GAP_PASS) close();
      }
      close();
    }
  }
  // each place found from both sides: the longer reading of a pair kept
  const key = (o: Obstacle) => o.wall?.id ?? o.item!.id;
  const keep = new Map<string, Narrow>();
  for (const f of found) {
    const k = [key(f.from), key(f.to)].sort().join('|');
    const had = keep.get(k);
    if (!had || f.length > had.length) keep.set(k, f);
  }
  return [...keep.values()];
}

/** What a curator would check: works too close together or overlapping, past a wall's end, over a door or a window,
 *  above the wall; more light than a work should get, direct sun; objects in each other or in a wall; a vitrine too
 *  small for its contents, a work wider than its plinth. */
/** a text panel's or a label's lines as drawn (scene.ts textTexture) on a canvas W × H px: the heading, then the text,
 *  word-wrapped; `picture` = the height its picture takes above them (a panel about an entry). `cut`: what does not
 *  fit — lines below the panel's foot, or a word wider than the panel (owner 2026-12-13: warn when a text is cut) */
export type TextLine = { s: string; x: number; y: number; px: number; weight: string };
export const textFont = (px: number, weight: string) => `${weight} ${px}px Georgia, 'Times New Roman', serif`;
/** the lettering's sizes to choose from (× the usual), and the steps "as large as fits" tries, largest first */
export const TEXT_SIZES = [{ k: 0.8, label: 'S' }, { k: 1, label: 'M' }, { k: 1.25, label: 'L' }] as const;
export const FIT_STEPS = [1, 0.92, 0.85, 0.78, 0.72, 0.66, 0.6, 0.55];
/** a lettering colour that reads on a panel: near-black on a light one, white on a dark one */
export function inkOn(panel: string | undefined): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(panel ?? '#ffffff');
  if (!m) return '#1d1d1f';
  const lin = (h: string) => { const c = parseInt(h, 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(m[1]) + 0.7152 * lin(m[2]) + 0.0722 * lin(m[3]);
  return L > 0.22 ? '#1d1d1f' : '#ffffff';
}
/** the lines as drawn: at the chosen size, or else at the largest step that fits (cut only when even the smallest
 *  doesn't) */
export function textLayout(it: WallItem, W: number, H: number, measure: (font: string, s: string) => number, picture = 0): { lines: TextLine[]; cut: boolean; k: number } {
  if (it.size) return { ...layoutAt(it, W, H, measure, picture, it.size), k: it.size };
  let r = layoutAt(it, W, H, measure, picture, 1); let k = 1;
  for (const step of FIT_STEPS.slice(1)) { if (!r.cut) break; k = step; r = layoutAt(it, W, H, measure, picture, step); }
  return { ...r, k };
}
function layoutAt(it: WallItem, W: number, H: number, measure: (font: string, s: string) => number, picture: number, k: number): { lines: TextLine[]; cut: boolean } {
  const pad = W * 0.06; const small = it.kind === 'label'; const max = W - 2 * pad; const centre = it.align === 'center';
  const lines: TextLine[] = []; let y = pad + picture; let cut = false;
  const block = (s: string, px: number, weight: string) => {
    const font = textFont(px, weight);
    for (const para of s.split('\n')) {
      let line = '';
      const put = (t: string) => {
        const tw = measure(font, t);
        lines.push({ s: t, x: centre ? Math.max(pad, (W - tw) / 2) : pad, y, px, weight }); if (tw > W - pad) cut = true; y += px * 1.3;
      };
      for (const word of para.split(/\s+/)) {
        const t = line ? `${line} ${word}` : word;
        if (measure(font, t) > max && line) { put(line); line = word; } else line = t;
      }
      put(line);
    }
  };
  const base = (W / (small ? 16 : 24)) * k;
  if (it.title) { block(it.title, base * (small ? 1.1 : 1.7), '600'); y += base * 0.5; }
  if (it.text) block(it.text, base, '400');
  // the last line's letters end about 1.1 px-heights below its top; past the canvas's foot they are cut
  const last = lines.at(-1);
  if (last && last.y + last.px * 1.1 > H) cut = true;
  return { lines, cut };
}
/** does a text panel's or a label's text fit? Measured on a canvas at 1,000 px across (the layout scales with the width);
 *  a panel about an entry keeps its picture's place (at most 45 % of the height — the most it can take) */
let measurer: CanvasRenderingContext2D | null | undefined;
/** the height (m) a text panel or label needs for its whole text at its chosen size (fitting: the usual size),
 *  its width kept — "Make it fit"; null when no height up to 4× would do (a word wider than the panel) */
export function heightToFit(it: WallItem): number | null {
  const want = { ...it, size: it.size ?? 1 };
  for (let h = it.h; h <= it.h * 4 + 1e-9; h += 0.01) if (!textCut({ ...want, h })) return Math.round(h * 100) / 100;
  return null;
}
export function textCut(it: WallItem): boolean { return textFit(it).cut; }
/** cut, and the size the lettering is drawn at (× the usual: below 1 when shrunk to fit) */
export function textFit(it: WallItem): { cut: boolean; k: number } {
  if ((it.kind !== 'text' && it.kind !== 'label') || (!it.title && !it.text)) return { cut: false, k: it.size ?? 1 };
  if (measurer === undefined) measurer = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  const g = measurer; if (!g) return { cut: false, k: it.size ?? 1 };
  const W = 1000; const H = W * it.h / it.w;
  const picture = it.entry?.image ? H * 0.45 + W * 0.06 * 0.6 : 0;
  const r = textLayout(it, W, H, (font, s) => { g.font = font; return g.measureText(s).width; }, picture);
  return { cut: r.cut, k: r.k };
}

export function checks(p: Plan): Issue[] {
  const out: Issue[] = []; const gap = p.gap ?? GAP; const L = { ...LIGHT, ...p.light };
  const say = (it: Item, text: string) => out.push({ id: it.id, text: `“${nameOf(it)}”: ${text}` });
  for (const w of p.walls) {
    const l = len(w); const H = wallHeight(p, w);
    for (const side of [1, -1] as const) {
      const on = p.items.filter((x): x is WallItem => isWallItem(x) && x.wall === w.id && x.side === side)
        .map((it) => ({ it, ...outerOf(it) })).sort((a, b) => a.it.at - b.it.at);
      for (const { it, w: ow, h: oh } of on) {
        const u0 = it.at - ow / 2; const u1 = it.at + ow / 2; const v0 = it.y - oh / 2; const v1 = it.y + oh / 2;
        if (u0 < 0.1 || u1 > l - 0.1) say(it, `reaches past the end of wall ${p.walls.indexOf(w) + 1}`);
        if (v1 > H - 0.05) say(it, `reaches above the wall (${cm(H)} high)`);
        if (v0 < 0.05) say(it, 'touches the floor');
        for (const o of p.openings.filter((x) => x.wall === w.id)) {
          const b0 = o.kind === 'window' ? o.sill ?? 0.9 : 0; const b1 = b0 + o.h;
          if (u1 > o.at - o.w / 2 && u0 < o.at + o.w / 2 && v1 > b0 && v0 < b1) say(it, `covers the ${o.kind}`);
        }
      }
      // spacing between works (and texts); labels only when they overlap something
      const big = on.filter((x) => x.it.kind !== 'label');
      for (let i = 1; i < big.length; i++) {
        const a = big[i - 1]; const b = big[i];
        const space = (b.it.at - b.w / 2) - (a.it.at + a.w / 2);
        const vert = b.it.y + b.h / 2 > a.it.y - a.h / 2 && b.it.y - b.h / 2 < a.it.y + a.h / 2;
        if (space < 0 && vert) say(b.it, `overlaps “${nameOf(a.it)}”`);
        else if (space < gap - 0.005 && a.it.kind === 'work' && b.it.kind === 'work') say(b.it, `only ${cm(Math.max(0, space))} from “${nameOf(a.it)}” (the plan asks for ${cm(gap)})`);
      }
      for (const lab of on.filter((x) => x.it.kind === 'label')) {
        for (const o of big) {
          if (Math.abs(lab.it.at - o.it.at) < (lab.w + o.w) / 2 && Math.abs(lab.it.y - o.it.y) < (lab.h + o.h) / 2) say(lab.it, `overlaps “${nameOf(o.it)}”`);
        }
      }
    }
  }
  const floor = p.items.filter((x): x is FloorItem => !isWallItem(x) && !onCeiling(x) && x.kind !== 'visitor');
  const any = (A: Pt[][], B: Pt[][]) => A.some((x) => B.some((y) => overlaps(x, y)));
  for (let i = 0; i < floor.length; i++) {
    const a = floor[i]; const A = footprint(a);
    for (let j = i + 1; j < floor.length; j++) if (any(A, footprint(floor[j]))) say(floor[j], `stands in “${nameOf(a)}”`);
    for (const w of p.walls) if (any(A, [wallOutline(w)])) { say(a, `stands in wall ${p.walls.indexOf(w) + 1}`); break; }
    if (a.kind === 'vitrine') {
      const v = layoutVitrine(a);
      if (!v.fits) say(a, `its contents don't fit (they need ${cm(v.need)} of depth and the full width — make it larger or take something out)`);
    }
    if (a.kind === 'plinth' && a.work && (a.work.w > a.w + 0.001 || a.work.d > a.d + 0.001)) say(a, 'the work is larger than its plinth');
  }
  // stairs: a floor above to lead to, room to step on at the foot
  const here = viewLevel(p);
  for (const st of p.items) {
    if (isWallItem(st) || st.kind !== 'stair') continue;
    if (!levelAbove(p, here)) say(st, 'leads to no floor — add a floor above (“+ Floor” over the plan) or take the stair out');
    for (const e of stairOf(st).entries) {
      const zone = wayZone(st, e.a, e.b, 1.2);
      const w = p.walls.find((x) => overlaps(zone, wallOutline(x)));
      const o = floor.find((x) => x !== st && !onCeiling(x) && footprint(x).some((q) => overlaps(zone, q)));
      if (w) say(st, `wall ${p.walls.indexOf(w) + 1} stands in the way onto it — leave 1.2 m clear at its foot`);
      else if (o) say(st, `“${nameOf(o)}” stands in the way onto it — leave 1.2 m clear at its foot`);
    }
  }
  // stairs coming up from the floor below: their hole free of walls, room to step off at the top
  for (const st of arrivalsOf(p)) {
    const holes = stairVoids(st);
    for (const w of p.walls) if (holes.some((h) => overlaps(h, wallOutline(w)))) out.push({ id: st.id, also: w.id, text: `Wall ${p.walls.indexOf(w) + 1} stands in the stairwell of the stair from ${levelName(p, levelBelow(p, here)?.id ?? GROUND)} — move the wall or the stair` });
    for (const e of stairOf(st).exits) {
      const zone = wayZone(st, e.a, e.b, 1.2);
      const w = p.walls.find((x) => overlaps(zone, wallOutline(x)));
      const o = floor.find((x) => !onCeiling(x) && footprint(x).some((q) => overlaps(zone, q)));
      if (w) out.push({ id: st.id, also: w.id, text: `Wall ${p.walls.indexOf(w) + 1} blocks the way off the stair from ${levelName(p, levelBelow(p, here)?.id ?? GROUND)} — leave 1.2 m clear at its top` });
      else if (o) out.push({ id: st.id, also: o.id, text: `“${nameOf(o)}” blocks the way off the stair from ${levelName(p, levelBelow(p, here)?.id ?? GROUND)} — leave 1.2 m clear at its top` });
    }
  }
  // heights for children and wheelchair users — checked once such visitors are in the plan
  const low = new Set(p.items.filter((x) => x.kind === 'visitor').map((x) => whoOf(x as FloorItem)).filter((w) => w !== 'adult'));
  if (low.size) {
    const whom = low.has('wheelchair') && low.has('child') ? 'a wheelchair user or a child' : low.has('wheelchair') ? 'a wheelchair user' : 'a child';
    for (const it of p.items) {
      if (it.kind === 'vitrine' && it.h > CASE_TOP + 0.005) say(it, `its top is ${cm(it.h)} high — ${whom} sees into a case only up to about ${cm(CASE_TOP)}`);
      if (low.has('wheelchair') && isWallItem(it) && (it.kind === 'text' || it.kind === 'label')) {
        const top = it.y + it.h / 2; const bottom = it.y - it.h / 2;
        if (top > TEXT_HIGH + 0.005) say(it, `reaches up to ${cm(top)} — read from a wheelchair, a text should stay between ${cm(TEXT_LOW)} and ${cm(TEXT_HIGH)}`);
        else if (bottom < TEXT_LOW - 0.005) say(it, `starts ${cm(bottom)} above the floor — read from a wheelchair, a text should stay between ${cm(TEXT_LOW)} and ${cm(TEXT_HIGH)}`);
      }
    }
  }
  // light: what the works get, and direct sun
  for (const it of p.items) {
    const isWork = (it.kind === 'work' && !!it.entry) || (it.kind === 'plinth' && !!it.entry) || (it.kind === 'vitrine' && !!it.entries?.length);
    if (!isWork) continue;
    const lx = luxOf(p, it);
    if (lx.total > lx.limit * 1.15) {
      const why = [lx.room > lx.limit ? `the room light alone gives ≈ ${Math.round(lx.room)}: lower Brightness` : '', lx.spot > 0 ? `its spotlight adds ${Math.round(lx.spot)}: dim it` : ''].filter(Boolean).join('; ');
      say(it, `≈ ${Math.round(lx.total)} lux on it — ${it.kind === 'vitrine' ? 'what is in it' : 'it'} should get at most ${lx.limit} lux${why ? ` (${why})` : ''}`);
    }
    // the light in a year (lux hours, CIE 157): through the opening hours, the days open
    const ex = exposure(p, it);
    if (ex.limit !== null && ex.luxHours > ex.limit * 1.05) say(it, `≈ ${lxh(ex.luxHours)} a year — ${it.kind === 'vitrine' ? 'what is in it' : 'it'} should get at most ${lxh(ex.limit)} (less light, shorter hours, or show it for part of the year)`);
    if (L.daylight > 0) {
      const hours = sunHours(p, it);
      if (hours.length) say(it, `direct sunlight ${hours.join(', ')} — far more than any work should get; move it or plan blinds`);
    }
  }
  // ceiling lights past the most the 3D view lights: dark
  const litLamps = new Set(lamps(p).map((l) => l.id));
  for (const it of p.items) if (it.kind === 'light' && !litLamps.has(it.id)) say(it, `not lit — at most ${String(MAX_LAMPS)} lights light the rooms; take some out or make the others brighter`);
  // texts that don't fit their panel or label: the end is cut off
  for (const it of p.items) if (isWallItem(it) && textCut(it)) say(it, `its text doesn't fit — the end is cut off (make the ${it.kind === 'label' ? 'label' : 'panel'} larger or the text shorter)`);
  // room texts written from the records and not yet checked
  for (const it of p.items) if (isWallItem(it) && it.kind === 'text' && it.draft) say(it, 'a draft written from the records — read and check it (its panel: “Checked”) before it is printed');
  const wn = (w: Wall) => p.walls.indexOf(w) + 1;
  for (let i = 0; i < p.walls.length; i++) for (let j = i + 1; j < p.walls.length; j++) {
    const c = coveredBy(p.walls[i], p.walls[j]);
    if (c) out.push({ id: p.walls[i].id, also: p.walls[j].id, text: `Walls ${i + 1} and ${j + 1} lie on each other over ${cm(c[1] - c[0])} — erase one of them or shorten it` });
  }
  const obName = (o: Obstacle) => (o.wall ? `wall ${wn(o.wall)}` : `“${nameOf(o.item!)}”`);
  for (const n of narrows(p)) {
    const [x, y] = [obName(n.from), obName(n.to)];
    const both = n.from.wall && n.to.wall ? `Walls ${Math.min(wn(n.from.wall), wn(n.to.wall))} and ${Math.max(wn(n.from.wall), wn(n.to.wall))}` : `${x[0].toUpperCase()}${x.slice(1)} and ${y}`;
    out.push({ id: (n.from.item ?? n.from.wall)!.id, also: (n.to.item ?? n.to.wall)!.id, area: n.area,
      text: `${both}: only ${cm(n.width)} apart over ${cm(n.length)} — the plan asks for ${cm(p.passage ?? PASSAGE)} for visitors (narrower only for up to ${cm(p.narrow ?? NARROW)}, a passage)` });
  }
  return out;
}
/**
 * snapping a wall item while it is dragged (2026-12-13): along the wall to the wall's middle and to the middle between
 * its neighbours (equal gaps on both sides); its centre to a neighbour's centre height and to 1.55 m — each within
 * `near` metres. `guideAt` / `guideY`: where a guide is shown (null: nothing snapped that way).
 */
export function wallSnap(p: Plan, it: WallItem, at: number, y: number, near = 0.05): { at: number; y: number; guideAt: number | null; guideY: number | null } {
  const w = p.walls.find((x) => x.id === it.wall);
  if (!w) return { at, y, guideAt: null, guideY: null };
  const others = p.items.filter((x): x is WallItem => isWallItem(x) && x.id !== it.id && x.wall === it.wall && x.side === it.side && x.kind !== 'label');
  const ats = [len(w) / 2];
  const left = others.filter((x) => x.at < at).sort((a, b) => b.at - a.at)[0];
  const right = others.filter((x) => x.at > at).sort((a, b) => a.at - b.at)[0];
  if (left && right) ats.push((left.at + outerOf(left).w / 2 + right.at - outerOf(right).w / 2) / 2);
  const ys = [CENTRE_HEIGHT, ...others.map((x) => x.y)];
  const best = (v: number, cands: number[]) => {
    let b: number | null = null;
    for (const c of cands) if (Math.abs(c - v) <= near && (b === null || Math.abs(c - v) < Math.abs(b - v))) b = c;
    return b;
  };
  const ga = best(at, ats); const gy = best(y, ys);
  return { at: ga ?? at, y: gy ?? y, guideAt: ga, guideY: gy };
}
/** a wall item's distances to what is beside it on its wall (for dragging): to the left and right, in metres */
export function besides(p: Plan, it: WallItem): { left: number; right: number; leftOf: string; rightOf: string } {
  const w = p.walls.find((x) => x.id === it.wall)!; const o = outerOf(it);
  let left = it.at - o.w / 2; let right = len(w) - (it.at + o.w / 2); let leftOf = 'the wall\'s end'; let rightOf = 'the wall\'s end';
  for (const x of p.items) {
    if (!isWallItem(x) || x === it || x.wall !== it.wall || x.side !== it.side || x.kind === 'label') continue;
    const ox = outerOf(x);
    if (x.at < it.at) { const d = (it.at - o.w / 2) - (x.at + ox.w / 2); if (d < left) { left = d; leftOf = `“${nameOf(x)}”`; } }
    else { const d = (x.at - ox.w / 2) - (it.at + o.w / 2); if (d < right) { right = d; rightOf = `“${nameOf(x)}”`; } }
  }
  for (const op of p.openings.filter((x) => x.wall === it.wall)) {
    if (op.at < it.at) { const d = (it.at - o.w / 2) - (op.at + op.w / 2); if (d >= 0 && d < left) { left = d; leftOf = `the ${op.kind}`; } }
    else { const d = (op.at - op.w / 2) - (it.at + o.w / 2); if (d >= 0 && d < right) { right = d; rightOf = `the ${op.kind}`; } }
  }
  // as seen facing the wall: from side 1 the wall runs from left to right (a → b), from side −1 the other way
  return it.side === 1 ? { left, right, leftOf, rightOf } : { left: right, right: left, leftOf: rightOf, rightOf: leftOf };
}

// ---- the visitors' route ------------------------------------------------------------------------------------------
export function routeRooms(p: Plan): Room[] {
  const byId = new Map(p.rooms.map((r) => [r.id, r]));
  const first = (p.route ?? []).map((id) => byId.get(id)).filter((r): r is Room => !!r);
  return [...first, ...p.rooms.filter((r) => !first.includes(r))];
}
/** the way from room to room: through the door or opening between them (in front of it on both sides), else straight */
export function routePath(p: Plan): Pt[] {
  const rs = routeRooms(p); const pts: Pt[] = [];
  rs.forEach((r, i) => {
    if (i === 0) { pts.push({ x: r.x, y: r.y }); return; }
    const a = rs[i - 1];
    let best: { d: number; via: Pt[] } | null = null;
    for (const o of p.openings) {
      if (o.kind === 'window') continue;
      const w = p.walls.find((x) => x.id === o.wall); if (!w) continue;
      const s1 = sideRoom(p, w, 1, o.at); const s2 = sideRoom(p, w, -1, o.at);
      const sa: 1 | -1 | null = s1?.id === a.id && s2?.id === r.id ? 1 : s2?.id === a.id && s1?.id === r.id ? -1 : null;
      if (!sa) continue;
      const pin = along(w, o.at, sa, w.t / 2 + 0.8); const pout = along(w, o.at, sa === 1 ? -1 : 1, w.t / 2 + 0.8);
      const d = Math.hypot(pin.x - a.x, pin.y - a.y) + Math.hypot(r.x - pout.x, r.y - pout.y);
      if (!best || d < best.d) best = { d, via: [pin, pout] };
    }
    if (best) pts.push(...best.via);
    pts.push({ x: r.x, y: r.y });
  });
  return pts;
}

// ---- visitors ----------------------------------------------------------------------------------------------------
/** Who a visitor is (owner 2026-12-12: children and wheelchair users, the heights of things checked for them): the
 *  figure's height range, footprint and eye height. A wheelchair takes about 0.7 × 1.2 m (SIA 500); seated eyes are at
 *  about 1.1–1.3 m, a child's of 7–8 years at about 1.1 m. */
export type Who = 'adult' | 'child' | 'wheelchair';
export const WHO: Record<Who, { name: string; h: [number, number]; w: number; d: number; eye: number }> = {
  adult: { name: 'Adult', h: [1.55, 1.88], w: 0.48, d: 0.3, eye: 1.6 },
  child: { name: 'Child', h: [1.05, 1.35], w: 0.36, d: 0.24, eye: 1.1 },
  wheelchair: { name: 'Wheelchair user', h: [1.25, 1.4], w: 0.7, d: 1.2, eye: 1.2 },
};
export const whoOf = (it: { who?: Who }): Who => it.who ?? 'adult';
/** heights for visitors who look from lower down (after the Smithsonian Guidelines for Accessible Exhibition Design):
 *  a case's top at most about 0.9 m to see into it seated or as a child; texts and labels between 1.0 and 1.7 m */
export const CASE_TOP = 0.9;  export const TEXT_LOW = 1.0; export const TEXT_HIGH = 1.7;

/** a visitor standing `dist` metres in front of a work, looking at it */
export function visitorAt(p: Plan, it: WallItem, dist: number, shift: number, h: number, color: string, who: Who = 'adult'): FloorItem | null {
  const w = p.walls.find((x) => x.id === it.wall); if (!w) return null;
  const f = frame(w); const nx = f.nx * it.side; const ny = f.ny * it.side;
  const q = along(w, it.at + shift, it.side, w.t / 2 + dist);
  const rot = (Math.atan2(nx, -ny) * 180) / Math.PI;
  return { id: uid(), kind: 'visitor', x: snap(q.x, 0.01), y: snap(q.y, 0.01), rot: turnOf(rot), w: WHO[who].w, d: WHO[who].d, h, color, ...(who !== 'adult' ? { who } : {}) };
}
/** where a visitor may stand to look at a placed entry (owner 2026-12-12: visitors move about and look at the works):
 *  in front of a work on a wall, around a plinth or a vitrine — with the point they look at */
export interface Spot { x: number; y: number; at: Pt; id: string }
export function strollSpots(p: Plan): Spot[] {
  const out: Spot[] = [];
  for (const it of p.items) {
    if (isWallItem(it)) {
      if (it.kind !== 'work' || !it.entry) continue;
      const w = p.walls.find((x) => x.id === it.wall); if (!w) continue;
      const face = along(w, it.at, it.side, w.t / 2);
      for (const shift of [-0.4, 0, 0.4]) {
        const q = along(w, it.at + shift * Math.min(1, outerOf(it).w), it.side, w.t / 2 + Math.max(1.2, outerOf(it).w * 0.9));
        out.push({ x: q.x, y: q.y, at: face, id: it.id });
      }
    } else if ((it.kind === 'plinth' && it.entry) || (it.kind === 'vitrine' && it.entries?.length)) {
      const r = Math.max(it.w, it.d) / 2 + 0.7;
      for (let k = 0; k < 4; k++) {
        const a = ((it.rot ?? 0) * Math.PI) / 180 + (k * Math.PI) / 2;
        out.push({ x: it.x + Math.cos(a) * r, y: it.y + Math.sin(a) * r, at: { x: it.x, y: it.y }, id: it.id });
      }
    }
  }
  // not inside a wall or an object
  return out.filter((q) => !p.walls.some((w) => overlaps(corners({ ...q, w: 0.5, d: 0.5 }), wallOutline(w)))
    && !p.items.some((x) => !isWallItem(x) && !onCeiling(x) && x.kind !== 'visitor' && overlaps(corners({ ...q, w: 0.4, d: 0.4 }), corners(x as FloorItem))));
}
/** can the museum cat go straight from a to b: through doors, openings and windows it can leap into (sill up to 1.3 m),
 *  under benches and barriers, round plinths and vitrines */
export function catCanGo(p: Plan, a: Pt, b: Pt): boolean {
  for (const w of p.walls) {
    if (!crosses(a, b, w.a, w.b)) continue;
    const f = frame(w); const den = (b.x - a.x) * f.nx + (b.y - a.y) * f.ny;
    if (Math.abs(den) < 1e-9) return false;
    const t = ((w.a.x - a.x) * f.nx + (w.a.y - a.y) * f.ny) / den;
    const at = (a.x + (b.x - a.x) * t - w.a.x) * f.ux + (a.y + (b.y - a.y) * t - w.a.y) * f.uy;
    if (!p.openings.some((o) => o.wall === w.id && Math.abs(at - o.at) < o.w / 2 - 0.1 && (o.kind !== 'window' || (o.sill ?? 0.9) <= 1.3))) return false;
  }
  const l = Math.hypot(b.x - a.x, b.y - a.y); if (l < 0.01) return true;
  const path = corners({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: l, d: 0.2, rot: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI });
  return !p.items.some((x) => (x.kind === 'plinth' || x.kind === 'vitrine') && overlaps(path, corners(x as FloorItem)));
}
/** the cat's way-points beside every door, opening and low window (so it finds its way out and in again) */
export function catDoors(p: Plan): Pt[] {
  return p.openings.flatMap((o) => {
    const w = p.walls.find((x) => x.id === o.wall);
    if (!w || (o.kind === 'window' && (o.sill ?? 0.9) > 1.3)) return [];
    return [1, -1].map((s) => along(w, o.at, s as 1 | -1, w.t / 2 + 0.6));
  });
}
/** can one walk straight from a to b: through doors and openings, not through walls or objects on the floor */
export function walkable(p: Plan, a: Pt, b: Pt): boolean {
  if (!clear(p, a, b, true)) return false;
  const l = Math.hypot(b.x - a.x, b.y - a.y); if (l < 0.01) return true;
  const path = corners({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: l, d: 0.45, rot: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI });
  return !p.items.some((x) => !isWallItem(x) && !onCeiling(x) && x.kind !== 'visitor' && overlaps(path, corners(x as FloorItem)));
}
/** n visitors in front of the plan's works (or in the rooms when there are none), never in each other */
export function scatterVisitors(p: Plan, n: number): FloorItem[] {
  const works = p.items.filter((x): x is WallItem => isWallItem(x) && x.kind === 'work');
  const out: FloorItem[] = []; let tries = 0;
  while (out.length < n && tries < n * 30) {
    tries++;
    // mostly adults, some children, now and then a wheelchair user
    const r0 = Math.random(); const who: Who = r0 < 0.15 ? 'child' : r0 < 0.23 ? 'wheelchair' : 'adult';
    const h = WHO[who].h[0] + Math.random() * (WHO[who].h[1] - WHO[who].h[0]); const color = VISITOR_COLORS[Math.floor(Math.random() * VISITOR_COLORS.length)];
    let v: FloorItem | null = null;
    if (works.length) {
      const it = works[Math.floor(Math.random() * works.length)];
      v = visitorAt(p, it, Math.max(1.2, outerOf(it).w * 0.9) + Math.random() * 1.2, (Math.random() - 0.5) * Math.min(1.6, outerOf(it).w + 0.6), snap(h, 0.01), color, who);
    } else if (p.rooms.length) {
      const r = p.rooms[Math.floor(Math.random() * p.rooms.length)];
      v = { id: uid(), kind: 'visitor', x: snap(r.x + (Math.random() - 0.5) * 4, 0.01), y: snap(r.y + (Math.random() - 0.5) * 3, 0.01), rot: turnOf(Math.random() * 360), w: WHO[who].w, d: WHO[who].d, h: snap(h, 0.01), color, ...(who !== 'adult' ? { who } : {}) };
    }
    if (!v) break;
    const blocked = [...p.items, ...out].some((x) => !isWallItem(x) && !onCeiling(x) && overlaps(corners({ ...v!, w: Math.max(0.6, v!.w + 0.12), d: Math.max(0.6, v!.d + 0.1) }), corners(x as FloorItem)))
      || p.walls.some((w) => overlaps(corners({ ...v!, w: 0.5, d: 0.5 }), wallOutline(w)));
    if (!blocked) out.push(v);
  }
  return out;
}

// ---- floors and stairs (owner 2026-12-14: "add floors connected with stairs to a museum") ---------------------------
// One plan holds every floor: walls, rooms and floor objects carry their floor's id (`floor`, absent = the ground
// floor); openings and what hangs on a wall follow their wall. The panel and the floor plan work on one floor at a time
// — a plan of that floor alone (levelPlan), whose changes go back into the whole (mergeLevel); the 3D view stacks them.
export const GROUND = '';
export const GROUND_NAME = 'Ground floor';
/** the floors from the ground up: the ground floor first (id '') */
export function levels(p: Plan): Level[] { return [{ id: GROUND, name: GROUND_NAME }, ...(p.floors ?? [])]; }
export const levelName = (p: Plan, id: string) => levels(p).find((l) => l.id === id)?.name ?? GROUND_NAME;
/** an ordinal name for a new floor: 1st floor, 2nd floor … */
export function floorName(k: number): string {
  const suf = k % 100 >= 11 && k % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][k % 10] ?? 'th';
  return `${String(k)}${suf} floor`;
}
const fl = (x: { floor?: string }) => x.floor ?? GROUND;
/** the floor a wall, room, opening or object is on */
export function floorOfItem(p: Plan, it: Item): string {
  if (!isWallItem(it)) return fl(it);
  const w = p.walls.find((x) => x.id === it.wall); return w ? fl(w) : GROUND;
}
export function floorOfOpening(p: Plan, o: Opening): string { const w = p.walls.find((x) => x.id === o.wall); return w ? fl(w) : GROUND; }
export const floorOfWall = (w: Wall) => fl(w);
export const floorOfRoom = (r: Room) => fl(r);
/** the thickness of the floors between storeys (the plan's roof setting, as the roof) */
export const slabOf = (p: Plan) => p.roof ?? ROOF;
/** how high a floor's rooms are: its own height (else the plan's), or its highest room's */
export function storeyHeight(p: Plan, id: string): number {
  const own = id === GROUND ? p.wallHeight : (p.floors ?? []).find((f) => f.id === id)?.h ?? p.wallHeight;
  return Math.max(own, ...p.rooms.filter((r) => fl(r) === id && r.h).map((r) => r.h!));
}
/** how far a floor lies above the ground: the storeys under it with their floors between */
export function levelZ(p: Plan, id: string): number {
  let z = 0;
  for (const l of levels(p)) { if (l.id === id) return z; z += storeyHeight(p, l.id) + slabOf(p); }
  return 0;
}
/** the floor above (null on the top floor) */
export function levelAbove(p: Plan, id: string): Level | null { const ls = levels(p); const i = ls.findIndex((l) => l.id === id); return i >= 0 && i + 1 < ls.length ? ls[i + 1] : null; }
export function levelBelow(p: Plan, id: string): Level | null { const ls = levels(p); const i = ls.findIndex((l) => l.id === id); return i > 0 ? ls[i - 1] : null; }

const arrivalsMap = new WeakMap<Plan, FloorItem[]>();
const levelOfView = new WeakMap<Plan, string>();
const LISTS_ = ['walls', 'openings', 'rooms', 'items', 'route'] as const;
/**
 * One floor as a plan of its own (written into `into` when given — a plan object kept by the panel): that floor's walls
 * with their openings and what hangs on them, its rooms and objects, the route through its rooms; its rooms' height as
 * wallHeight. The elements are the whole plan's own (changing one changes it there); the lists are the floor's.
 */
export function levelPlan(p: Plan, id: string, into?: Plan): Plan {
  const v = (into ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(v)) if (!(k in p) && !(LISTS_ as readonly string[]).includes(k)) delete v[k];
  for (const [k, x] of Object.entries(p)) if (!(LISTS_ as readonly string[]).includes(k)) v[k] = x;
  const walls = p.walls.filter((w) => fl(w) === id); const wid = new Set(walls.map((w) => w.id));
  const rooms = p.rooms.filter((r) => fl(r) === id); const rid = new Set(rooms.map((r) => r.id));
  v.walls = walls;
  v.openings = p.openings.filter((o) => wid.has(o.wall));
  v.rooms = rooms;
  v.items = p.items.filter((it) => (isWallItem(it) ? wid.has(it.wall) : fl(it) === id));
  if (p.route) v.route = p.route.filter((r) => rid.has(r)); else delete v.route;
  if (id !== GROUND) v.wallHeight = (p.floors ?? []).find((f) => f.id === id)?.h ?? p.wallHeight;
  const view = v as unknown as Plan;
  const below = levelBelow(p, id);
  arrivalsMap.set(view, below ? p.items.filter((x): x is FloorItem => !isWallItem(x) && x.kind === 'stair' && fl(x) === below.id) : []);
  levelOfView.set(view, id);
  return view;
}
/** the stairs coming up into a floor from the one below (their holes are in this floor) */
export const arrivalsOf = (v: Plan): FloorItem[] => arrivalsMap.get(v) ?? [];
/** the floor a plan made by levelPlan shows (the ground floor for a whole plan) */
export const viewLevel = (v: Plan): string => levelOfView.get(v) ?? GROUND;
/** a list's elements of one floor replaced by those of its plan — in their places, so nothing moves that didn't change */
function mergeList<T>(old: T[], mine: (x: T) => boolean, now: T[]): T[] {
  const out: T[] = []; let k = 0;
  for (const x of old) { if (!mine(x)) out.push(x); else if (k < now.length) out.push(now[k++]); }
  while (k < now.length) out.push(now[k++]);
  return out;
}
/** a floor's plan (levelPlan) back into the whole plan: its lists, the settings, its height */
export function mergeLevel(p: Plan, v: Plan, id: string): void {
  const tag = (x: { floor?: string }) => { if (id) x.floor = id; else delete x.floor; };
  v.walls.forEach(tag); v.rooms.forEach(tag); v.items.forEach((it) => { if (!isWallItem(it)) tag(it); });
  const mineWalls = new Set([...p.walls.filter((w) => fl(w) === id).map((w) => w.id), ...v.walls.map((w) => w.id)]);
  const roomsBefore = new Set(p.rooms.filter((r) => fl(r) === id).map((r) => r.id));
  p.walls = mergeList(p.walls, (w) => fl(w) === id, v.walls);
  p.openings = mergeList(p.openings, (o) => mineWalls.has(o.wall), v.openings);
  p.rooms = mergeList(p.rooms, (r) => fl(r) === id, v.rooms);
  p.items = mergeList(p.items, (it) => (isWallItem(it) ? mineWalls.has(it.wall) : fl(it) === id), v.items);
  // the route: this floor's rooms in the floor's order, where they were among the others'
  if (v.route || p.route) {
    const mine = new Set([...roomsBefore, ...v.rooms.map((r) => r.id)]);
    p.route = mergeList(p.route ?? [], (r) => mine.has(r), v.route ?? []);
    if (!p.route.length && !v.route) delete p.route;
  }
  const pr = p as unknown as Record<string, unknown>; const vr = v as unknown as Record<string, unknown>;
  // the floors' list belongs to the whole plan (changed there, never through a floor's plan)
  for (const k of Object.keys(pr)) if (!(LISTS_ as readonly string[]).includes(k) && k !== 'wallHeight' && k !== 'floors' && !(k in vr)) delete pr[k];
  for (const [k, x] of Object.entries(vr)) if (!(LISTS_ as readonly string[]).includes(k) && k !== 'wallHeight' && k !== 'floors') pr[k] = x;
  if (id === GROUND) p.wallHeight = v.wallHeight;
  else {
    const f = (p.floors ?? []).find((x) => x.id === id);
    if (f) { if (Math.abs(v.wallHeight - p.wallHeight) > 1e-6) f.h = v.wallHeight; else delete f.h; }
  }
}
/** a new floor above the top one; `copyWalls`: with the outer walls (and windows) of the floor below — the building goes up */
export function addLevel(p: Plan, copyWalls: boolean): Level {
  const ls = levels(p); const below = ls[ls.length - 1];
  const f: Level = { id: uid(), name: floorName(ls.length) };
  p.floors = [...(p.floors ?? []), f];
  if (copyWalls) {
    const map = new Map<string, string>();
    for (const w of p.walls.filter((x) => fl(x) === below.id && !x.free)) {
      const nw: Wall = { id: uid(), a: { ...w.a }, b: { ...w.b }, t: w.t, floor: f.id, ...(w.color ? { color: w.color } : {}), ...(w.color2 ? { color2: w.color2 } : {}) };
      map.set(w.id, nw.id); p.walls.push(nw);
    }
    for (const o of p.openings.filter((x) => x.kind === 'window' && map.has(x.wall))) p.openings.push({ ...o, id: uid(), wall: map.get(o.wall)! });
  }
  return f;
}
/** a floor taken out with everything on it (and the stairs up to it lose their way: they stay, warned) */
export function removeLevel(p: Plan, id: string): void {
  if (id === GROUND) return;
  const walls = new Set(p.walls.filter((w) => fl(w) === id).map((w) => w.id));
  const rooms = new Set(p.rooms.filter((r) => fl(r) === id).map((r) => r.id));
  p.walls = p.walls.filter((w) => !walls.has(w.id));
  p.openings = p.openings.filter((o) => !walls.has(o.wall));
  p.rooms = p.rooms.filter((r) => !rooms.has(r.id));
  p.items = p.items.filter((it) => (isWallItem(it) ? !walls.has(it.wall) : fl(it) !== id));
  if (p.route) p.route = p.route.filter((r) => !rooms.has(r));
  p.floors = (p.floors ?? []).filter((f) => f.id !== id);
  if (!p.floors.length) delete p.floors;
}

/** how high a stair climbs: to the floor above, else (the top floor) as high as a storey would be */
export function stairRise(p: Plan, it: FloorItem): number {
  const id = fl(it); const up = levelAbove(p, id);
  return Math.round((up ? levelZ(p, up.id) - levelZ(p, id) : storeyHeight(p, id) + slabOf(p)) * 1000) / 1000;
}
const shapeMemo = new Map<string, StairShape>();
/** a stair's steps, landings and hole (local coordinates; stairs.ts) — from its kind, width, rise (h) and mirroring */
export function stairOf(it: FloorItem): StairShape {
  const key = `${it.stair ?? 'straight'}|${String(it.flight ?? STAIR_WIDTH)}|${String(it.h)}|${it.flip ? 1 : 0}`;
  let s = shapeMemo.get(key);
  if (!s) { s = stairShape(it.stair ?? 'straight', it.flight ?? STAIR_WIDTH, it.h, !!it.flip); if (shapeMemo.size > 200) shapeMemo.clear(); shapeMemo.set(key, s); }
  return s;
}
/** every stair's rise and footprint brought in line with the floors (after floors, heights or a stair changed): true
 *  when one changed */
export function fitStairs(p: Plan): boolean {
  let changed = false;
  for (const it of p.items) {
    if (isWallItem(it) || it.kind !== 'stair') continue;
    const h = stairRise(p, it);
    if (Math.abs(it.h - h) > 1e-4) { it.h = h; changed = true; }
    const s = stairOf(it); const w = Math.round(s.w * 1000) / 1000; const d = Math.round(s.d * 1000) / 1000;
    if (Math.abs(it.w - w) > 1e-4 || Math.abs(it.d - d) > 1e-4) { it.w = w; it.d = d; changed = true; }
  }
  return changed;
}
/** a stair's hole in the floor above, in plan coordinates (convex outlines) */
export const stairVoids = (it: FloorItem): Pt[][] => stairOf(it).voids.map((v) => v.map((q) => toPlan(it, q)));
/** what an object takes of the floor, as convex outlines: a stair its steps' and hole's outlines, others their box */
export function footprint(it: FloorItem): Pt[][] {
  return it.kind === 'stair' ? stairVoids(it) : [corners(it.kind === 'barrier' ? { ...it, d: 0.05 } : it)];
}

// ---- cutting holes: convex outline minus convex outline --------------------------------------------------------------
/** the part of a convex polygon on the left of the line a → b (Sutherland–Hodgman against one edge) */
function clipHalf(poly: Pt[], a: Pt, b: Pt, keepLeft: boolean): Pt[] {
  const side = (q: Pt) => { const v = (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x); return keepLeft ? v : -v; };
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]; const q = poly[(i + 1) % poly.length]; const sp = side(p); const sq = side(q);
    if (sp >= 0) out.push(p);
    if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
  }
  return out;
}
const areaOf = (poly: Pt[]) => poly.reduce((s, c, i) => s + c.x * poly[(i + 1) % poly.length].y - poly[(i + 1) % poly.length].x * c.y, 0) / 2;
/** a convex polygon less a convex hole: convex pieces (the parts outside each of the hole's edges in turn) */
export function minusConvex(poly: Pt[], hole: Pt[]): Pt[][] {
  if (hole.length < 3 || Math.abs(areaOf(hole)) < 1e-6) return [poly];
  const h = areaOf(hole) > 0 ? hole : [...hole].reverse();   // anticlockwise in maths terms: inside is on the left
  const out: Pt[][] = []; let rest = poly;
  for (let i = 0; i < h.length && rest.length >= 3; i++) {
    const a = h[i]; const b = h[(i + 1) % h.length];
    const outside = clipHalf(rest, a, b, false);
    if (outside.length >= 3 && Math.abs(areaOf(outside)) > 1e-6) out.push(outside);
    rest = clipHalf(rest, a, b, true);
  }
  // nothing of the hole inside: the polygon whole
  if (rest.length < 3 || Math.abs(areaOf(rest)) < 1e-6) return out;
  return out;
}
/** outlines (each with a height) less holes: what is left as convex pieces */
export function minusHoles<T extends { poly: Pt[] }>(parts: T[], holes: Pt[][]): T[] {
  let cur = parts;
  for (const h of holes) cur = cur.flatMap((c) => minusConvex(c.poly, h).map((poly) => ({ ...c, poly })));
  return cur;
}

/** the floor in front of a way on or off a stair: `deep` metres out from its edge (plan coordinates) */
function wayZone(st: FloorItem, a: Pt, b: Pt, deep: number): Pt[] {
  // outward: away from the stair's middle
  const mx = (a.x + b.x) / 2; const my = (a.y + b.y) / 2; let nx = -(b.y - a.y); let ny = b.x - a.x;
  const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
  if (nx * -mx + ny * -my > 0) { nx = -nx; ny = -ny; }
  const shrink = 0.05;
  const ux = (b.x - a.x) / (Math.hypot(b.x - a.x, b.y - a.y) || 1); const uy = (b.y - a.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
  const a2 = { x: a.x + ux * shrink + nx * 0.02, y: a.y + uy * shrink + ny * 0.02 }; const b2 = { x: b.x - ux * shrink + nx * 0.02, y: b.y - uy * shrink + ny * 0.02 };
  return [a2, b2, { x: b2.x + nx * deep, y: b2.y + ny * deep }, { x: a2.x + nx * deep, y: a2.y + ny * deep }].map((q) => toPlan(st, q));
}
/** the checks of every floor: each floor's findings with its name in front (when there are floors), and the floor */
export function checksAll(p: Plan): (Issue & { level: string })[] {
  const ls = levels(p);
  return ls.flatMap((l) => checks(levelPlan(p, l.id)).map((x) => ({ ...x, level: l.id, text: ls.length > 1 ? `${l.name}: ${x.text}` : x.text })));
}
/** the works of every floor, in the floors' order (each floor in its route's order) */
export function worksAll(p: Plan): PlacedWork[] {
  const ls = levels(p);
  return ls.flatMap((l) => worksOf(levelPlan(p, l.id)).map((w) => (ls.length > 1 ? { ...w, where: `${l.name} · ${w.where}` } : w)));
}
export const panelsAll = (p: Plan) => levels(p).flatMap((l) => panelsOf(levelPlan(p, l.id)));
