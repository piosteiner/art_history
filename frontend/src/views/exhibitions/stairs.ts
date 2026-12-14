// Stairs between floors (owner 2026-12-14: "add floors connected with stairs … the stairs should be wide and there
// should be several options"): the geometry of each kind of stair, without three.js — the floor plan, the 3D view,
// walking and the checks share it. A stair stands on its floor and climbs to the floor above; how high that is comes
// from the floors (plan.ts levelZ), so the number of steps — and with it the stair's size — follows the floors' heights.
//
// Steps after the usual rule for comfortable stairs (2 risers + 1 going ≈ 63–65 cm; museums and public buildings keep
// the riser low): risers of at most 17 cm, a going of 31 cm, a landing after at most 16 risers.
//
// Local coordinates: the stair's footprint centred on 0/0, x across, y along; one goes up from the front (+y) toward
// the back (−y) — the first step's front edge is the stair's way in. Turned by `rot` degrees and placed at x, y like any
// object on the floor (plan.ts corners()). `flip` mirrors it (a quarter-turn stair turning left instead of right, a
// half-turn stair whose first flight is on the right, a curved or spiral stair turning the other way).
import type { Pt } from './plan';

export type StairStyle = 'straight' | 'quarter' | 'half' | 'imperial' | 'curved' | 'spiral';
export const STAIR_STYLES: StairStyle[] = ['straight', 'quarter', 'half', 'imperial', 'curved', 'spiral'];
export const STAIR_NAME: Record<StairStyle, string> = {
  straight: 'Straight', quarter: 'Quarter turn (L)', half: 'Half turn (U)', imperial: 'Imperial (one flight, then two)', curved: 'Curved (half circle)', spiral: 'Spiral',
};
export const STAIR_HINT: Record<StairStyle, string> = {
  straight: 'One straight run, with a landing between flights when the floor is high — the longest, the easiest to climb.',
  quarter: 'Two flights at a right angle with a square landing in the corner — fits against two walls.',
  half: 'Two flights side by side, the second coming back beside the first — short, arrives where it started.',
  imperial: 'A wide central flight up to a landing, then two flights back up on either side — the grand museum staircase.',
  curved: 'A sweeping half circle round an open well.',
  spiral: 'Round a central column, turning as it climbs — the least floor space; steps narrow toward the middle.',
};
/** a stair's clear width unless set: wide, as the owner asked — two groups pass each other */
export const STAIR_WIDTH = 2.4;
export const RISER_MAX = 0.17;
export const GOING = 0.31;
/** the most risers in one flight before a landing */
export const FLIGHT_MAX = 16;
/** how high the balustrade stands above the steps */
export const RAIL_H = 1.0;

/** a step or a landing: its outline (local), the height of its top above the floor the stair stands on, its number
 *  counted from the bottom (1 = the first step), the branch it is on (an imperial stair: 0 the shared flight, 1 / 2 the
 *  two side flights), the way up across it (unit, local) — null on a landing that turns */
export interface Tread { poly: Pt[]; z: number; step: number; branch: number; dir: Pt | null; landing?: boolean }
/** where one may step on or off: the edge (local) and the step beyond it */
export interface Way { a: Pt; b: Pt; step: number; branch: number }
export interface StairShape {
  /** the footprint (bounding box, local) */
  w: number; d: number;
  n: number; riser: number; rise: number;
  treads: Tread[];
  /** on from the floor below, off onto the floor above */
  entries: Way[]; exits: Way[];
  /** the hole in the floor above (and the ceiling below) as convex outlines */
  voids: Pt[][];
  /** a column in the middle (spiral): its radius and where it stands */
  column?: number; columnAt?: Pt;
}

/** how many risers for a rise, and how high each is */
export function steps(rise: number): { n: number; riser: number } {
  const n = Math.max(2, Math.ceil(rise / RISER_MAX - 1e-9));
  return { n, riser: rise / n };
}

