// An exhibition plan (backend 270/271, owner 2026-12-12): the floor plan in metres and what is placed in it. Plain JSON,
// saved whole (routes/site-exhibitions.js checks the same shape). Plan coordinates: x to the right, y downwards (as
// drawn); in 3D x stays x, y becomes z and the height is y. Also here, without three.js: the checks (spacing, walls,
// doors, light, sun), the light estimate in lux, the sun's direction, rooms on either side of a wall, the visitors' route
// and how a vitrine's contents are laid out — the panel, the floor plan, the print-out and the 3D view share them.
import type { Artwork } from '../../types';

export interface Pt { x: number; y: number }
/** A wall from a to b, t thick; `color` paints its side 1 — to the right of a → b as drawn (the inside of a room drawn
 *  clockwise) —, `color2` its side −1; `free` = a free-standing wall; `rail` = a picture rail (works hang on wires). */
export interface Wall { id: string; a: Pt; b: Pt; t: number; h?: number; color?: string; color2?: string; free?: boolean; rail?: boolean }
/** A door, an opening or a window in a wall: centred `at` metres from the wall's start; a window starts at its sill. */
export interface Opening { id: string; wall: string; at: number; w: number; h: number; kind: 'door' | 'opening' | 'window'; sill?: number }
/** A room's name where it is written; `h` = its own ceiling height (else the plan's). */
export interface Room { id: string; name: string; x: number; y: number; h?: number }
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
}
/** On the floor: a plinth (with a work on it), a vitrine (with entries inside), a bench, a barrier (a rope between
 *  posts, `w` long), a skylight in the ceiling (w × d) or a visitor (h tall) — centred at x, y, turned `rot` degrees. */
export interface FloorItem {
  id: string; kind: 'plinth' | 'vitrine' | 'bench' | 'barrier' | 'skylight' | 'visitor'; x: number; y: number; rot?: number; w: number; d: number; h: number;
  entry?: PlanEntry | null; work?: { w: number; h: number; d: number; guessed?: boolean } | null; entries?: PlanEntry[];
  title?: string; text?: string; spot?: boolean; color?: string; sens?: Sensitivity; lux?: number;
}
export type Item = WallItem | FloorItem;
/** The light: overall brightness 0–3, warmth in kelvin, daylight through the windows 0–3 at an hour, spotlights 0–3. */
export interface Light { ambient?: number; kelvin?: number; daylight?: number; hour?: number; spots?: number }
export type Outside = 'park' | 'city' | 'court' | 'sky';
export interface Plan {
  v: 1; wallHeight: number; light?: Light; floorColor?: string; ceilingColor?: string;
  /** the least space between two works on a wall (m) */
  gap?: number;
  /** the least clear width between two walls for visitors (m), and how long a stretch may be narrower — a passage
   *  between two rooms, the end of a free wall (m) */
  passage?: number; narrow?: number;
  /** the rooms in the visitors' order (room ids; rooms not in it follow in the plan's order) */
  route?: string[]; showRoute?: boolean;
  /** what the windows look out on */
  outside?: Outside;
  walls: Wall[]; openings: Opening[]; rooms: Room[]; items: Item[];
}

/** exhibition rooms are high: 5 m unless set otherwise (owner 2026-12-12) */
export const EMPTY: Plan = { v: 1, wallHeight: 5, walls: [], openings: [], rooms: [], items: [] };
export const LIGHT: Required<Light> = { ambient: 1, kelvin: 3500, daylight: 1, hour: 14, spots: 1 };
export const WALL_COLOR = '#f4f2ee';
export const FLOOR_COLOR = '#9a8f80';
export const CEILING_COLOR = '#fbfbfa';
export const GAP = 0.6;
/** the least clear width between walls: 1.8 m lets two wheelchairs or a wheelchair and a group pass (SIA 500 asks
 *  1.2 m for a corridor, 1.8 m where wheelchairs pass); narrower is fine for up to 2 m — a passage, a doorway */
