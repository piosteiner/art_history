// Erklärung "provenienz-karte": how an artwork's provenance becomes stops and lines on the map — with the live data of
// the API (/v1/map/artworks/<slug> → `provenance`, the detail's `travel`) for four works that show different cases.
// A schematic map (inline SVG, the stops' bounding box, no tiles) beside the list of steps: where each step is put and
// why (place_basis, chosen by provenance_stops() in Postgres), what kind of line leads there (as map-provenance.ts draws
// it), steps without a place and the gaps apart. A step picked in the list or on the map is marked in both.
import './provenienz-karte.css';
import { getEntity, getEntityMap } from '../api';
import { escape } from '../html';
import type { ProvenanceGap, ProvenanceMap, ProvenanceMapStep, ProvenanceSegmentProps, ProvenanceStopProps } from '../types';

const WORKS = [
  { slug: 'the-astronomer', label: 'Vermeer, L\'Astronome', why: 'jeder Schritt mit eigenem Ort' },
  { slug: 'la-seine-a-port-marly', label: 'Sisley, La Seine à Port-Marly', why: 'erschlossener Ort, Ausstellungen, weite Reise, Lücke 1933–1945' },
  { slug: 'in-the-conservatory', label: 'Manet, Im Wintergarten', why: 'Entstehungsort, Rückkehr nach einer Leihgabe' },
  { slug: 'chuson-daishi', label: 'Chūson Daishi', why: 'Sitz der Institution, nur erschlossene Linien' },
];

const BASIS: Record<ProvenanceStopProps['place_basis'], string> = {
  recorded: 'Der Ort ist im Schritt selbst erfasst.',
  holder_seat: 'Kein eigener Ort erfasst: der Sitz der besitzenden Institution.',
  created_in: 'Die Entstehung: der erfasste Entstehungsort des Werks.',
  artist_residence: 'Wahrscheinlich: der Ort, an dem die Künstler:in während der Entstehung am längsten war (ein Gleichstand ergibt keinen Ort). Auf der Karte hohl.',
  artist_workplace: 'Wahrscheinlich: der einzige undatierte Arbeitsort der Künstler:in. Auf der Karte hohl.',
  returned: 'Zurück: Nach einer beendeten Verwahrung, Vermittlung oder Inbesitznahme ging das Werk an die Eigentümer:in zurück, nach der letzten Ausstellung nach Hause.',
};
const probable = (s: ProvenanceStopProps) => s.place_basis === 'artist_residence' || s.place_basis === 'artist_workplace';

type Stop = ProvenanceStopProps & { lon: number; lat: number };
type Seg = ProvenanceSegmentProps & { line: [number, number][] };
interface Loaded { stops: Stop[]; segs: Seg[]; unplaced: ProvenanceMapStep[]; gaps: ProvenanceGap[]; travel: { km: number; legs: number; placed: number; steps: number } | null; name: string }

const cache = new Map<string, Promise<Loaded>>();
function load(slug: string) {
  if (!cache.has(slug)) cache.set(slug, Promise.all([getEntityMap('artworks', slug), getEntity('artworks', slug).catch(() => null)]).then(([m, d]) => {
    const p: ProvenanceMap = m.provenance ?? { type: 'FeatureCollection', features: [], unplaced: [] };
    const stops: Stop[] = [];
    const segs: Seg[] = [];
    for (const f of p.features) {
      if (f.properties.layer === 'provenance_stop' && f.geometry.type === 'Point') {
        const [lon, lat] = f.geometry.coordinates as [number, number];
        stops.push({ ...(f.properties as ProvenanceStopProps), lon, lat });
      } else if (f.properties.layer === 'provenance_segment' && f.geometry.type === 'LineString') {
        segs.push({ ...(f.properties as ProvenanceSegmentProps), line: f.geometry.coordinates as [number, number][] });
      }
    }
    return { stops, segs, unplaced: p.unplaced ?? [], gaps: p.gaps ?? [], travel: d && 'travel' in d ? (d.travel ?? null) : null, name: m.entity.name };
  }));
  return cache.get(slug)!;
}