const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
/** a run of treads up a straight flight: from the front edge's middle `s`, in direction `dir`, `w` wide */
function run(out: Tread[], s: Pt, dir: Pt, w: number, from: number, count: number, riser: number, branch: number): Pt {
  const nx = -dir.y; const ny = dir.x;
  for (let i = 0; i < count; i++) {
    const a = { x: s.x + dir.x * GOING * i, y: s.y + dir.y * GOING * i }; const b = { x: a.x + dir.x * GOING, y: a.y + dir.y * GOING };
    out.push({
      poly: [{ x: a.x + nx * w / 2, y: a.y + ny * w / 2 }, { x: b.x + nx * w / 2, y: b.y + ny * w / 2 }, { x: b.x - nx * w / 2, y: b.y - ny * w / 2 }, { x: a.x - nx * w / 2, y: a.y - ny * w / 2 }],
      z: (from + i) * riser, step: from + i, branch, dir,
    });
  }
  return { x: s.x + dir.x * GOING * count, y: s.y + dir.y * GOING * count };
}
const arcPts = (c: Pt, r: number, a0: number, a1: number, k: number): Pt[] => Array.from({ length: k + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / k; return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }; });

/**
 * The stair of a kind, `width` wide, climbing `rise` metres: its steps, landings, ways on and off, and the hole it needs
 * in the floor above — centred on its footprint.
 */