export const PASSAGE = 1.8;
export const NARROW = 2;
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
export const LAMP = 5; export const LAMP_DECAY = 1.6;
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
const wallOutline = (w: Wall): Pt[] => [along(w, 0, 1, w.t / 2), along(w, len(w), 1, w.t / 2), along(w, len(w), -1, w.t / 2), along(w, 0, -1, w.t / 2)];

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
export function lamps(p: Plan): { x: number; y: number; z: number; i: number }[] {
  const L = { ...LIGHT, ...p.light };
  const at = p.rooms.length ? p.rooms.slice(0, 12) : p.walls.length ? [{ ...(() => { const b = bounds(p); return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }; })(), id: '', name: '' } as Room] : [];
  return at.map((r) => { const h = roomHeight(p, p.rooms.includes(r) ? r : null); return { x: r.x, y: r.y, z: h - 0.3, i: LAMP * L.ambient * h }; });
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
  let room = (0.55 * L.ambient * 0.6) / LUX_K;   // the soft overall light (half sky, half floor on an upright face)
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
export const KIND_NAME: Record<Item['kind'], string> = { work: 'Work', text: 'Room text', label: 'Label', plinth: 'Plinth', vitrine: 'Vitrine', bench: 'Bench', barrier: 'Barrier', skylight: 'Skylight', visitor: 'Visitor' };
const nameOf = (it: Item) => it.entry?.title ?? (it.kind === 'text' || it.kind === 'label' ? it.title : undefined) ?? KIND_NAME[it.kind];
const cm = (m: number) => (m >= 1 ? `${(Math.round(m * 100) / 100).toFixed(2)} m` : `${Math.round(m * 100)} cm`);
export interface Narrow { a: Wall; b: Wall; width: number; length: number; area: Pt[] }
/** Where two walls run along each other with less clear space between them than the plan's passage width, for longer
 *  than its allowed narrow stretch (a passage, a doorway). Clear = between the walls' faces; walls at more than 30° to
 *  each other don't count (a corner, a free wall's end pointing at a wall), nor stretches with another wall between. */
export function narrows(p: Plan): Narrow[] {
  const min = p.passage ?? PASSAGE; const allowed = p.narrow ?? NARROW; const step = 0.05;
  const out: Narrow[] = [];
  for (let i = 0; i < p.walls.length; i++) {
    const A = p.walls[i]; const fa = frame(A); if (fa.l < 0.05) continue;
    for (let j = i + 1; j < p.walls.length; j++) {
      const B = p.walls[j]; const fb = frame(B); if (fb.l < 0.05) continue;
      if (Math.abs(fa.ux * fb.ux + fa.uy * fb.uy) < Math.cos(Math.PI / 6)) continue;
      const den = fa.nx * fb.nx + fa.ny * fb.ny; if (Math.abs(den) < 1e-6) continue;
      const others = p.walls.filter((w) => w !== A && w !== B);
      let run: { q: Pt; h: Pt; c: number }[] = [];
      const close = () => {
        if (run.length) {
          const length = (run.length - 1) * step + step;
          if (length > allowed + 1e-6) {
            const f = run[0]; const l = run[run.length - 1];
            out.push({ a: A, b: B, width: Math.min(...run.map((r) => r.c)), length, area: [f.q, l.q, l.h, f.h] });
          }
        }
        run = [];
      };
      for (let u = step / 2; u < fa.l; u += step) {
        const q = along(A, u);
        // along A's normal to B's line: where it meets B, and the clear width between the faces there
        const s = ((B.a.x - q.x) * fb.nx + (B.a.y - q.y) * fb.ny) / den;
        const h = { x: q.x + fa.nx * s, y: q.y + fa.ny * s };
        const v = (h.x - B.a.x) * fb.ux + (h.y - B.a.y) * fb.uy;
        const c = Math.abs((q.x - B.a.x) * fb.nx + (q.y - B.a.y) * fb.ny) - (A.t + B.t) / 2;
        const inside = v >= 0 && v <= fb.l && c > 0.01 && c < min - 1e-6 && !others.some((w) => crosses(q, h, w.a, w.b));
        if (inside) run.push({ q, h, c }); else close();
      }
      close();
    }
  }
  return out;
}