/** great-circle distance in km (the same line the site's total follows, here per segment) */
function km([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}
const num = (n: number) => Math.round(n).toLocaleString('de-CH');
const kindOf = (s: Seg) => (s.move ? 'move' : s.implied ? 'implied' : s.direct ? 'direct' : 'gap');
const KIND_TEXT: Record<string, string> = {
  move: 'Weg derselben Halter:in (Ausstellung, Umzug): durchgezogen',
  direct: 'Übergabe direkt belegt: durchgezogen',
  gap: 'Übergabe nicht belegt, dazwischen können weitere Besitzer:innen liegen: gestrichelt',
  implied: 'nur erschlossen (Entstehung, Leihgabe oder ein erschlossener Ort): gepunktet und blass',
};
const holder = (s: ProvenanceMapStep) => s.kind === 'creation' ? `Entstehung${s.holder ? ` (${s.holder.name})` : ''}`
  : `${s.holder?.name ?? s.holder_label ?? 'unbekannt'}${s.kind === 'loan' ? ' (Leihgabe)' : ''}`;
const years = (g: ProvenanceGap) => g.period ? `${g.period.from?.slice(0, 4) ?? '?'}–${g.period.to?.slice(0, 4) ?? '?'}` : '?';

export function mount(el: HTMLElement) {
  el.innerHTML = `<h4>Wie die Provenienz auf die Karte kommt</h4>
  <p>Die Schritte stehen in der Tabelle <code>provenance</code> (dazu weitere Orte eines Schritts in <code>provenance_places</code> und Inventare, Ausstellungen, Sichtungen in <code>provenance_records</code>). Die View <code>provenance_chain</code> ordnet sie wie die Quellen: Entstehung, Schritte, Leihgabe. Die Funktion <code>provenance_stops()</code> in Postgres wählt für jeden Schritt einen Ort und sagt, warum (<code>place_basis</code>). Die API (<code>/v1/map/artworks/…</code>) paart mit der Fensterfunktion <code>lag()</code> jeden Ort mit dem vorherigen zu einer Linie, und <code>map-provenance.ts</code> zeichnet Punkte und Linien auf die Karte. Die Reisedistanz (<code>artwork_travel()</code>) misst entlang derselben Orte. Hier die echten Daten von vier Werken:</p>
  <div class="xpk-works" role="group" aria-label="Werk wählen">${WORKS.map((w, i) => `<button type="button" data-slug="${w.slug}" aria-pressed="${i === 0}" title="${escape(w.why)}">${escape(w.label)}</button>`).join('')}</div>
  <p class="xpk-why xpl-note"></p>
  <div class="xpk-body" aria-live="polite"><p class="muted small">Wird geladen…</p></div>`;
  const body = el.querySelector<HTMLElement>('.xpk-body')!;
  const why = el.querySelector<HTMLElement>('.xpk-why')!;
  let current = '';

  const show = async (slug: string) => {
    current = slug;
    el.querySelectorAll<HTMLButtonElement>('.xpk-works button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === slug)));
    why.textContent = `Zeigt: ${WORKS.find((w) => w.slug === slug)?.why ?? ''}.`;
    let d: Loaded;
    try { d = await load(slug); } catch { if (current === slug) body.innerHTML = '<p class="muted small">Die Daten konnten nicht geladen werden.</p>'; return; }
    if (current !== slug) return;
    render(body, d);
  };
  el.querySelector('.xpk-works')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-slug]');
    if (b) void show(b.dataset.slug!);
  });
  void show(WORKS[0].slug);
}