export function stairShape(style: StairStyle, width: number, rise: number, flip = false): StairShape {
  const { n, riser } = steps(rise);
  const W = Math.max(0.8, width);
  const T: Tread[] = []; let entries: Way[] = []; let exits: Way[] = []; let voids: Pt[][] = []; let column: number | undefined;
  const up = { x: 0, y: -1 };
  if (style === 'straight') {
    // flights of at most FLIGHT_MAX risers, as even as can be, with landings 1.5 m deep between them
    const m = Math.ceil(n / FLIGHT_MAX); const LD = 1.5;
    let s = { x: 0, y: 0 }; let step = 1;
    for (let f = 0; f < m; f++) {
      const k = Math.round((n * (f + 1)) / m) - Math.round((n * f) / m);   // risers in this flight
      const last = f === m - 1;
      s = run(T, s, up, W, step, k - 1, riser, 0); step += k - 1;
      if (!last) { T.push({ poly: rect(-W / 2, s.y - LD, W / 2, s.y), z: step * riser, step, branch: 0, dir: up, landing: true }); s = { x: 0, y: s.y - LD }; step++; }
    }
    entries = [{ a: { x: -W / 2, y: 0 }, b: { x: W / 2, y: 0 }, step: 1, branch: 0 }];
    exits = [{ a: { x: -W / 2, y: s.y }, b: { x: W / 2, y: s.y }, step: n - 1, branch: 0 }];
    voids = [rect(-W / 2, s.y, W / 2, 0)];
  } else if (style === 'quarter') {
    // up, a square landing, then off to the right (left when flipped)
    const k1 = Math.floor(n / 2); const k2 = n - k1; const sx = flip ? -1 : 1;
    let s = run(T, { x: 0, y: 0 }, up, W, 1, k1 - 1, riser, 0);
    T.push({ poly: rect(-W / 2, s.y - W, W / 2, s.y), z: k1 * riser, step: k1, branch: 0, dir: null, landing: true });
    const ly = s.y - W / 2;
    s = run(T, { x: (sx * W) / 2, y: ly }, { x: sx, y: 0 }, W, k1 + 1, k2 - 1, riser, 0);
    entries = [{ a: { x: -W / 2, y: 0 }, b: { x: W / 2, y: 0 }, step: 1, branch: 0 }];
    exits = [{ a: { x: s.x, y: ly - W / 2 }, b: { x: s.x, y: ly + W / 2 }, step: n - 1, branch: 0 }];
    const yTop = ly - W / 2;
    voids = [rect(-W / 2, yTop, W / 2, 0), sx > 0 ? rect(W / 2, yTop, s.x, ly + W / 2) : rect(s.x, yTop, -W / 2, ly + W / 2)];
  } else if (style === 'half' || style === 'imperial') {
    // up the first (central) flight to a landing across, then back up beside it — on one side, or on both (imperial)
    const k1 = Math.floor(n / 2); const k2 = n - k1; const G = 0.2;
    const Ws = style === 'imperial' ? Math.max(1.2, Math.round(W * 0.6 * 10) / 10) : W;
    const LD = Math.max(1.5, Math.min(Ws, 2.2));
    const sides: number[] = style === 'imperial' ? [-1, 1] : [flip ? -1 : 1];
    let s = run(T, { x: 0, y: 0 }, up, W, 1, k1 - 1, riser, 0);
    const y1 = s.y;
    const outer = W / 2 + G + Ws;
    const x0 = sides.includes(-1) ? -outer : -W / 2; const x1 = sides.includes(1) ? outer : W / 2;
    T.push({ poly: rect(x0, y1 - LD, x1, y1), z: k1 * riser, step: k1, branch: 0, dir: null, landing: true });
    entries = [{ a: { x: -W / 2, y: 0 }, b: { x: W / 2, y: 0 }, step: 1, branch: 0 }];
    let yEnd = 0;
    sides.forEach((sd, i) => {
      const cx = sd * (W / 2 + G + Ws / 2);
      s = run(T, { x: cx, y: y1 }, { x: 0, y: 1 }, Ws, k1 + 1, k2 - 1, riser, style === 'imperial' ? i + 1 : 0);
      yEnd = s.y;
      exits.push({ a: { x: cx + Ws / 2, y: s.y }, b: { x: cx - Ws / 2, y: s.y }, step: n - 1, branch: style === 'imperial' ? i + 1 : 0 });
    });
    voids = [rect(x0, y1 - LD, x1, Math.max(0, yEnd))];
  } else if (style === 'curved') {
    // a half circle over the back, round an open well: the walking line's length gives the radius
    const Rw0 = ((n - 1) * GOING) / Math.PI; const Ri = Math.max(0.6, Rw0 - W / 2); const Ro = Ri + W;
    const sx = flip ? -1 : 1; const d = Math.PI / (n - 1);
    for (let i = 1; i < n; i++) {
      // from the left (−x) over the back (−y) to the right; flipped from the right
      const a0 = Math.PI + (i - 1) * d; const a1 = Math.PI + i * d;
      const outerArc = arcPts({ x: 0, y: 0 }, Ro, a0, a1, 3); const innerArc = arcPts({ x: 0, y: 0 }, Ri, a1, a0, 1);
      const am = (a0 + a1) / 2;
      T.push({ poly: [...outerArc, ...innerArc].map((q) => ({ x: q.x * sx, y: q.y })), z: i * riser, step: i, branch: 0, dir: { x: -Math.sin(am) * sx, y: Math.cos(am) } });
    }
    entries = [{ a: { x: -Ro * sx, y: 0 }, b: { x: -Ri * sx, y: 0 }, step: 1, branch: 0 }];
    exits = [{ a: { x: Ri * sx, y: 0 }, b: { x: Ro * sx, y: 0 }, step: n - 1, branch: 0 }];
    voids = [arcPts({ x: 0, y: 0 }, Ro, Math.PI, 2 * Math.PI, 16)];
  } else {
    // spiral: round a column, at least 2.1 m of headroom under the turn above
    const Rc = 0.15; const Ri = Rc + 0.1; const Ro = Ri + W; const Rw = Ri + W / 2;
    const d = Math.min(GOING / Rw, (2 * Math.PI * riser) / 2.2);
    const sx = flip ? -1 : 1; const a0 = Math.PI / 2;   // the way in at the front (+y), turning anticlockwise as drawn (y down) …
    for (let i = 1; i < n; i++) {
      const b0 = a0 - (i - 1) * d; const b1 = a0 - i * d;   // … so the angle falls
      const outerArc = arcPts({ x: 0, y: 0 }, Ro, b0, b1, Math.max(2, Math.ceil(d / 0.12))); const innerArc = arcPts({ x: 0, y: 0 }, Ri, b1, b0, 1);
      const am = (b0 + b1) / 2;
      T.push({ poly: [...outerArc, ...innerArc].map((q) => ({ x: q.x * sx, y: q.y })), z: i * riser, step: i, branch: 0, dir: { x: Math.sin(am) * sx, y: -Math.cos(am) } });
    }
    const aEnd = a0 - (n - 1) * d;
    const ray = (a: number, r: number) => ({ x: Math.cos(a) * r * sx, y: Math.sin(a) * r });
    entries = [{ a: ray(a0, Ri), b: ray(a0, Ro), step: 1, branch: 0 }];
    exits = [{ a: ray(aEnd, Ri), b: ray(aEnd, Ro), step: n - 1, branch: 0 }];
    // the hole above: the circle less a quarter beyond the last step, where one arrives (convex pieces of ≤ 120°)
    const from = aEnd - Math.PI / 2; const to = aEnd - 2 * Math.PI;   // from the landing's far edge round (falling) to the last step
    const pieces = Math.ceil((from - to) / ((2 * Math.PI) / 3));
    for (let k = 0; k < pieces; k++) {
      const p0 = from - ((from - to) * k) / pieces; const p1 = from - ((from - to) * (k + 1)) / pieces;
      voids.push([{ x: 0, y: 0 }, ...arcPts({ x: 0, y: 0 }, Ro, p0, p1, 6).map((q) => ({ x: q.x * sx, y: q.y }))]);
    }
    column = Rc;
  }
  // centred on the footprint (the bounding box of steps and hole)
  const all = [...T.flatMap((t) => t.poly), ...voids.flat()];
  const bx0 = Math.min(...all.map((q) => q.x)); const bx1 = Math.max(...all.map((q) => q.x));
  const by0 = Math.min(...all.map((q) => q.y)); const by1 = Math.max(...all.map((q) => q.y));
  const cx = (bx0 + bx1) / 2; const cy = (by0 + by1) / 2;
  const mv = (q: Pt): Pt => ({ x: Math.round((q.x - cx) * 1e4) / 1e4, y: Math.round((q.y - cy) * 1e4) / 1e4 });
  for (const t of T) t.poly = t.poly.map(mv);
  entries = entries.map((e) => ({ ...e, a: mv(e.a), b: mv(e.b) }));
  exits = exits.map((e) => ({ ...e, a: mv(e.a), b: mv(e.b) }));
  voids = voids.map((v) => v.map(mv));
  const shape: StairShape = { w: bx1 - bx0, d: by1 - by0, n, riser, rise, treads: T, entries, exits, voids };
  if (column !== undefined) { shape.column = column; shape.columnAt = mv({ x: 0, y: 0 }); }
  return shape;
}