/** What a curator would check: works too close together or overlapping, past a wall's end, over a door or a window,
 *  above the wall; more light than a work should get, direct sun; objects in each other or in a wall; a vitrine too
 *  small for its contents, a work wider than its plinth. */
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
  const floor = p.items.filter((x): x is FloorItem => !isWallItem(x) && x.kind !== 'skylight' && x.kind !== 'visitor');
  for (let i = 0; i < floor.length; i++) {
    const a = floor[i]; const A = corners(a);
    for (let j = i + 1; j < floor.length; j++) if (overlaps(A, corners(floor[j]))) say(floor[j], `stands in “${nameOf(a)}”`);
    for (const w of p.walls) if (overlaps(A, wallOutline(w))) { say(a, `stands in wall ${p.walls.indexOf(w) + 1}`); break; }
    if (a.kind === 'vitrine') {
      const v = layoutVitrine(a);
      if (!v.fits) say(a, `its contents don't fit (they need ${cm(v.need)} of depth and the full width — make it larger or take something out)`);
    }
    if (a.kind === 'plinth' && a.work && (a.work.w > a.w + 0.001 || a.work.d > a.d + 0.001)) say(a, 'the work is larger than its plinth');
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
    if (L.daylight > 0) {
      const hours = sunHours(p, it);
      if (hours.length) say(it, `direct sunlight ${hours.join(', ')} — far more than any work should get; move it or plan blinds`);
    }
  }
  const wn = (w: Wall) => p.walls.indexOf(w) + 1;
  for (const n of narrows(p)) {
    out.push({ id: n.a.id, also: n.b.id, area: n.area,
      text: `Walls ${wn(n.a)} and ${wn(n.b)}: only ${cm(n.width)} apart over ${cm(n.length)} — the plan asks for ${cm(p.passage ?? PASSAGE)} between walls (narrower only for up to ${cm(p.narrow ?? NARROW)}, a passage)` });
  }
  return out;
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
/** a visitor standing `dist` metres in front of a work, looking at it */
export function visitorAt(p: Plan, it: WallItem, dist: number, shift: number, h: number, color: string): FloorItem | null {
  const w = p.walls.find((x) => x.id === it.wall); if (!w) return null;
  const f = frame(w); const nx = f.nx * it.side; const ny = f.ny * it.side;
  const q = along(w, it.at + shift, it.side, w.t / 2 + dist);
  const rot = (Math.atan2(nx, -ny) * 180) / Math.PI;
  return { id: uid(), kind: 'visitor', x: snap(q.x, 0.01), y: snap(q.y, 0.01), rot: Math.round(rot), w: 0.48, d: 0.3, h, color };
}
/** n visitors in front of the plan's works (or in the rooms when there are none), never in each other */
export function scatterVisitors(p: Plan, n: number): FloorItem[] {
  const works = p.items.filter((x): x is WallItem => isWallItem(x) && x.kind === 'work');
  const out: FloorItem[] = []; let tries = 0;
  while (out.length < n && tries < n * 30) {
    tries++;
    const h = 1.55 + Math.random() * 0.33; const color = VISITOR_COLORS[Math.floor(Math.random() * VISITOR_COLORS.length)];
    let v: FloorItem | null = null;
    if (works.length) {
      const it = works[Math.floor(Math.random() * works.length)];
      v = visitorAt(p, it, Math.max(1.2, outerOf(it).w * 0.9) + Math.random() * 1.2, (Math.random() - 0.5) * Math.min(1.6, outerOf(it).w + 0.6), snap(h, 0.01), color);
    } else if (p.rooms.length) {
      const r = p.rooms[Math.floor(Math.random() * p.rooms.length)];
      v = { id: uid(), kind: 'visitor', x: snap(r.x + (Math.random() - 0.5) * 4, 0.01), y: snap(r.y + (Math.random() - 0.5) * 3, 0.01), rot: Math.round(Math.random() * 360), w: 0.48, d: 0.3, h: snap(h, 0.01), color };
    }
    if (!v) break;
    const blocked = [...p.items, ...out].some((x) => !isWallItem(x) && x.kind !== 'skylight' && overlaps(corners({ ...v!, w: 0.6, d: 0.6 }), corners(x as FloorItem)))
      || p.walls.some((w) => overlaps(corners({ ...v!, w: 0.5, d: 0.5 }), wallOutline(w)));
    if (!blocked) out.push(v);
  }
  return out;
}
