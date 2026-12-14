// The floor plan, drawn in metres (SVG): walls on a 10 cm grid that join at their ends, rooms by dragging a rectangle,
// doors / windows / openings clicked onto a wall, free-standing walls, plinths and vitrines, room names. A wall's ends
// move by dragging (every wall ending there moves along); objects drag; the wheel zooms, dragging the empty floor pans.
import {
  turnOf, whoOf, along, besides, corners, frame, isWallItem, len, OPENING_SIZE, outerOf, project, roomWalls, routePath, routeRooms, snap, uid, VISITOR_COLORS, wallPolygon, wallSnap, addWalls, connect, eraseWall, lyingOn,
  arrivalsOf, stairOf, stairVoids, type FloorItem, type Item, type Opening, type Plan, type Pt, type Wall,
} from './plan';
import { STAIR_WIDTH, toPlan as stairPt } from './stairs';

export type Tool = 'select' | 'measure' | 'calibrate' | 'underlay' | 'erase' | 'wall' | 'room' | 'free' | 'door' | 'window' | 'opening' | 'name' | 'plinth' | 'vitrine' | 'bench' | 'barrier' | 'skylight' | 'light' | 'visitor' | 'stair';
/** what the floor tools put down */
export const FLOOR_TOOLS = ['plinth', 'vitrine', 'bench', 'barrier', 'skylight', 'light', 'visitor', 'stair'] as const;
/** pointer capture, quietly skipped when the browser has no such pointer (an event made by a script) */
function capture(el: Element, id: number) { try { el.setPointerCapture(id); } catch { /* not a live pointer */ } }
export function newFloorItem(kind: typeof FLOOR_TOOLS[number], x: number, y: number): FloorItem {
  const base = { id: uid(), x, y };
  switch (kind) {
    case 'plinth': return { ...base, kind, w: 0.6, d: 0.6, h: 0.9 };
    case 'vitrine': return { ...base, kind, w: 1.6, d: 0.8, h: 0.9, entries: [] };
    case 'bench': return { ...base, kind, w: 1.8, d: 0.5, h: 0.45 };
    case 'barrier': return { ...base, kind, w: 2, d: 0.3, h: 0.9 };
    case 'skylight': return { ...base, kind, w: 2, d: 2, h: 0.3 };
    case 'light': return { ...base, kind, w: 0.4, d: 0.4, h: 0.05, power: 0.5 };   // h: how far it hangs below the ceiling
    // a stair (owner 2026-12-14): straight and wide to begin with; its height and footprint follow the floors (fitStairs)
    case 'stair': return { ...base, kind, stair: 'straight', flight: STAIR_WIDTH, w: STAIR_WIDTH, d: 10, h: 5.4, rot: 0 };
    default: return { ...base, kind: 'visitor', w: 0.48, d: 0.3, h: snap(1.6 + Math.random() * 0.25, 0.01), rot: 0, color: VISITOR_COLORS[Math.floor(Math.random() * VISITOR_COLORS.length)] };
  }
}
export type Selection = { kind: 'wall' | 'opening' | 'room' | 'item'; id: string } | null;
export interface PlanEditorOptions {
  plan: () => Plan;
  readOnly?: boolean;
  /** the plan changed: `done` = a step finished (undo keeps it), else still dragging */
  onChange(done: boolean): void;
  onSelect(sel: Selection): void;
  /** a room's name asked for (the site's own dialog) */
  askName(current: string): Promise<string | null>;
  /** items with a finding (outlined red) */
  warned?(): Set<string>;
  /** stretches of floor with a finding (walls too close together), shaded */
  areas?(): Pt[][];
  /** a word to the user (a wall that can't go there) */
  notice?(text: string): void;
  /** the floor below, drawn faint under this one (to draw the walls above its walls) */
  below?(): Plan | null;
  /** the floor plan image under the drawing (to trace over): its address and where it lies */
  underlay?(): { href: string; x: number; y: number; w: number; h: number; opacity: number } | null;
  /** setting the image's scale: two points on it (metres, as it lies now) */
  onCalibrate?(a: Pt, b: Pt): void;
  /** the image moved by dragging (tool 'underlay'): where its top left corner goes; done = let go */
  onUnderlayMove?(x: number, y: number, done: boolean): void;
}
export interface PlanEditor { setTool(t: Tool): void; select(sel: Selection): void;
  /** what lies under a point of the screen (something dropped there): the wall within 60 cm, else the floor */
  hitAt(x: number, y: number): { kind: 'wall'; wall: string; side: 1 | -1; at: number; y: number } | { kind: 'floor'; x: number; y: number } | null; redraw(): void; fit(): void; destroy(): void; tool(): Tool }

const SNAP_PX = 12;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const m = (v: number) => `${(Math.round(v * 100) / 100).toLocaleString('en', { maximumFractionDigits: 2 })} m`;