/** local → plan coordinates for a stair standing at x, y turned rot degrees (as plan.ts corners()) */
export function toPlan(it: { x: number; y: number; rot?: number }, q: Pt): Pt {
  const a = ((it.rot ?? 0) * Math.PI) / 180; const c = Math.cos(a); const s = Math.sin(a);
  return { x: it.x + q.x * c - q.y * s, y: it.y + q.x * s + q.y * c };
}
/** plan → local */
export function toLocal(it: { x: number; y: number; rot?: number }, q: Pt): Pt {
  const a = ((it.rot ?? 0) * Math.PI) / 180; const c = Math.cos(a); const s = Math.sin(a);
  const dx = q.x - it.x; const dy = q.y - it.y;
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}
export function inPoly(q: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]; const c = poly[j];
    if ((a.y > q.y) !== (c.y > q.y) && q.x < ((c.x - a.x) * (q.y - a.y)) / (c.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
/** does the step from p to q cross the edge a–b (ends included) */
export function crossesEdge(p: Pt, q: Pt, a: Pt, b: Pt): boolean {
  const o = (u: Pt, v: Pt, w: Pt) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
  const d1 = o(a, b, p); const d2 = o(a, b, q); const d3 = o(p, q, a); const d4 = o(p, q, b);
  return ((d1 >= 0 && d2 <= 0) || (d1 <= 0 && d2 >= 0)) && ((d3 >= 0 && d4 <= 0) || (d3 <= 0 && d4 >= 0)) && !(d1 === 0 && d2 === 0);
}
/**
 * The tread a point stands on (local), keeping to the one beside the step one was on — a spiral's turns lie over each
 * other in the plan: the nearest step to `near` wins, and none more than three steps away. Null: off the stair.
 */
export function treadAt(s: StairShape, q: Pt, near: { step: number; branch: number } | null): Tread | null {
  let best: Tread | null = null; let bd = Infinity;
  for (const t of s.treads) {
    if (!inPoly(q, t.poly)) continue;
    if (!near) { if (t.step < bd) { best = t; bd = t.step; } continue; }
    const d = Math.abs(t.step - near.step) + (t.branch && near.branch && t.branch !== near.branch ? 100 : 0);
    if (d <= 3 && d < bd) { best = t; bd = d; }
  }
  return best;
}
const onSeg = (q: Pt, a: Pt, b: Pt) => {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
  const t = ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / (l * l);
  return t > -1e-4 && t < 1 + 1e-4 && Math.hypot(a.x + (b.x - a.x) * t - q.x, a.y + (b.y - a.y) * t - q.y) < 2e-3;
};
const edgesOf = (poly: Pt[]) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]] as const);
/** an edge cut where the corners of other outlines (and the ends of the ways) lie on it: pieces that are wholly shared
 *  or wholly open */
