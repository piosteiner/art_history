// An exhibition plan (backend 270, owner 2026-12-12): the floor plan in metres and what is placed in it. Plain JSON,
// saved whole (routes/site-exhibitions.js checks the same shape). Plan coordinates: x to the right, y downwards (as
// drawn); in 3D x stays x, y becomes z and the height is y.
import type { Artwork } from '../../types';

export interface Pt { x: number; y: number }
/** A wall from a to b, t thick; `color` paints its side 1 — to the right of a → b as drawn (the inside of a room drawn
 *  clockwise) —, `color2` its side −1;
 *  `free` = a free-standing wall (drawn thinner, no room around it needed). */
export interface Wall { id: string; a: Pt; b: Pt; t: number; h?: number; color?: string; color2?: string; free?: boolean }
/** A door, an opening or a window in a wall: centred `at` metres from the wall's start; a window starts at its sill. */
export interface Opening { id: string; wall: string; at: number; w: number; h: number; kind: 'door' | 'opening' | 'window'; sill?: number }
export interface Room { id: string; name: string; x: number; y: number }
/** What a placed entry keeps of the database (shown without asking the API again). */
export interface PlanEntry { ref: string; title: string; subtitle?: string | null; image?: string | null; url?: string | null }
/** On a wall: a work, a room text or a label — on side 1 or −1 (see Wall), centred `at` metres along, `y` metres high. */
export interface WallItem {
  id: string; kind: 'work' | 'text' | 'label'; wall: string; side: 1 | -1; at: number; y: number; w: number; h: number;
  entry?: PlanEntry | null; title?: string; text?: string; spot?: boolean; color?: string;
  /** a work: its size wasn't recorded (shown at a guess, marked) */
  guessed?: boolean;
}
/** On the floor: a plinth (with a work on it) or a vitrine (with entries inside) — centred at x, y, turned `rot` degrees. */
export interface FloorItem {
  id: string; kind: 'plinth' | 'vitrine'; x: number; y: number; rot?: number; w: number; d: number; h: number;
  entry?: PlanEntry | null; work?: { w: number; h: number; d: number; guessed?: boolean } | null; entries?: PlanEntry[];
  title?: string; text?: string; spot?: boolean; color?: string;
}
export type Item = WallItem | FloorItem;
/** The light: overall brightness 0–3, warmth in kelvin, daylight through the windows 0–3 at an hour, spotlights 0–3. */
export interface Light { ambient?: number; kelvin?: number; daylight?: number; hour?: number; spots?: number }
export interface Plan {
  v: 1; wallHeight: number; light?: Light; floorColor?: string; ceilingColor?: string;
  walls: Wall[]; openings: Opening[]; rooms: Room[]; items: Item[];
}

export const EMPTY: Plan = { v: 1, wallHeight: 4, walls: [], openings: [], rooms: [], items: [] };
export const LIGHT: Required<Light> = { ambient: 1, kelvin: 3500, daylight: 1, hour: 14, spots: 1 };
export const WALL_COLOR = '#f4f2ee';
export const FLOOR_COLOR = '#9a8f80';
export const CEILING_COLOR = '#fbfbfa';
/** museum practice: a picture's centre at about 1.55 m */
export const CENTRE_HEIGHT = 1.55;
export const OPENING_SIZE: Record<Opening['kind'], { w: number; h: number; sill?: number }> = {
  door: { w: 1, h: 2.2 }, opening: { w: 2, h: 2.6 }, window: { w: 1.4, h: 1.6, sill: 0.9 },
};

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
export const wallHeight = (p: Plan, w: Wall) => w.h ?? p.wallHeight;
export const snap = (v: number, step = 0.1) => Math.round(v / step) * step;
export const bounds = (p: Plan) => {
  const xs = p.walls.flatMap((w) => [w.a.x, w.b.x]); const ys = p.walls.flatMap((w) => [w.a.y, w.b.y]);
  return xs.length ? { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } : { x0: 0, y0: 0, x1: 10, y1: 8 };
};

/** a rectangular room as four walls (clockwise as drawn, so side 1 faces inwards) */
export function roomWalls(x0: number, y0: number, x1: number, y1: number, t = 0.2): Wall[] {
  const [l, r] = [Math.min(x0, x1), Math.max(x0, x1)]; const [tp, bt] = [Math.min(y0, y1), Math.max(y0, y1)];
  const c = [{ x: l, y: tp }, { x: r, y: tp }, { x: r, y: bt }, { x: l, y: bt }];
  return c.map((a, i) => ({ id: uid(), a, b: c[(i + 1) % 4], t }));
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
    p.openings = [{ id: uid(), wall: right.id, at: 3.5, w: 2.4, h: 2.8, kind: 'opening' }];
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
/** The label beside a work, as museums write it: artist, title, date, material, size, holder, number. */
export function labelText(a: Artwork): { title: string; text: string } {
  const who = a.creators?.length ? a.creators.map((c) => c.name).join(', ') : a.creator?.name ?? a.attribution_label ?? '';
  const lines = [
    a.created?.label ?? '',
    a.medium ?? (a.materials.length ? a.materials.join(', ') : ''),
    a.dimensions?.label ?? '',
    [a.institution?.name, a.inventory_number ? `Inv. ${a.inventory_number}` : ''].filter(Boolean).join(', '),
  ].filter(Boolean);
  return { title: [who, a.title].filter(Boolean).join('\n'), text: lines.join('\n') };
}

/** works on the plan, for the list of works and lenders */
export function worksOf(p: Plan): { entry: PlanEntry; where: string }[] {
  const wallName = (id: string) => {
    const w = p.walls.find((x) => x.id === id);
    const room = w ? nearestRoom(p, along(w, len(w) / 2)) : null;
    return room ? room.name : 'a wall';
  };
  return p.items.flatMap((it) => {
    if (it.kind === 'work' && it.entry) return [{ entry: it.entry, where: wallName(it.wall) }];
    if (it.kind === 'plinth' && it.entry) return [{ entry: it.entry, where: `${nearestRoom(p, it)?.name ?? 'the floor'} · plinth` }];
    if (it.kind === 'vitrine') return (it.entries ?? []).map((e) => ({ entry: e, where: `${nearestRoom(p, it)?.name ?? 'the floor'} · vitrine` }));
    return [];
  });
}
export function nearestRoom(p: Plan, pt: Pt): Room | null {
  let best: Room | null = null; let d = Infinity;
  for (const r of p.rooms) { const x = Math.hypot(r.x - pt.x, r.y - pt.y); if (x < d) { d = x; best = r; } }
  return best;
}
