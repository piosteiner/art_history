// The exhibition on paper (owner 2026-12-12): the floor plan with numbered walls and works, an elevation of every wall
// side with something on it — measured from the wall's left end and the floor, as installers hang —, and the checklist
// of works with lenders, sizes and light limits. Printed from a hidden frame; "Save as PDF" in the print dialog makes the
// PDF. Works placed before their details were kept get them from the API first.
import {
  along, frame, frameOf, FRAME_NAME, isWallItem, len, LUX, outerOf, routePath, routeRooms, sensOfItem, sideRoom, wallHeight, wallPolygon, worksOf,
  arrivalsOf, levelPlan, levels, stairOf, worksAll,
  CENTRE_HEIGHT, type EntryMeta, type FloorItem, type Plan, type PlanEntry, type WallItem,
} from './plan';
import { toPlan as stairPt } from './stairs';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const m2 = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
const cmOf = (v: number) => `${Math.round(v * 1000) / 10}`;

/** the details of works placed before they were kept (one API call per work) */
export type MetaOf = (e: PlanEntry) => Promise<EntryMeta | null>;

export async function printPlan(p: Plan, title: string, metaOf: MetaOf): Promise<void> {
  // every floor's works, numbered through; a floor plan and the elevations per floor (2026-12-14)
  const works = worksAll(p); const ls = levels(p); const many = ls.length > 1;
  await Promise.all(works.filter((w) => !w.entry.meta).map(async (w) => { const m = await metaOf(w.entry).catch(() => null); if (m) w.entry.meta = m; }));
  const num = new Map<string, number[]>();   // item id → its works' numbers
  works.forEach((w, i) => num.set(w.item.id, [...(num.get(w.item.id) ?? []), i + 1]));
  const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>
    <header><h1>${esc(title)}</h1><p>Exhibition plan · ${p.rooms.length} room${p.rooms.length === 1 ? '' : 's'} · ${works.length} work${works.length === 1 ? '' : 's'} · printed ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p></header>
    ${ls.map((l) => { const q = levelPlan(p, l.id); return `<section class="page"><h2>${many ? `Floor plan · ${esc(l.name)}` : 'Floor plan'}</h2>${floorSvg(q, num)}
      <p class="small">Walls numbered in circles${many ? ' (on each floor from 1)' : ''}, works by their number in the checklist${many ? '; stairs with their walking line up, the holes of stairs from below dashed' : ''}. Room height ${m2(q.wallHeight)} m${q.rooms.some((r) => r.h) ? ' (rooms of their own height noted)' : ''}. North is up; the sun stands in the south (below) at noon.</p></section>
    ${elevations(q, num, many ? `${l.name} · ` : '')}`; }).join('')}
    <section class="page"><h2>Checklist</h2>${checklist(works)}</section>
  </body></html>`;
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  Object.assign(f.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.append(f);
  await new Promise<void>((resolve) => {
    f.addEventListener('load', () => {
      const d = f.contentDocument!;
      const imgs = [...d.images].filter((i) => !i.complete);
      let left = imgs.length;
      const go = () => { f.contentWindow!.focus(); f.contentWindow!.print(); resolve(); setTimeout(() => f.remove(), 60000); };
      if (!left) return go();
      const one = () => { if (--left <= 0) go(); };
      imgs.forEach((i) => { i.addEventListener('load', one); i.addEventListener('error', one); });
      setTimeout(() => { if (left > 0) { left = 0; go(); } }, 8000);
    }, { once: true });
    f.srcdoc = doc;
  });
}

// ---- the floor plan ----------------------------------------------------------------------------------------------
function floorSvg(p: Plan, num: Map<string, number[]>): string {
  if (!p.walls.length) return '<p>No walls drawn yet.</p>';
  const xs = p.walls.flatMap((w) => [w.a.x, w.b.x]); const ys = p.walls.flatMap((w) => [w.a.y, w.b.y]);
  const x0 = Math.min(...xs) - 1.6; const y0 = Math.min(...ys) - 1.6; const W = Math.max(...xs) - x0 + 1.6; const H = Math.max(...ys) - y0 + 1.6;
  const out: string[] = [];
  for (const w of p.walls) out.push(`<polygon class="wall" points="${wallPolygon(p, w).map((q) => `${q.x},${q.y}`).join(' ')}"/>`);
  for (const o of p.openings) {
    const w = p.walls.find((x) => x.id === o.wall); if (!w) continue;
    const a = along(w, o.at - o.w / 2); const b = along(w, o.at + o.w / 2);
    out.push(`<line class="gap" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="${w.t + 0.04}"/>`);
    if (o.kind === 'window') for (const k of [-1, 1] as const) {
      const a2 = along(w, o.at - o.w / 2, k, w.t / 4); const b2 = along(w, o.at + o.w / 2, k, w.t / 4);
      out.push(`<line class="thin" x1="${a2.x}" y1="${a2.y}" x2="${b2.x}" y2="${b2.y}"/>`);
    }
    if (o.kind === 'door') {
      const f = frame(w); const tip = { x: a.x + f.nx * o.w, y: a.y + f.ny * o.w };
      out.push(`<line class="thin" x1="${a.x}" y1="${a.y}" x2="${tip.x}" y2="${tip.y}"/><path class="thin" d="M ${tip.x} ${tip.y} A ${o.w} ${o.w} 0 0 1 ${b.x} ${b.y}"/>`);
    }
  }
  p.walls.forEach((w, i) => {
    const f = frame(w); const q = along(w, f.l / 2, -1, w.t / 2 + 0.55);
    const l = along(w, f.l / 2, -1, w.t / 2 + 0.22);
    const ang = (Math.atan2(f.uy, f.ux) * 180) / Math.PI; const up = ang > 90 || ang < -90 ? ang + 180 : ang;
    out.push(`<circle class="wallno" cx="${q.x}" cy="${q.y}" r="0.24"/><text class="wallno" x="${q.x}" y="${q.y}">${i + 1}</text>`,
      `<text class="len" x="${l.x}" y="${l.y}" transform="rotate(${up} ${l.x} ${l.y})">${m2(f.l)} m</text>`);
  });
  for (const it of p.items) {
    const n = num.get(it.id)?.join(', ') ?? '';
    if (isWallItem(it)) {
      const w = p.walls.find((x) => x.id === it.wall); if (!w) continue;
      const ow = outerOf(it).w;
      const a = along(w, it.at - ow / 2, it.side, w.t / 2 + 0.06); const b = along(w, it.at + ow / 2, it.side, w.t / 2 + 0.06);
      out.push(`<line class="item-${it.kind}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`);
      if (n) { const t = along(w, it.at, it.side, w.t / 2 + 0.38); out.push(`<text class="no" x="${t.x}" y="${t.y}">${n}</text>`); }
      continue;
    }
    const f = it as FloorItem;
    if (f.kind === 'visitor') continue;
    if (f.kind === 'stair') {
      // the steps, and the walking line from the foot with an arrow at the top
      const s = stairOf(f); const pts = (poly: { x: number; y: number }[]) => poly.map((v) => { const w = stairPt(f, v); return `${w.x},${w.y}`; }).join(' ');
      for (const t of s.treads) out.push(`<polygon class="tread" points="${pts(t.poly)}"/>`);
      const mid = (poly: { x: number; y: number }[]) => ({ x: poly.reduce((a, v) => a + v.x, 0) / poly.length, y: poly.reduce((a, v) => a + v.y, 0) / poly.length });
      const line = s.treads.filter((t) => t.branch <= 1).map((t) => mid(t.poly));
      if (line.length > 1) out.push(`<polyline class="walk" points="${pts(line)}"/>`);
      const e = s.entries[0]; const at = stairPt(f, { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 + 0.35 });
      out.push(`<text class="no" x="${at.x}" y="${at.y}">UP</text>`);
      continue;
    }
    if (f.kind === 'light') {
      // a ceiling light as on a lighting plan: a circle with a cross
      const r = f.w / 2; const k = r * 0.7071;
      out.push(`<g class="light"><circle cx="${f.x}" cy="${f.y}" r="${r}"/><line x1="${f.x - k}" y1="${f.y - k}" x2="${f.x + k}" y2="${f.y + k}"/><line x1="${f.x - k}" y1="${f.y + k}" x2="${f.x + k}" y2="${f.y - k}"/></g>`);
      continue;
    }
    out.push(`<g transform="rotate(${f.rot ?? 0} ${f.x} ${f.y})"><rect class="floor-${f.kind}" x="${f.x - f.w / 2}" y="${f.y - f.d / 2}" width="${f.w}" height="${f.d}"/></g>`);
    const label = n || (f.kind === 'bench' ? 'bench' : f.kind === 'skylight' ? 'skylight' : f.kind === 'barrier' ? '' : '');
    if (label) out.push(`<text class="no" x="${f.x}" y="${f.y}">${label}</text>`);
  }
  for (const st of arrivalsOf(p)) for (const v of stairOf(st).voids) out.push(`<polygon class="void" points="${v.map((q) => { const w = stairPt(st, q); return `${w.x},${w.y}`; }).join(' ')}"/>`);
  const order = routeRooms(p);
  if (p.showRoute) { const pts = routePath(p); if (pts.length > 1) out.push(`<polyline class="route" points="${pts.map((q) => `${q.x},${q.y}`).join(' ')}"/>`); }
  for (const r of p.rooms) out.push(`<text class="room" x="${r.x}" y="${r.y}">${p.showRoute ? `${order.indexOf(r) + 1}. ` : ''}${esc(r.name)}${r.h ? ` · ${m2(r.h)} m high` : ''}</text>`);
  // scale bar and north
  const bar = W > 30 ? 10 : 5; const bx = x0 + 0.4; const by = y0 + H - 0.5;
  out.push(`<line class="bar" x1="${bx}" y1="${by}" x2="${bx + bar}" y2="${by}"/><text class="len" x="${bx + bar / 2}" y="${by - 0.3}">${bar} m</text>`,
    `<text class="north" x="${x0 + W - 0.7}" y="${y0 + 0.9}">N ↑</text>`);
  return `<svg class="plan" viewBox="${x0} ${y0} ${W} ${H}" preserveAspectRatio="xMidYMid meet">${out.join('')}</svg>`;
}