function pieces(a: Pt, b: Pt, cuts: Pt[]): [Pt, Pt][] {
  const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2; if (l2 < 1e-8) return [];
  const ts = [0, 1, ...cuts.filter((q) => onSeg(q, a, b)).map((q) => ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / l2)]
    .filter((t) => t >= 0 && t <= 1).sort((x, y) => x - y);
  const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const out: [Pt, Pt][] = [];
  for (let i = 0; i + 1 < ts.length; i++) if (ts[i + 1] - ts[i] > 1e-3) out.push([at(ts[i]), at(ts[i + 1])]);
  return out;
}
/**
 * The edges that need a balustrade (local, with the heights of the steps under their ends above the stair's floor):
 * every edge of a step or landing that no neighbouring step or landing shares and that is not a way on or off. Along a
 * flight the heights rise with the way up, so the rail runs at a slope.
 */
export function railEdges(s: StairShape): { a: Pt; b: Pt; za: number; zb: number }[] {
  const out: { a: Pt; b: Pt; za: number; zb: number }[] = [];
  const ways = [...s.entries, ...s.exits].map((w) => [w.a, w.b] as const);
  for (const t of s.treads) {
    const others = s.treads.filter((u) => u !== t && Math.abs(u.step - t.step) <= 1 && (!u.branch || !t.branch || u.branch === t.branch));
    const cuts = [...others.flatMap((u) => u.poly), ...ways.flat()];
    const otherEdges = [...others.flatMap((u) => edgesOf(u.poly)), ...ways];
    // where along the way up a point lies on this step: 0 at its front edge, 1 at its back
    const proj = (q: Pt) => (t.dir ? q.x * t.dir.x + q.y * t.dir.y : 0);
    const ps = t.poly.map(proj); const p0 = Math.min(...ps); const p1 = Math.max(...ps);
    const zOf = (q: Pt) => (t.dir && !t.landing && p1 - p0 > 1e-3 ? t.z - s.riser * (1 - (proj(q) - p0) / (p1 - p0)) : t.z);
    for (const [a, b] of edgesOf(t.poly)) {
      for (const [u, v] of pieces(a, b, cuts)) {
        const m = { x: (u.x + v.x) / 2, y: (u.y + v.y) / 2 };
        if (otherEdges.some(([c, d]) => onSeg(m, c, d))) continue;
        out.push({ a: u, b: v, za: zOf(u), zb: zOf(v) });
      }
    }
  }
  return out;
}
/** the edges round the hole in the floor above that need a balustrade: all but the ways off and those two pieces share */
export function voidEdges(s: StairShape): { a: Pt; b: Pt }[] {
  const out: { a: Pt; b: Pt }[] = [];
  const exits = s.exits.map((w) => [w.a, w.b] as const);
  s.voids.forEach((v, i) => {
    const others = s.voids.filter((_, j) => j !== i);
    const cuts = [...others.flat(), ...exits.flat()];
    const otherEdges = [...others.flatMap(edgesOf), ...exits];
    for (const [a, b] of edgesOf(v)) for (const [u, w] of pieces(a, b, cuts)) {
      const m = { x: (u.x + w.x) / 2, y: (u.y + w.y) / 2 };
      if (!otherEdges.some(([c, d]) => onSeg(m, c, d))) out.push({ a: u, b: w });
    }
  });
  return out;
}