export function mountPlanEditor(host: HTMLElement, o: PlanEditorOptions): PlanEditor {
  host.classList.add('xp-plan');
  host.innerHTML = '<svg class="xp-plan-svg" tabindex="0" role="application" aria-label="Floor plan"></svg>';
  const svg = host.querySelector('svg')!;
  let scale = 50; let ox = 40; let oy = 40;       // px per metre, where 0/0 lies
  let tool: Tool = 'select';
  let sel: Selection = null;
  let chain: Pt | null = null;                   // the wall tool's start
  let hover: Pt | null = null;                   // the pointer on the plan (metres)
  let rect: { a: Pt; b: Pt } | null = null;      // the room tool's rectangle
  let drag: null | { kind: 'pan' | 'vertex' | 'item' | 'room' | 'opening' | 'erase' | 'turn' | 'measure' | 'underlay'; from: Pt; px: number; py: number; lx: number; ly: number; ref?: string; pts?: { w: Wall; end: 'a' | 'b'; was: Pt }[]; moved: boolean; start?: Pt; erased?: number } = null;
  let ruler: { a: Pt; b: Pt } | null = null;
  let guide: { w: Wall; at: number; side: 1 | -1 } | null = null;   // where a dragged work snapped along its wall     // the measuring tool's line (kept until the next one)
  let calib: Pt | null = null;                   // the scale's first point on the image
  // two fingers: pinch to zoom, move to pan (owner 2026-12-12: phones and tablets)
  const touches = new Map<number, { x: number; y: number }>();
  let pinch: { d: number; mx: number; my: number; scale: number; ox: number; oy: number } | null = null;

  const P = () => o.plan();
  const toPlan = (e: { clientX: number; clientY: number }): Pt => {
    const r = svg.getBoundingClientRect();
    return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
  };
  const X = (v: number) => ox + v * scale; const Y = (v: number) => oy + v * scale;
  /** a wall end near the point (px), else the point on the 10 cm grid; Shift: the wall keeps to 45° steps */
  const snapPt = (p: Pt, from: Pt | null, shift: boolean, skip: Wall[] = []): Pt => {
    for (const w of P().walls) if (!skip.includes(w)) for (const q of [w.a, w.b]) if (Math.hypot(q.x - p.x, q.y - p.y) * scale < SNAP_PX) return { ...q };
    // onto a wall's length (a T joint), 5 cm steps along it
    for (const w of P().walls) {
      if (skip.includes(w)) continue;
      const pr = project(w, p); const l = len(w);
      if (pr.at > 0.05 && pr.at < l - 0.05 && pr.dist < w.t / 2 + SNAP_PX / scale) return along(w, Math.min(l - 0.05, Math.max(0.05, snap(pr.at, 0.05))));
    }
    if (from && shift) {
      const a = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / (Math.PI / 4)) * (Math.PI / 4);
      const l = snap(Math.hypot(p.x - from.x, p.y - from.y));
      return { x: snap(from.x + Math.cos(a) * l, 0.01), y: snap(from.y + Math.sin(a) * l, 0.01) };
    }
    return { x: snap(p.x), y: snap(p.y) };
  };
  const nearestWall = (p: Pt, maxM = 0.6) => {
    let best: { w: Wall; at: number; side: 1 | -1 } | null = null; let d = maxM;
    for (const w of P().walls) { const pr = project(w, p); if (pr.dist < d && pr.at >= 0 && pr.at <= len(w)) { d = pr.dist; best = { w, at: pr.at, side: pr.side }; } }
    return best;
  };

  // ---- drawing ----------------------------------------------------------------------------------------------
  function draw() {
    const p = P();
    const W = host.clientWidth || 800; const H = host.clientHeight || 600;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const out: string[] = [];
    // grid: 1 m lines, 5 m stronger; finer 10 cm dots when close
    const x0 = Math.floor(-ox / scale); const x1 = Math.ceil((W - ox) / scale);
    const y0 = Math.floor(-oy / scale); const y1 = Math.ceil((H - oy) / scale);
    if (scale > 8) {
      for (let x = x0; x <= x1; x++) out.push(`<line class="xp-grid${x % 5 === 0 ? ' xp-grid5' : ''}" x1="${X(x)}" y1="0" x2="${X(x)}" y2="${H}"/>`);
      for (let y = y0; y <= y1; y++) out.push(`<line class="xp-grid${y % 5 === 0 ? ' xp-grid5' : ''}" x1="0" y1="${Y(y)}" x2="${W}" y2="${Y(y)}"/>`);
    }
    // the floor plan image to trace over, faint under the drawing
    const u = o.underlay?.();
    if (u) out.push(`<image class="xp-underlay" href="${esc(u.href)}" x="${X(u.x)}" y="${Y(u.y)}" width="${u.w * scale}" height="${u.h * scale}" opacity="${u.opacity}" preserveAspectRatio="none"/>`);
    // the floor below, faint: its walls (to build up on) — and the stairs coming up from it, as their holes in this floor
    const below = o.below?.();
    if (below) for (const w of below.walls) out.push(`<polygon class="xp-below" points="${wallPolygon(below, w).map((q) => `${X(q.x)},${Y(q.y)}`).join(' ')}"/>`);
    for (const st of arrivalsOf(p)) out.push(arrivalSvg(st));
    // where walls stand too close together: the floor between them shaded
    for (const ar of o.areas?.() ?? []) out.push(`<polygon class="xp-narrow" points="${ar.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ')}"/>`);
    // walls, with their openings cut out and drawn
    for (const w of p.walls) {
      const s = sel?.kind === 'wall' && sel.id === w.id;
      // its outline with mitred corners; thinner than 2 px drawn as a line
      const cls = `xp-wall${w.free ? ' xp-free' : ''}${s ? ' xp-sel' : ''}${o.warned?.().has(w.id) ? ' xp-warn' : ''}`;
      if (w.t * scale >= 2) out.push(`<polygon class="${cls}" data-wall="${w.id}" points="${wallPolygon(p, w).map((q) => `${X(q.x)},${Y(q.y)}`).join(' ')}"/>`);
      else out.push(`<line class="${cls}" data-wall="${w.id}" x1="${X(w.a.x)}" y1="${Y(w.a.y)}" x2="${X(w.b.x)}" y2="${Y(w.b.y)}" stroke-width="2"/>`);
      const f = frame(w);
      // its length, outside (side −1)
      const mid = along(w, f.l / 2, -1, w.t / 2 + 14 / scale);
      if (f.l * scale > 40) {
        const ang = (Math.atan2(f.uy, f.ux) * 180) / Math.PI;
        const up = ang > 90 || ang < -90 ? ang + 180 : ang;
        out.push(`<text class="xp-len" x="${X(mid.x)}" y="${Y(mid.y)}" transform="rotate(${up} ${X(mid.x)} ${Y(mid.y)})" text-anchor="middle" dominant-baseline="middle">${m(f.l)}</text>`);
      }
    }
    for (const op of p.openings) {
      const w = p.walls.find((x) => x.id === op.wall); if (!w) continue;
      const a = along(w, op.at - op.w / 2); const b = along(w, op.at + op.w / 2);
      const s = sel?.kind === 'opening' && sel.id === op.id;
      out.push(`<line class="xp-gap" x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}" stroke-width="${Math.max(2, w.t * scale) + 2}"/>`);
      if (op.kind === 'window') {
        for (const k of [-1, 1] as const) {
          const a2 = along(w, op.at - op.w / 2, k, w.t / 4); const b2 = along(w, op.at + op.w / 2, k, w.t / 4);
          out.push(`<line class="xp-window" x1="${X(a2.x)}" y1="${Y(a2.y)}" x2="${X(b2.x)}" y2="${Y(b2.y)}"/>`);
        }
      } else if (op.kind === 'door') {
        // the leaf open on side 1, its swing as a quarter circle
        const f = frame(w); const r = op.w * scale;
        const tip = { x: a.x + f.nx * op.w, y: a.y + f.ny * op.w };
        out.push(`<line class="xp-door" x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(tip.x)}" y2="${Y(tip.y)}"/>`,
          `<path class="xp-swing" d="M ${X(tip.x)} ${Y(tip.y)} A ${r} ${r} 0 0 ${f.ux * f.ny - f.uy * f.nx > 0 ? 1 : 0} ${X(b.x)} ${Y(b.y)}"/>`);
      }
      out.push(`<line class="xp-op-hit${s ? ' xp-sel-op' : ''}" data-opening="${op.id}" x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}" stroke-width="${Math.max(10, w.t * scale + 6)}"/>`);
    }
    // what hangs on the walls: a bar on the wall's face; on the floor: plinths and vitrines
    for (const it of p.items) out.push(itemSvg(p, it));
    // the selected object's turning handle (owner 2026-12-12: benches turned at any angle): drag it round
    if (sel?.kind === 'item' && !o.readOnly) {
      const it = p.items.find((x) => x.id === sel!.id);
      if (it && !isWallItem(it)) {
        const h = turnHandle(it);
        out.push(`<line class="xp-turn-arm" x1="${X(it.x)}" y1="${Y(it.y)}" x2="${X(h.x)}" y2="${Y(h.y)}"/><circle class="xp-turn" data-turn="${it.id}" cx="${X(h.x)}" cy="${Y(h.y)}" r="7"><title>Drag to turn (Shift: in steps of 15°)</title></circle>`);
      }
    }
    // the selected wall's ends
    if (sel?.kind === 'wall' && !o.readOnly) {
      const w = p.walls.find((x) => x.id === sel!.id);
      if (w) for (const end of ['a', 'b'] as const) out.push(`<circle class="xp-end" data-end="${end}" data-wall="${w.id}" cx="${X(w[end].x)}" cy="${Y(w[end].y)}" r="6"/>`);
    }
    // the visitors' route: a dashed line with arrows, the rooms numbered
    const order = p.showRoute ? routeRooms(p) : [];
    if (p.showRoute) {
      const pts = routePath(p);
      if (pts.length > 1) out.push(`<polyline class="xp-route" points="${pts.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ')}" marker-mid="url(#xp-arrow)" marker-end="url(#xp-arrow)"/>`);
    }
    for (const r of p.rooms) {
      const s = sel?.kind === 'room' && sel.id === r.id;
      const n = order.indexOf(r) + 1;
      out.push(`<text class="xp-room${s ? ' xp-sel-room' : ''}" data-room="${r.id}" x="${X(r.x)}" y="${Y(r.y)}" text-anchor="middle" dominant-baseline="middle">${n ? `${n} · ` : ''}${esc(r.name)}${r.h ? ` (${m(r.h)})` : ''}</text>`);
    }
    // a selected work's distances to what is beside it
    const si = sel?.kind === 'item' ? p.items.find((x) => x.id === sel!.id) : undefined;
    if (si && isWallItem(si)) {
      const w = p.walls.find((x) => x.id === si.wall);
      if (w) {
        const bs = besides(p, si); const o = outerOf(si);
        // in wall terms: toward a is "left" seen from side 1
        const [toA, toB] = si.side === 1 ? [bs.left, bs.right] : [bs.right, bs.left];
        for (const [d, u] of [[toA, si.at - o.w / 2 - toA / 2], [toB, si.at + o.w / 2 + toB / 2]] as const) {
          if (d <= 0.01) continue;
          const q = along(w, u, si.side, w.t / 2 + 0.35);
          out.push(`<text class="xp-gap-len" x="${X(q.x)}" y="${Y(q.y)}" text-anchor="middle" dominant-baseline="middle">${m(d)}</text>`);
        }
      }
    }
    // what a tool is about to make
    if (tool === 'wall' || tool === 'free') {
      if (chain && hover) {
        out.push(`<line class="xp-preview" x1="${X(chain.x)}" y1="${Y(chain.y)}" x2="${X(hover.x)}" y2="${Y(hover.y)}" stroke-width="${(tool === 'free' ? 0.1 : 0.2) * scale}"/>`,
          `<text class="xp-len xp-len-live" x="${X(hover.x) + 12}" y="${Y(hover.y) - 12}">${m(Math.hypot(hover.x - chain.x, hover.y - chain.y))}</text>`);
      }
      if (hover) out.push(`<circle class="xp-cursor" cx="${X(hover.x)}" cy="${Y(hover.y)}" r="4"/>`);
    }
    if (rect) {
      const [l, r2] = [Math.min(rect.a.x, rect.b.x), Math.max(rect.a.x, rect.b.x)]; const [t, b] = [Math.min(rect.a.y, rect.b.y), Math.max(rect.a.y, rect.b.y)];
      out.push(`<rect class="xp-preview-rect" x="${X(l)}" y="${Y(t)}" width="${(r2 - l) * scale}" height="${(b - t) * scale}"/>`,
        `<text class="xp-len xp-len-live" x="${X(r2) + 10}" y="${Y(b) + 16}">${m(r2 - l)} × ${m(b - t)}</text>`);
    }
    if ((tool === 'door' || tool === 'window' || tool === 'opening') && hover) {
      const nw = nearestWall(hover);
      if (nw) {
        const size = OPENING_SIZE[tool];
        const a = along(nw.w, nw.at - size.w / 2); const b = along(nw.w, nw.at + size.w / 2);
        out.push(`<line class="xp-preview-op" x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}" stroke-width="${nw.w.t * scale + 4}"/>`);
      }
    }
    // the measuring tool's line and its length
    if (guide && drag?.kind === 'item') {
      const ga = along(guide.w, guide.at, guide.side, -0.5); const gb = along(guide.w, guide.at, guide.side, 1.2);
      out.push(`<line class="xp-guide" x1="${X(ga.x)}" y1="${Y(ga.y)}" x2="${X(gb.x)}" y2="${Y(gb.y)}"/>`);
    }
    if (ruler) {
      const l = Math.hypot(ruler.b.x - ruler.a.x, ruler.b.y - ruler.a.y);
      out.push(`<g class="xp-ruler"><line x1="${X(ruler.a.x)}" y1="${Y(ruler.a.y)}" x2="${X(ruler.b.x)}" y2="${Y(ruler.b.y)}"/>`,
        `<circle cx="${X(ruler.a.x)}" cy="${Y(ruler.a.y)}" r="3.5"/><circle cx="${X(ruler.b.x)}" cy="${Y(ruler.b.y)}" r="3.5"/>`,
        `<text class="xp-ruler-len" x="${X((ruler.a.x + ruler.b.x) / 2)}" y="${Y((ruler.a.y + ruler.b.y) / 2) - 10}" text-anchor="middle">${m(l)}</text></g>`);
    }
    if (tool === 'calibrate' && calib) {
      out.push(`<circle class="xp-calib" cx="${X(calib.x)}" cy="${Y(calib.y)}" r="5"/>`);
      if (hover) out.push(`<line class="xp-calib-line" x1="${X(calib.x)}" y1="${Y(calib.y)}" x2="${X(hover.x)}" y2="${Y(hover.y)}"/>`);
    }
    if ((tool === 'measure' || tool === 'calibrate') && hover && !drag) out.push(`<circle class="xp-cursor" cx="${X(hover.x)}" cy="${Y(hover.y)}" r="3"/>`);
    // a scale bar
    const barM = scale > 60 ? 1 : scale > 15 ? 5 : 10;
    out.push(`<g class="xp-scale"><line x1="16" y1="${H - 18}" x2="${16 + barM * scale}" y2="${H - 18}"/><text x="16" y="${H - 26}">${barM} m</text></g>`);
    svg.innerHTML = `<defs><marker id="xp-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 z" class="xp-arrow"/></marker></defs>${out.join('')}`;
  }

  /** where an object's turning handle sits: beyond its far edge, in the direction it is turned towards */
  /** (a visitor's in front of them, where they look) */
  const faceTurn = (it: { kind: string }) => (it.kind === 'visitor' ? 180 : 0);
  function turnHandle(it: { kind: string; x: number; y: number; d: number; rot?: number }): Pt {
    const a = (((it.rot ?? 0) + faceTurn(it)) * Math.PI) / 180; const k = it.d / 2 + 0.45;
    return { x: it.x + k * Math.sin(a), y: it.y - k * Math.cos(a) };
  }
  function itemSvg(p: Plan, it: Item): string {
    const s = (sel?.kind === 'item' && sel.id === it.id ? ' xp-sel-item' : '') + (o.warned?.().has(it.id) ? ' xp-warn' : '');
    if (isWallItem(it)) {
      const w = p.walls.find((x) => x.id === it.wall); if (!w) return '';
      const ow = outerOf(it).w;
      const a = along(w, it.at - ow / 2, it.side, w.t / 2 + 0.06); const b = along(w, it.at + ow / 2, it.side, w.t / 2 + 0.06);
      return `<line class="xp-item xp-item-${it.kind}${s}" data-item="${it.id}" x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}"><title>${esc(it.entry?.title ?? it.title ?? it.kind)}</title></line>`;
    }
    const rot = it.rot ?? 0;
    const tip = `<title>${esc(it.entry?.title ?? it.title ?? it.kind)}</title>`;
    if (it.kind === 'light') {
      // a ceiling light: a circle with a cross, as on a lighting plan
      const r = Math.max(5, (it.w / 2) * scale); const cx = X(it.x); const cy = Y(it.y); const k = r * 0.7071;
      return `<g class="xp-floor xp-floor-light${s}" data-item="${it.id}"><circle cx="${cx}" cy="${cy}" r="${r}"/><line x1="${cx - k}" y1="${cy - k}" x2="${cx + k}" y2="${cy + k}"/><line x1="${cx - k}" y1="${cy + k}" x2="${cx + k}" y2="${cy - k}"/>${tip}</g>`;
    }
    if (it.kind === 'stair') return stairSvg(it, s, tip);
    if (it.kind === 'visitor') {
      // a circle with a line where they look
      // a wheelchair user: the chair's footprint under the circle; a child smaller
      const a = (rot * Math.PI) / 180; const who = whoOf(it); const r = who === 'child' ? 0.17 : 0.24;
      const chair = who === 'wheelchair' ? `<rect class="xp-chair" x="${X(it.x - it.w / 2)}" y="${Y(it.y - it.d / 2)}" width="${it.w * scale}" height="${it.d * scale}" rx="3" transform="rotate(${rot} ${X(it.x)} ${Y(it.y)})"/>` : '';
      return `<g class="xp-floor xp-floor-visitor xp-who-${who}${s}" data-item="${it.id}">${chair}<circle cx="${X(it.x)}" cy="${Y(it.y)}" r="${r * scale}" style="fill:${esc(it.color ?? '#3c4a63')}"/>
        <line x1="${X(it.x)}" y1="${Y(it.y)}" x2="${X(it.x - Math.sin(a) * r * 1.6)}" y2="${Y(it.y + Math.cos(a) * r * 1.6)}"/>${tip}</g>`;
    }
    if (it.kind === 'barrier') {
      const q = corners({ ...it, d: 0 });
      return `<line class="xp-floor xp-floor-barrier${s}" data-item="${it.id}" x1="${X(q[0].x)}" y1="${Y(q[0].y)}" x2="${X(q[1].x)}" y2="${Y(q[1].y)}" stroke-width="${Math.max(4, 0.08 * scale)}">${tip}</line>`;
    }
    return `<g transform="rotate(${rot} ${X(it.x)} ${Y(it.y)})"><rect class="xp-floor xp-floor-${it.kind}${s}" data-item="${it.id}" x="${X(it.x - it.w / 2)}" y="${Y(it.y - it.d / 2)}" width="${it.w * scale}" height="${it.d * scale}" rx="2"><title>${esc(it.entry?.title ?? it.title ?? it.kind)}</title></rect></g>`;
  }

  /** a stair as on a building plan: every step's outline, the walking line from the foot with an arrow at the top and
   *  "UP"; a stair cut where it passes the height one looks from (1.2 m) — the steps above it dashed */
  function stairSvg(it: FloorItem, cls: string, tip: string): string {
    const s = stairOf(it); const pt = (q: Pt) => stairPt(it, q);
    const poly = (q: Pt[]) => q.map((v) => { const w = pt(v); return `${X(w.x)},${Y(w.y)}`; }).join(' ');
    const cut = 1.2;
    const out: string[] = [];
    for (const v of s.voids) out.push(`<polygon class="xp-stair-area" points="${poly(v)}"/>`);
    for (const t of s.treads) out.push(`<polygon class="xp-tread${t.z > cut ? ' xp-tread-above' : ''}${t.landing ? ' xp-landing' : ''}" points="${poly(t.poly)}"/>`);
    out.push(walkLine(it, 'UP'));
    return `<g class="xp-floor xp-floor-stair${cls}" data-item="${it.id}">${out.join('')}${tip}</g>`;
  }
  /** the walking line: through the middle of each step in order (each branch of an imperial stair its own) */
  function walkLine(it: FloorItem, word: string): string {
    const s = stairOf(it); const pt = (q: Pt) => stairPt(it, q);
    const mid = (poly: Pt[]) => ({ x: poly.reduce((a, q) => a + q.x, 0) / poly.length, y: poly.reduce((a, q) => a + q.y, 0) / poly.length });
    const out: string[] = [];
    const branches = [...new Set(s.treads.map((t) => t.branch))].filter((b) => b !== 0);
    for (const b of branches.length ? branches : [0]) {
      const ts = s.treads.filter((t) => t.branch === 0 || t.branch === b);
      const e = s.entries[0]; const x = s.exits.find((w) => w.branch === b) ?? s.exits[0];
      const pts = [{ x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }, ...ts.map((t) => mid(t.poly)), { x: (x.a.x + x.b.x) / 2, y: (x.a.y + x.b.y) / 2 }].map(pt);
      out.push(`<polyline class="xp-walkline" points="${pts.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ')}" marker-end="url(#xp-arrow)"/>`);
    }
    const e = s.entries[0]; const q = pt({ x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 });
    out.push(`<text class="xp-stair-word" x="${X(q.x)}" y="${Y(q.y) + 12}" text-anchor="middle">${word}</text>`);
    return out.join('');
  }
  /** a stair from the floor below as seen from this floor: the hole with its balustrade, the steps faint, "DN" */
  function arrivalSvg(st: FloorItem): string {
    const s = stairOf(st); const pt = (q: Pt) => stairPt(st, q);
    const poly = (q: Pt[]) => q.map((v) => { const w = pt(v); return `${X(w.x)},${Y(w.y)}`; }).join(' ');
    const out: string[] = [];
    for (const v of stairVoids(st)) out.push(`<polygon class="xp-void" points="${v.map((w) => `${X(w.x)},${Y(w.y)}`).join(' ')}"/>`);
    for (const t of s.treads) out.push(`<polygon class="xp-tread xp-tread-below" points="${poly(t.poly)}"/>`);
    const x = s.exits[0]; const q = pt({ x: (x.a.x + x.b.x) / 2, y: (x.a.y + x.b.y) / 2 });
    out.push(`<text class="xp-stair-word" x="${X(q.x)}" y="${Y(q.y)}" text-anchor="middle" dominant-baseline="middle">DN</text>`);
    return `<g class="xp-arrival"><title>Stairwell of the stair from the floor below</title>${out.join('')}</g>`;
  }

  // ---- pointer --------------------------------------------------------------------------------------------------
  const onDown = (e: PointerEvent) => {
    svg.focus();
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        // a second finger: no drawing or dragging, a pinch — what the first finger began is undone or finished
        if (drag?.moved && drag.kind !== 'pan' && drag.kind !== 'measure') o.onChange(true);
        drag = null; rect = null;
        const [p1, p2] = [...touches.values()];
        pinch = { d: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1, mx: (p1.x + p2.x) / 2, my: (p1.y + p2.y) / 2, scale, ox, oy };
        capture(svg, e.pointerId); draw(); return;
      }
      if (touches.size > 2) return;
    }
    const at = toPlan(e);
    const t = e.target as Element;
    if (e.button === 1 || (e.button === 0 && e.altKey)) { drag = { kind: 'pan', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, moved: false }; capture(svg, e.pointerId); return; }
    if (e.button === 2) { chain = null; rect = null; draw(); return; }
    if (o.readOnly) { drag = { kind: 'pan', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, moved: false }; capture(svg, e.pointerId); return; }
    if (tool === 'wall' || tool === 'free') {
      const pt = snapPt(at, chain, e.shiftKey);
      if (chain && (Math.abs(pt.x - chain.x) > 1e-6 || Math.abs(pt.y - chain.y) > 1e-6)) {
        // the stretch on an existing wall left out; crossings and T joints split so that the corners close
        const added = addWalls(P(), [{ id: uid(), a: chain, b: pt, t: tool === 'free' ? 0.1 : 0.2, ...(tool === 'free' ? { free: true } : {}) }]);
        if (added.length) o.onChange(true); else o.notice?.('There is a wall there already.');
        // reaching a corner that already has a wall (closing the room) ends the chain
        chain = isClosed(pt) ? null : pt;
      } else chain = pt;
      draw(); return;
    }
    if (tool === 'measure') {
      const a = snapPt(at, null, e.shiftKey);
      ruler = { a, b: a }; drag = { kind: 'measure', from: a, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, moved: false };
      capture(svg, e.pointerId); draw(); return;
    }
    if (tool === 'calibrate') {
      // two points on the image whose distance is known (a wall's length written on the plan, a scale bar)
      if (!calib) { calib = at; draw(); return; }
      const a = calib; calib = null; draw();
      if (Math.hypot(at.x - a.x, at.y - a.y) > 0.01) o.onCalibrate?.(a, at);
      return;
    }
    if (tool === 'underlay') {
      const u = o.underlay?.(); if (!u) return;
      drag = { kind: 'underlay', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, start: { x: u.x, y: u.y } };
      capture(svg, e.pointerId); return;
    }
    if (tool === 'erase') { drag = { kind: 'erase', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, erased: 0 }; eraseAt(e.clientX, e.clientY); capture(svg, e.pointerId); return; }
    if (tool === 'room') { rect = { a: snapPt(at, null, false), b: snapPt(at, null, false) }; capture(svg, e.pointerId); draw(); return; }
    if (tool === 'door' || tool === 'window' || tool === 'opening') {
      const nw = nearestWall(at);
      if (nw) {
        const size = OPENING_SIZE[tool]; const l = len(nw.w);
        const w = Math.min(size.w, l - 0.1);
        const op: Opening = { id: uid(), wall: nw.w.id, at: Math.min(Math.max(snap(nw.at), w / 2), l - w / 2), w, h: Math.min(size.h, P().wallHeight - 0.1), kind: tool, ...(size.sill !== undefined ? { sill: size.sill } : {}) };
        P().openings.push(op);
        o.onChange(true); setSel({ kind: 'opening', id: op.id }); setTool('select');
      }
      return;
    }
    if ((FLOOR_TOOLS as readonly string[]).includes(tool)) {
      const it: Item = newFloorItem(tool as typeof FLOOR_TOOLS[number], snap(at.x), snap(at.y));
      P().items.push(it); o.onChange(true); setSel({ kind: 'item', id: it.id });
      // visitors one after another; the rest one at a time
      if (tool !== 'visitor') setTool('select');
      return;
    }
    if (tool === 'name') {
      void o.askName(`Room ${P().rooms.length + 1}`).then((name) => {
        if (!name) return;
        const r = { id: uid(), name: name.slice(0, 120), x: snap(at.x), y: snap(at.y) };
        P().rooms.push(r); o.onChange(true); setSel({ kind: 'room', id: r.id }); setTool('select');
      });
      return;
    }
    // select: a wall's end, an object, an opening, a room name, a wall — else pan
    const el = t.closest('[data-turn],[data-end],[data-item],[data-opening],[data-room],[data-wall]');
    if (el instanceof SVGElement && el.dataset.turn) {
      drag = { kind: 'turn', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, ref: el.dataset.turn, moved: false };
    } else if (el instanceof SVGElement && el.dataset.end) {
      const w = P().walls.find((x) => x.id === el.dataset.wall)!;
      const q = w[el.dataset.end as 'a' | 'b'];
      const pts = P().walls.flatMap((x) => (['a', 'b'] as const).filter((k) => Math.abs(x[k].x - q.x) < 1e-6 && Math.abs(x[k].y - q.y) < 1e-6).map((k) => ({ w: x, end: k, was: { ...x[k] } })));
      drag = { kind: 'vertex', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, pts, moved: false };
    } else if (el instanceof SVGElement && el.dataset.item) {
      setSel({ kind: 'item', id: el.dataset.item });
      const it = P().items.find((x) => x.id === el.dataset.item)!;
      drag = { kind: 'item', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, ref: it.id, moved: false, start: isWallItem(it) ? { x: it.at, y: 0 } : { x: it.x, y: it.y } };
    } else if (el instanceof SVGElement && el.dataset.opening) {
      setSel({ kind: 'opening', id: el.dataset.opening });
      const op = P().openings.find((x) => x.id === el.dataset.opening)!;
      drag = { kind: 'opening', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, ref: op.id, moved: false, start: { x: op.at, y: 0 } };
    } else if (el instanceof SVGElement && el.dataset.room) {
      setSel({ kind: 'room', id: el.dataset.room });
      const r = P().rooms.find((x) => x.id === el.dataset.room)!;
      drag = { kind: 'room', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, ref: r.id, moved: false, start: { x: r.x, y: r.y } };
    } else if (el instanceof SVGElement && el.dataset.wall) {
      setSel({ kind: 'wall', id: el.dataset.wall });
    } else {
      setSel(null);
      drag = { kind: 'pan', from: at, px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, moved: false };
    }
    capture(svg, e.pointerId);
  };
  const isClosed = (pt: Pt) => P().walls.filter((w) => (w.a.x === pt.x && w.a.y === pt.y) || (w.b.x === pt.x && w.b.y === pt.y)).length >= 2;

  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      if (touches.size < 2) return;
      const [p1, p2] = [...touches.values()]; const r = svg.getBoundingClientRect();
      const d = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1; const mx = (p1.x + p2.x) / 2; const my = (p1.y + p2.y) / 2;
      const ns = Math.min(400, Math.max(4, pinch.scale * (d / pinch.d)));
      // the plan point under the fingers' first midpoint stays under their midpoint now
      const px0 = (pinch.mx - r.left - pinch.ox) / pinch.scale; const py0 = (pinch.my - r.top - pinch.oy) / pinch.scale;
      scale = ns; ox = mx - r.left - px0 * ns; oy = my - r.top - py0 * ns;
      host.dataset.scale = String(Math.round(scale)); draw(); return;
    }
    const at = toPlan(e);
    if (tool === 'measure' || tool === 'calibrate') hover = snapPt(at, null, e.shiftKey);
    if (tool === 'wall' || tool === 'free') { hover = snapPt(at, chain, e.shiftKey); draw(); return; }
    if (tool === 'door' || tool === 'window' || tool === 'opening') { hover = at; draw(); return; }
    if (rect) { rect.b = snapPt(at, null, false); draw(); return; }
    if (!drag) { if (tool === 'measure' || tool === 'calibrate') draw(); return; }
    const dx = e.clientX - drag.px; const dy = e.clientY - drag.py;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    const mx = e.clientX - drag.lx; const my = e.clientY - drag.ly; drag.lx = e.clientX; drag.ly = e.clientY;
    if (drag.kind === 'pan') { ox += mx; oy += my; draw(); return; }   // by the pointer's own steps (touch has no movementX everywhere)
    if (drag.kind === 'measure') { ruler = { a: drag.from, b: snapPt(at, drag.from, e.shiftKey) }; draw(); return; }
    if (drag.kind === 'underlay') { o.onUnderlayMove?.(snap(drag.start!.x + at.x - drag.from.x, 0.01), snap(drag.start!.y + at.y - drag.from.y, 0.01), false); draw(); return; }
    if (drag.kind === 'erase') { eraseAt(e.clientX, e.clientY); return; }
    if (drag.kind === 'vertex') {
      const moving = drag.pts!.map((x) => x.w);
      const pt = snapPt(at, null, false, moving);
      for (const { w, end } of drag.pts!) w[end] = { ...pt };
      clampOpenings(); o.onChange(false); draw(); return;
    }
    if (drag.kind === 'turn') {
      const it = P().items.find((x) => x.id === drag!.ref);
      if (!it || isWallItem(it)) return;
      // the angle from the object's centre to the pointer; the handle sits straight "up" in the object's own frame
      const deg = (Math.atan2(at.x - it.x, -(at.y - it.y)) * 180) / Math.PI - faceTurn(it);
      const step = e.shiftKey ? 15 : 1;
      it.rot = turnOf(Math.round(deg / step) * step);
      o.onChange(false); draw(); return;
    }
    if (drag.kind === 'item') {
      const it = P().items.find((x) => x.id === drag!.ref); if (!it) return;
      if (isWallItem(it)) {
        // along its wall; onto another wall when the pointer comes close to it
        const nw = nearestWall(at, 0.8);
        if (nw && nw.w.id !== it.wall) { it.wall = nw.w.id; it.side = nw.side; }
        const w = P().walls.find((x) => x.id === it.wall)!;
        const pr = project(w, at);
        const sn = wallSnap(P(), it, pr.at, it.y);   // to the wall's middle or equal gaps (plan.ts), else the 5 cm grid
        it.at = Math.min(Math.max(sn.guideAt ?? snap(pr.at, 0.05), it.w / 2), len(w) - it.w / 2);
        guide = sn.guideAt !== null && it.at === sn.guideAt ? { w, at: it.at, side: it.side } : null;
      } else { it.x = snap(drag.start!.x + (at.x - drag.from.x), 0.05); it.y = snap(drag.start!.y + (at.y - drag.from.y), 0.05); }
      o.onChange(false); draw(); return;
    }
    if (drag.kind === 'opening') {
      const op = P().openings.find((x) => x.id === drag!.ref); const w = op && P().walls.find((x) => x.id === op.wall);
      if (!op || !w) return;
      op.at = Math.min(Math.max(snap(project(w, at).at, 0.05), op.w / 2), len(w) - op.w / 2);
      o.onChange(false); draw(); return;
    }
    if (drag.kind === 'room') {
      const r = P().rooms.find((x) => x.id === drag!.ref); if (!r) return;
      r.x = snap(drag.start!.x + (at.x - drag.from.x)); r.y = snap(drag.start!.y + (at.y - drag.from.y));
      o.onChange(false); draw();
    }
  };
  const onUp = (e?: PointerEvent) => {
    if (guide) { guide = null; draw(); }
    if (e?.pointerType === 'touch') {
      touches.delete(e.pointerId);
      if (pinch) { if (touches.size < 2) pinch = null; return; }
    }
    if (drag?.kind === 'measure') { if (!drag.moved) ruler = null; drag = null; draw(); return; }
    if (drag?.kind === 'underlay') { const d = drag; drag = null; if (d.moved) { const u = o.underlay?.(); if (u) o.onUnderlayMove?.(u.x, u.y, true); } return; }
    if (rect) {
      const { a, b } = rect; rect = null;
      if (Math.abs(a.x - b.x) >= 0.5 && Math.abs(a.y - b.y) >= 0.5) {
        addWalls(P(), roomWalls(a.x, a.y, b.x, b.y));   // a wall shared with a room beside it only once
        P().rooms.push({ id: uid(), name: `Room ${P().rooms.length + 1}`, x: snap((a.x + b.x) / 2), y: snap((a.y + b.y) / 2) });
        o.onChange(true); setTool('select');
      }
      draw(); return;
    }
    if (drag?.kind === 'erase') { if (drag.erased) o.onChange(true); drag = null; return; }
    if (drag?.moved && drag.kind === 'vertex') {
      // a wall's end dragged so that it lies on another wall: back where it was; else joined where it ends
      const moved = [...new Set(drag.pts!.map((x) => x.w))];
      if (moved.some((w) => len(w) < 0.05 || lyingOn(P(), w, moved))) {
        for (const x of drag.pts!) x.w[x.end] = { ...x.was };
        o.notice?.('A wall can\'t lie on another wall — moved back.');
        clampOpenings(); o.onChange(false); draw(); drag = null; return;
      }
      for (const w of moved) if (P().walls.includes(w)) connect(P(), w);
    }
    if (drag?.moved && drag.kind !== 'pan') o.onChange(true);
    drag = null;
  };
  /** openings stay within their (shortened) walls */
  // the eraser: whatever is under the pointer — a wall (with its doors, windows and what hangs on it), an object, a
  // door or window, a room name
  function eraseAt(cx: number, cy: number) {
    const el = document.elementFromPoint(cx, cy)?.closest('[data-item],[data-opening],[data-room],[data-wall]');
    if (!(el instanceof SVGElement) || !drag) return;
    const p = P();
    if (el.dataset.item) p.items = p.items.filter((x) => x.id !== el.dataset.item);
    else if (el.dataset.opening) p.openings = p.openings.filter((x) => x.id !== el.dataset.opening);
    else if (el.dataset.room) { p.rooms = p.rooms.filter((x) => x.id !== el.dataset.room); if (p.route) p.route = p.route.filter((x) => x !== el.dataset.room); }
    else if (el.dataset.wall) eraseWall(p, el.dataset.wall);
    else return;
    drag.erased = (drag.erased ?? 0) + 1;
    if (sel) setSel(null);
    o.onChange(false); draw();
  }
  function clampOpenings() {
    for (const op of P().openings) {
      const w = P().walls.find((x) => x.id === op.wall); if (!w) continue;
      const l = len(w); op.w = Math.min(op.w, Math.max(0.2, l - 0.05)); op.at = Math.min(Math.max(op.at, op.w / 2), l - op.w / 2);
    }
  }
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const k = Math.exp(-e.deltaY * 0.0015);
    const ns = Math.min(400, Math.max(4, scale * k));
    const cx = e.clientX - r.left; const cy = e.clientY - r.top;
    ox = cx - ((cx - ox) * ns) / scale; oy = cy - ((cy - oy) * ns) / scale; scale = ns;
    host.dataset.scale = String(Math.round(scale)); draw();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { chain = null; rect = null; ruler = null; calib = null; if (tool !== 'select') setTool('select'); else setSel(null); draw(); }
  };
  const onDbl = () => { if (tool === 'wall' || tool === 'free') { chain = null; draw(); } };

  function setSel(s: Selection) { sel = s; o.onSelect(s); draw(); }
  function setTool(t: Tool) { tool = t; chain = null; rect = null; hover = null; calib = null; if (t !== 'measure') ruler = null; host.dataset.tool = t; draw(); host.dispatchEvent(new CustomEvent('xp-tool', { detail: t })); }
  function fit() {
    const p = P();
    const xs = [...p.walls.flatMap((w) => [w.a.x, w.b.x]), ...p.items.filter((i) => !isWallItem(i)).map((i) => (i as { x: number }).x)];
    const ys = [...p.walls.flatMap((w) => [w.a.y, w.b.y]), ...p.items.filter((i) => !isWallItem(i)).map((i) => (i as { y: number }).y)];
    const u = o.underlay?.();
    if (u && !p.walls.length) { xs.push(u.x, u.x + u.w); ys.push(u.y, u.y + u.h); }   // only the image yet: show all of it
    const W = host.clientWidth || 800; const H = host.clientHeight || 600;
    if (!xs.length) { scale = 50; ox = 60; oy = 60; draw(); return; }
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    scale = Math.min(200, Math.max(6, Math.min((W - 120) / Math.max(x1 - x0, 1), (H - 120) / Math.max(y1 - y0, 1))));
    ox = (W - (x1 - x0) * scale) / 2 - x0 * scale; oy = (H - (y1 - y0) * scale) / 2 - y0 * scale;
    draw();
  }

  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointercancel', onUp);
  svg.addEventListener('wheel', onWheel, { passive: false });
  svg.addEventListener('keydown', onKey);
  svg.addEventListener('dblclick', onDbl);
  svg.addEventListener('contextmenu', (e) => e.preventDefault());
  const ro = new ResizeObserver(() => draw());
  ro.observe(host);
  requestAnimationFrame(fit);

  return {
    setTool, select: (s) => { sel = s; draw(); }, redraw: draw, fit, tool: () => tool,
    hitAt: (cx, cy) => {
      const at = toPlan({ clientX: cx, clientY: cy }); const nw = nearestWall(at);
      return nw ? { kind: 'wall', wall: nw.w.id, side: nw.side, at: snap(nw.at, 0.05), y: 1.55 } : { kind: 'floor', x: snap(at.x, 0.05), y: snap(at.y, 0.05) };
    },
    destroy: () => { ro.disconnect(); host.innerHTML = ''; },
  };
}