// ---- elevations: each wall side with something on it, as seen standing in front of it ------------------------------
function elevations(p: Plan, num: Map<string, number[]>, floor = ''): string {
  const parts: string[] = [];
  p.walls.forEach((w, wi) => {
    for (const side of [1, -1] as const) {
      const items = p.items.filter((x): x is WallItem => isWallItem(x) && x.wall === w.id && x.side === side);
      if (!items.length) continue;
      const l = len(w); const H = wallHeight(p, w);
      // from side 1 the wall runs a → b left to right; from side −1 the other way
      const u = (at: number) => (side === 1 ? at : l - at);
      const room = sideRoom(p, w, side);
      const out: string[] = [];
      const Y = (v: number) => H - v;
      out.push(`<rect class="wallface" x="0" y="0" width="${l}" height="${H}"/><line class="floorline" x1="-0.3" y1="${H}" x2="${l + 0.3}" y2="${H}"/>`,
        `<line class="centre" x1="0" y1="${Y(CENTRE_HEIGHT)}" x2="${l}" y2="${Y(CENTRE_HEIGHT)}"/><text class="dim" x="${l + 0.08}" y="${Y(CENTRE_HEIGHT)}" text-anchor="start">${m2(CENTRE_HEIGHT)}</text>`);
      for (const o of p.openings.filter((x) => x.wall === w.id)) {
        const b0 = o.kind === 'window' ? o.sill ?? 0.9 : 0;
        out.push(`<rect class="opening" x="${u(o.at) - o.w / 2}" y="${Y(b0 + o.h)}" width="${o.w}" height="${o.h}"/><text class="dim" x="${u(o.at)}" y="${Y(b0 + o.h / 2)}">${o.kind}</text>`);
      }
      const edges: number[] = [0, l];
      const rows: string[] = [];
      for (const it of [...items].sort((a, b) => u(a.at) - u(b.at))) {
        const o = outerOf(it); const cx = u(it.at);
        out.push(`<rect class="el-${it.kind}" x="${cx - o.w / 2}" y="${Y(it.y + o.h / 2)}" width="${o.w}" height="${o.h}"/>`);
        if (it.kind === 'work' && (o.w > it.w + 0.001)) out.push(`<rect class="picture" x="${cx - it.w / 2}" y="${Y(it.y + it.h / 2)}" width="${it.w}" height="${it.h}"/>`);
        const n = num.get(it.id)?.join(', ');
        out.push(`<text class="elno" x="${cx}" y="${Y(it.y)}">${n ?? (it.kind === 'label' ? 'L' : 'T')}</text>`);
        if (it.kind !== 'label') edges.push(cx - o.w / 2, cx + o.w / 2);
        const f = it.kind === 'work' ? frameOf(it) : null;
        rows.push(`<tr><td>${n ?? ''}</td><td>${esc(it.entry?.title ?? it.title ?? (it.kind === 'label' ? 'Label' : 'Room text'))}</td>
          <td>${it.kind === 'work' ? `${cmOf(it.w)} × ${cmOf(it.h)}` : ''}</td><td>${cmOf(o.w)} × ${cmOf(o.h)}</td>
          <td>${m2(cx)}</td><td>${m2(it.y)}</td><td>${m2(it.y + o.h / 2)}</td>
          <td>${f ? `${FRAME_NAME[f.style]}${f.style !== 'none' ? ` ${cmOf(f.w)} cm` : ''}${f.mat ? `, mount ${cmOf(f.mat)} cm` : ''}` : ''}${w.rail && it.kind === 'work' ? ' · on wires' : ''}</td></tr>`);
      }
      // the chain of distances along the floor
      const xs = [...new Set(edges.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
      const dy = H + 0.35;
      out.push(`<line class="dimline" x1="0" y1="${dy}" x2="${l}" y2="${dy}"/>`);
      xs.forEach((x, i) => {
        out.push(`<line class="dimline" x1="${x}" y1="${dy - 0.08}" x2="${x}" y2="${dy + 0.08}"/>`);
        if (i > 0 && x - xs[i - 1] > 0.05) out.push(`<text class="dim" x="${(x + xs[i - 1]) / 2}" y="${dy + 0.25}">${m2(x - xs[i - 1])}</text>`);
      });
      parts.push(`<section class="page elevation"><h2>${esc(floor)}Wall ${wi + 1}${room ? ` · ${esc(room.name)}` : ' · outside'}</h2>
        <p class="small">${m2(l)} m long, ${m2(H)} m high${w.rail ? ', picture rail' : ''}. Seen standing in front of it; distances in metres from its left end and from the floor.</p>
        <svg class="elev" viewBox="-0.5 -0.3 ${l + 1.2} ${H + 1}" preserveAspectRatio="xMidYMid meet">${out.join('')}</svg>
        <table><thead><tr><th>No.</th><th>What</th><th>Picture (cm)</th><th>Outer (cm)</th><th>Centre from left (m)</th><th>Centre height (m)</th><th>Top edge (m)</th><th>Frame</th></tr></thead><tbody>${rows.join('')}</tbody></table></section>`);
    }
  });
  return parts.join('');
}

// ---- the checklist ------------------------------------------------------------------------------------------------
function checklist(works: ReturnType<typeof worksOf>): string {
  if (!works.length) return '<p>No works placed yet.</p>';
  const rows = works.map((w, i) => {
    const e = w.entry; const m = e.meta ?? {};
    const it = w.item;
    const size = isWallItem(it) && it.kind === 'work' ? `${cmOf(it.h)} × ${cmOf(it.w)} cm${it.guessed ? ' (not recorded — guessed)' : ''}`
      : it.kind === 'plinth' && it.work ? `${cmOf(it.work.h)} × ${cmOf(it.work.w)} × ${cmOf(it.work.d)} cm` : e.size ? `${cmOf(e.size.h)} × ${cmOf(e.size.w)} cm` : '';
    return `<tr><td>${i + 1}</td><td>${e.image ? `<img src="${esc(e.image)}" alt="">` : ''}</td><td>${esc(m.artist ?? '')}</td><td><b>${esc(e.title)}</b></td><td>${esc(m.date ?? '')}</td>
      <td>${esc(m.medium ?? '')}</td><td>${esc(m.dims ?? size)}</td><td>${esc(m.lender ?? '')}</td><td>${esc(m.inv ?? '')}</td><td>${esc(w.where)}</td><td>≤ ${LUX[sensOfItem(it)]} lux</td></tr>`;
  });
  return `<table class="checklist"><thead><tr><th>No.</th><th></th><th>Artist</th><th>Title</th><th>Date</th><th>Medium</th><th>Size</th><th>Lender</th><th>Inv. no.</th><th>Where</th><th>Light</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

const CSS = `
@page { size: A4 landscape; margin: 12mm; }
body { font: 9.5pt/1.35 Georgia, 'Times New Roman', serif; color: #1d1d1f; margin: 0; }
header h1 { font-size: 18pt; margin: 0 0 2mm; } header p { margin: 0 0 6mm; color: #555; }
h2 { font-size: 13pt; margin: 0 0 2mm; }
.page { break-after: page; } .page:last-child { break-after: auto; }
.small { font-size: 8.5pt; color: #555; margin: 1mm 0 3mm; }
svg.plan { width: 100%; height: 150mm; }
svg.elev { width: 100%; max-height: 110mm; }
svg text { font-family: Georgia, serif; text-anchor: middle; dominant-baseline: middle; }
.wall { fill: #1d1d1f; stroke: none; } .gap { stroke: #fff; } .thin { stroke: #1d1d1f; stroke-width: 0.03; fill: none; }
.len { font-size: 0.26px; fill: #555; } .room { font-size: 0.42px; font-weight: 600; }
circle.wallno { fill: #fff; stroke: #1d1d1f; stroke-width: 0.03; } text.wallno { font-size: 0.28px; }
.item-work { stroke: #a33b2b; stroke-width: 0.12; } .item-text, .item-label { stroke: #4f6d8f; stroke-width: 0.08; }
.no { font-size: 0.3px; fill: #a33b2b; font-weight: 600; }
[class^=floor-] { fill: #f1eee8; stroke: #1d1d1f; stroke-width: 0.03; } .floor-skylight { fill: none; stroke-dasharray: 0.15 0.1; } .light circle { fill: #fff6d8; stroke: #8a6d1f; stroke-width: 0.02; } .light line { stroke: #8a6d1f; stroke-width: 0.02; } .floor-barrier { fill: #7a1f1f; }
.route { fill: none; stroke: #b0472b; stroke-width: 0.06; stroke-dasharray: 0.3 0.15; }
.tread { fill: #f2efe9; stroke: #555; stroke-width: 0.02; } .walk { fill: none; stroke: #222; stroke-width: 0.035; } .void { fill: none; stroke: #555; stroke-width: 0.03; stroke-dasharray: 0.15 0.1; }
.bar { stroke: #1d1d1f; stroke-width: 0.08; } .north { font-size: 0.45px; font-weight: 600; }
.wallface { fill: #faf9f6; stroke: #1d1d1f; stroke-width: 0.02; } .floorline { stroke: #1d1d1f; stroke-width: 0.05; }
.centre { stroke: #999; stroke-width: 0.01; stroke-dasharray: 0.08 0.05; }
.opening { fill: #e7eef4; stroke: #1d1d1f; stroke-width: 0.015; }
.el-work { fill: #efe6d8; stroke: #1d1d1f; stroke-width: 0.015; } .picture { fill: #d9c9b1; stroke: #555; stroke-width: 0.008; }
.el-text, .el-label { fill: #fff; stroke: #4f6d8f; stroke-width: 0.012; }
.elno { font-size: 0.14px; font-weight: 600; } .dim { font-size: 0.11px; fill: #333; } .dimline { stroke: #333; stroke-width: 0.01; }
table { border-collapse: collapse; width: 100%; font-size: 8.5pt; margin-top: 3mm; }
th, td { border-bottom: 0.3pt solid #bbb; padding: 1.2mm 1.5mm; text-align: left; vertical-align: top; }
th { font-weight: 600; border-bottom: 0.8pt solid #1d1d1f; }
.checklist img { width: 22mm; height: 16mm; object-fit: contain; }
`;