function render(body: HTMLElement, d: Loaded) {
  // the schematic map: equirectangular, longitudes squeezed by the cosine of the middle latitude, fitted with a margin
  const W = 480, H = 320, M = 28;
  const pts = [...d.stops.map((s) => [s.lon, s.lat] as [number, number]), ...d.segs.flatMap((s) => s.line)];
  const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180) || 1;
  const sx = (x1 - x0) * k || 1, sy = y1 - y0 || 1;
  const scale = Math.min((W - 2 * M) / sx, (H - 2 * M) / sy);
  const ox = (W - sx * scale) / 2, oy = (H - sy * scale) / 2;
  const P = ([lon, lat]: [number, number]): [number, number] => [ox + (lon - x0) * k * scale, H - (oy + (lat - y0) * scale)];

  // several steps at one place share one marker, as on the site
  const places = new Map<string, { at: [number, number]; stops: Stop[]; name: string }>();
  for (const s of d.stops) {
    const key = `${s.lon.toFixed(4)},${s.lat.toFixed(4)}`;
    if (!places.has(key)) places.set(key, { at: P([s.lon, s.lat]), stops: [], name: s.place.name });
    places.get(key)!.stops.push(s);
  }
  const segSvg = d.segs.map((s, i) => {
    const line = s.line.map(P);
    const a = line[0], b = line[line.length - 1];
    const q = s.gaps?.length && !s.move ? `<text class="xpk-gapq" x="${(a[0] + b[0]) / 2}" y="${(a[1] + b[1]) / 2 - 4}">?</text>` : '';
    return `<polyline class="xpk-seg xpk-${kindOf(s)}" data-to="${s.to_step}" data-i="${i}" points="${line.map((p) => p.join(',')).join(' ')}"/>${q}`;
  }).join('');
  const label = (st: Stop[]) => { const n = [...new Set(st.map((s) => s.step))]; return n.length > 3 ? `${n[0]}…${n[n.length - 1]}` : n.join(','); };
  const stopSvg = [...places.values()].map((p) => {
    const hollow = p.stops.every(probable);
    const steps = [...new Set(p.stops.map((s) => s.step))].join(' ');
    return `<g class="xpk-stop${hollow ? ' xpk-hollow' : ''}" data-steps=" ${steps} "><title>${escape(p.name)}: Schritt ${escape(steps.replace(/ /g, ', '))}</title>
      <circle cx="${p.at[0]}" cy="${p.at[1]}" r="11"/><text x="${p.at[0]}" y="${p.at[1] + 4}">${escape(label(p.stops))}</text>
      <text class="xpk-place" x="${p.at[0] + 14}" y="${p.at[1] - 10}">${escape(p.name)}</text></g>`;
  }).join('');

  // the list: every placed stop in chain order (step, then its further places), with why it is there and how one gets there
  const items = d.stops.map((s) => {
    const seg = d.segs.find((g) => g.to_step === s.step && Math.abs(g.line[g.line.length - 1][0] - s.lon) < 1e-6 && Math.abs(g.line[g.line.length - 1][1] - s.lat) < 1e-6
      && (g.move ? (s.part ?? 0) > 0 : (s.part ?? 0) === 0));
    const dist = seg ? km(seg.line[0], seg.line[seg.line.length - 1]) : null;
    const part = (s.part ?? 0) > 0 ? ` <span class="xpk-tag">${s.place_basis === 'returned' ? 'zurück' : 'weiterer Ort'}${s.part_label ? `: ${escape(s.part_label)}` : ''}</span>` : '';
    return `<li><button type="button" data-step="${s.step}" aria-pressed="false"><b>Schritt ${s.step} von ${s.steps}</b> ${escape(holder(s))}${part}
      <span class="xpk-row"><span class="xpk-pin${probable(s) ? ' xpk-hollow' : ''}"></span>${escape(s.place.name)}${s.precision && s.precision !== 'settlement' ? ` <span class="muted">(${escape(s.precision)})</span>` : ''}</span>
      <span class="xpk-row muted">${BASIS[s.place_basis]} <code>${s.place_basis}</code></span>
      ${seg ? `<span class="xpk-row"><span class="xpk-line xpk-${kindOf(seg)}"></span>${seg.move ? `innerhalb von Schritt ${seg.from_step}` : `von Schritt ${seg.from_step}`}: ${KIND_TEXT[kindOf(seg)]}${dist !== null && dist >= 1 ? ` · ≈ ${num(dist)} km` : ''}${seg.between.length ? ` · dazwischen ${seg.between.length} Schritt${seg.between.length === 1 ? '' : 'e'} ohne Ort` : ''}</span>` : ''}
    </button></li>`;
  }).join('');
  const unplaced = d.unplaced.length ? `<h5>Ohne Ort (${d.unplaced.length})</h5><p class="xpl-note">Für diese Schritte ist kein Ort erfasst, und keiner lässt sich erschliessen: Sie stehen unter der Karte, nicht auf ihr.</p>
    <ul class="xpk-plain">${d.unplaced.map((s) => `<li>Schritt ${s.step}: ${escape(holder(s))}</li>`).join('')}</ul>` : '';
  const gaps = d.gaps.length ? `<h5>Lücken (${d.gaps.length})</h5><p class="xpl-note">Zeiten ohne bekannte Besitzer:in (<code>provenance_coverage()</code>); eine Linie über eine Lücke trägt auf der Karte ein «?».${d.gaps.some((g) => g.in_1933_1945) ? ' Rot: in den Jahren 1933–1945.' : ''}</p>
    <ul class="xpk-plain">${d.gaps.slice(0, 6).map((g) => `<li${g.in_1933_1945 ? ' class="xpk-nazi"' : ''}>${years(g)}: zwischen ${escape(g.before ?? '–')} und ${escape(g.after ?? 'heute')}</li>`).join('')}${d.gaps.length > 6 ? `<li class="muted">… und ${d.gaps.length - 6} weitere</li>` : ''}</ul>` : '';
  const travel = d.travel ? `<p class="xpl-note">Gereist ≈ <b>${num(d.travel.km)} km</b> über ${d.travel.placed} von ${d.travel.steps} Schritten (<code>artwork_travel()</code>; die Distanzen in der Liste sind Luftlinien, hier im Browser gerechnet).</p>` : '';

  body.innerHTML = `<div class="xpk-grid">
    <figure class="xpk-map"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Schematische Karte der Provenienz von ${escape(d.name)}: ${places.size} Orte, ${d.segs.length} Linien">
      <rect width="${W}" height="${H}" class="xpk-ground"/>${segSvg}${stopSvg}</svg>
      <figcaption class="xpl-note">Schematisch: nur die Orte des Werks, ohne Landkarte. <span class="xpk-line xpk-direct"></span> belegt · <span class="xpk-line xpk-gap"></span> nicht belegt · <span class="xpk-line xpk-implied"></span> erschlossen · <span class="xpk-pin xpk-hollow"></span> wahrscheinlicher Ort</figcaption></figure>
    <div class="xpk-list"><ol class="xpk-steps">${items}</ol>${unplaced}${gaps}${travel}</div></div>`;

  const pick = (step: string) => {
    body.querySelectorAll('.xpk-steps button').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.step === step)));
    body.querySelectorAll('.xpk-stop').forEach((g) => g.classList.toggle('xpk-sel', (g as SVGGElement).dataset.steps!.includes(` ${step} `)));
    body.querySelectorAll('.xpk-seg').forEach((l) => l.classList.toggle('xpk-sel', (l as SVGElement).dataset.to === step));
  };
  body.querySelector('.xpk-steps')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-step]');
    if (b) pick(b.dataset.step!);
  });
  body.querySelector('svg')!.addEventListener('click', (e) => {
    const g = (e.target as Element).closest<SVGGElement>('.xpk-stop');
    if (!g) return;
    const first = g.dataset.steps!.trim().split(' ')[0];
    pick(first);
    body.querySelector<HTMLElement>(`.xpk-steps button[data-step="${first}"]`)?.scrollIntoView({ block: 'nearest' });
  });
}
