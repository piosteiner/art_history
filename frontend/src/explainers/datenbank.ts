// Erklärung "datenbank": how this PostgreSQL database looks — eight of its tables with real rows around Vermeer's
// Astronomer (a snapshot of 15 December 2026: ids, values and row counts as they were then), lines from a row's foreign
// keys to the rows they name, two SQL questions with their real answers, and MuseumPlus's terms beside these.
// Static on purpose: the public API shows entries, not the tables' raw rows and ids.
import { escape } from '../html';

interface Table { k: string; n: number; cols: string[]; fk: Record<string, string>; rows: (string | number | null)[][]; name: (r: (string | number | null)[]) => string }

const TABLES: Table[] = [
  { k: 'artworks', n: 4270, cols: ['id', 'title', 'creator_id', 'created', 'current_institution_id', 'inventory_number'],
    fk: { creator_id: 'artists', current_institution_id: 'institutions' },
    rows: [[816, "L'Astronome", 150, '[1668-01-01,1669-01-01)', 329, 'RF 1983-28']], name: (r) => `«${r[1]}»` },
  { k: 'artists', n: 1291, cols: ['id', 'name', 'lifespan'], fk: {}, rows: [[150, 'Johannes Vermeer', '[1632-10-01,1675-12-16)']], name: (r) => String(r[1]) },
  { k: 'institutions', n: 1428, cols: ['id', 'name', 'place_id'], fk: { place_id: 'places' },
    rows: [[329, 'Department of Paintings of the Louvre', 15], [333, 'Louvre Museum', 15]], name: (r) => String(r[1]) },
  { k: 'places', n: 1695, cols: ['id', 'name'], fk: {}, rows: [[15, 'Paris']], name: (r) => String(r[1]) },
  { k: 'people', n: 3710, cols: ['id', 'name', 'lifespan'], fk: {},
    rows: [[477, 'Alphonse James de Rothschild', '[1827-02-01,1905-05-27)'], [487, 'Édouard Alphonse James de Rothschild', '[1868-02-24,1949-07-01)'],
      [491, 'Guy de Rothschild', '[1909-05-21,2007-06-13)']], name: (r) => String(r[1]) },
  { k: 'provenance', n: 13801,
    cols: ['id', 'artwork_id', 'position', 'role', 'method', 'owner_artist_id', 'owner_person_id', 'owner_institution_id', 'owner_label', 'acquired_label', 'ended_label'],
    fk: { artwork_id: 'artworks', owner_artist_id: 'artists', owner_person_id: 'people', owner_institution_id: 'institutions' },
    rows: [[3017, 816, 0, 'owner', 'creation', 150, null, null, null, '1668', null],
      [3033, 816, 16, 'owner', 'purchase', null, 477, null, null, 'before 1888', '1905'],
      [3034, 816, 17, 'owner', 'inheritance', null, 487, null, null, '1905', '1940'],
      [3035, 816, 18, 'possessor', 'confiscation', null, null, null, 'German occupation authorities', '1940', '1945'],
      [3036, 816, 19, 'owner', 'restitution', null, 487, null, null, '1946', '1949'],
      [3037, 816, 20, 'owner', 'inheritance', null, 491, null, null, '1949', null],
      [3038, 816, 21, 'owner', 'in_lieu', null, null, 333, null, '1982–1983', null]],
    name: (r) => `Schritt ${r[2]} der Provenienz von Werk ${r[1]}` },
  { k: 'citations', n: 87261, cols: ['id', 'provenance_id', 'source_id'], fk: { provenance_id: 'provenance', source_id: 'bibliography' },
    rows: [[8819, 3017, 241], [8835, 3033, 241], [8836, 3034, 241], [8837, 3035, 241], [8838, 3036, 241], [8839, 3037, 241], [8840, 3038, 241]],
    name: (r) => `Quelle für Provenienzschritt ${r[1]}` },
  { k: 'bibliography', n: 5373, cols: ['id', 'slug', 'kind', 'name', 'url'], fk: {},
    rows: [[241, 'louvre-collections', 'web', 'Collections', 'https://collections.louvre.fr']], name: (r) => `«${r[3]}» des Louvre` },
];
const BY = Object.fromEntries(TABLES.map((t) => [t.k, t]));
const rowOf = (k: string, id: unknown) => BY[k].rows.find((r) => r[0] === id)!;
const num = (n: number) => n.toLocaleString('de-CH');
type Link = { col: string; from: [string, number]; to: [string, number] };

function links(k: string, id: number) {
  const t = BY[k];
  const r = rowOf(k, id);
  const out: Link[] = [];
  const inc: Link[] = [];
  t.cols.forEach((c, i) => { const to = t.fk[c]; if (to && r[i] !== null && BY[to].rows.some((x) => x[0] === r[i])) out.push({ col: c, from: [k, id], to: [to, r[i] as number] }); });
  for (const o of TABLES) o.cols.forEach((c, i) => {
    if (o.fk[c] === k) for (const x of o.rows) if (x[i] === id) inc.push({ col: c, from: [o.k, x[0] as number], to: [k, id] });
  });
  return { out, inc };
}

const tableHtml = (t: Table) => `<div class="xdb-t" style="--area:${t.k}"><h5>${t.k}<span>${num(t.n)} Zeilen</span></h5>
  <div class="scroll"><table><thead><tr>${t.cols.map((c) => `<th class="${c === 'id' ? 'pk' : t.fk[c] ? 'fk' : ''}" title="${c === 'id' ? 'Primärschlüssel' : t.fk[c] ? `Fremdschlüssel → ${t.fk[c]}` : ''}">${c}</th>`).join('')}</tr></thead>
  <tbody>${t.rows.map((r) => `<tr data-t="${t.k}" data-id="${r[0]}" tabindex="0">${r.map((v, i) => (v === null ? '<td class="null">NULL</td>'
    : `<td class="${t.fk[t.cols[i]] ? 'fk' : ''}" data-c="${t.cols[i]}">${escape(String(v))}</td>`)).join('')}</tr>`).join('')}</tbody></table></div></div>`;

const SQL1 = `<span class="k">SELECT</span> pp.position, pp.owner_name, p.role, pp.period
<span class="k">FROM</span> provenance_periods pp
<span class="k">JOIN</span> provenance p <span class="k">ON</span> p.id = pp.id
<span class="k">JOIN</span> artworks a <span class="k">ON</span> a.id = pp.artwork_id
<span class="k">WHERE</span> a.slug = <span class="s">'the-astronomer'</span>
  <span class="k">AND</span> pp.period &amp;&amp; daterange(<span class="s">'1933-01-01'</span>, <span class="s">'1945-12-31'</span>)
<span class="k">ORDER BY</span> pp.position;`;
const SQL2 = `<span class="k">SELECT DISTINCT</span> a.title, ar.name, i.name
<span class="k">FROM</span> provenance p
<span class="k">JOIN</span> artworks a <span class="k">ON</span> a.id = p.artwork_id
<span class="k">LEFT JOIN</span> artists ar <span class="k">ON</span> ar.id = a.creator_id
<span class="k">LEFT JOIN</span> institutions i <span class="k">ON</span> i.id = a.current_institution_id
<span class="k">WHERE</span> p.owner_person_id = 487  <span class="c">-- Édouard de Rothschild</span>
<span class="k">ORDER BY</span> 1;`;

export function mount(el: HTMLElement) {
  el.innerHTML = `<h4>So sieht diese Datenbank aus</h4>
  <p>Eine PostgreSQL-Datenbank besteht aus <b>Tabellen</b>. Jede Zeile ist ein Ding, jede Spalte eine Eigenschaft davon, und eine Zeile verweist mit einer Nummer auf eine Zeile einer anderen Tabelle. Hier echte Zeilen dieser Datenbank rund um Vermeers <i>Astronom</i> — ein Klick auf eine Zeile zeigt, worauf ihre Nummern verweisen und welche Zeilen auf sie verweisen.</p>
  <div class="xdb-grid"><svg class="xdb-lines" aria-hidden="true"></svg>${TABLES.map(tableHtml).join('')}</div>
  <div class="xpl-info" aria-live="polite"></div>
  <p class="xpl-note">Gezeigt sind nur einige Zeilen und Spalten jeder Tabelle. Stand der Zeilen und Zahlen: 15. Dezember 2026.</p>
  <div class="xdb-terms">
    <div><b>Tabelle</b>Eine Art von Dingen: Kunstwerke, Personen, Provenienzschritte. Wie ein Excel-Blatt, aber mit Regeln.</div>
    <div><b>Zeile</b>Ein Ding: <i>L'Astronome</i> ist Zeile 816 von <code>artworks</code>.</div>
    <div><b>Spalte</b>Eine Eigenschaft mit festem Typ: Text, Zahl, Zeitraum. Eine Spalte vom Typ <code>daterange</code> nimmt nur Zeiträume an.</div>
    <div><b>Primärschlüssel</b>Die eigene Nummer der Zeile (<code>id</code>): eindeutig und nie wieder vergeben, damit sich andere Zeilen darauf verlassen können.</div>
    <div><b>Fremdschlüssel</b>Eine Spalte mit der Nummer einer anderen Tabelle: <code>creator_id = 150</code> heisst «gemacht von Zeile 150 der Künstler:innen». Eine Nummer, die es nicht gibt, lehnt die Datenbank ab.</div>
  </div>
  <div class="xdb-q">
    <div><b>Wer besass den <i>Astronomen</i> zwischen 1933 und 1945?</b>
      <p class="xpl-note">Der Zeitraum eines Schritts ist ein <code>daterange</code>; <code>&amp;&amp;</code> heisst «überschneidet sich».</p><pre>${SQL1}</pre></div>
    <div class="scroll"><table><thead><tr><th>position</th><th>owner_name</th><th>role</th><th>period</th></tr></thead><tbody>
      <tr><td>17</td><td>Édouard Alphonse James de Rothschild</td><td>owner</td><td>[1905-01-01,1941-01-01)</td></tr>
      <tr><td>18</td><td>German occupation authorities</td><td>possessor</td><td>[1940-01-01,1946-01-01)</td></tr></tbody></table></div>
    <div><b>Welche Werke gingen durch dieselben Hände?</b>
      <p class="xpl-note">Jeder Schritt mit Zeile 487 der Personen, dazu das Werk, seine Künstler:in und sein Museum.</p><pre>${SQL2}</pre></div>
    <div class="scroll"><table><thead><tr><th>title</th><th>artist</th><th>museum</th></tr></thead><tbody>
      <tr><td>Diana and Her Nymphs Departing for the Hunt</td><td>Peter Paul Rubens</td><td>Cleveland Museum of Art</td></tr>
      <tr><td>L'Astronome</td><td>Johannes Vermeer</td><td>Department of Paintings of the Louvre</td></tr></tbody></table></div>
  </div>
  <p class="xpl-note">Beide Antworten sind echt: am 15. Dezember 2026 auf dieser Datenbank ausgeführt.</p>
  <h4 style="margin-top:1rem">Dieselben Ideen in MuseumPlus</h4>
  <p>Die Entwicklerdokumentation von zetcom erklärt MuseumPlus mit diesen Vergleichen. Der Unterschied: MuseumPlus baut die Tabellen jedes Museums aus denselben allgemeinen Teilen; die Tabellen hier sind für kunsthistorische Fragen gebaut.</p>
  <div class="xdb-map">
    <div><span><b>Modul</b><small>Objekte, Adressen, Ausstellungen …</small></span><span>=</span><span><b>Tabelle</b><small>artworks, people, events …</small></span></div>
    <div><span><b>Item</b><small>ein Datensatz</small></span><span>=</span><span><b>Zeile</b><small>Zeile 816 von artworks</small></span></div>
    <div><span><b>dataField</b><small>z. B. ObjObjectNumberLnu</small></span><span>=</span><span><b>Spalte</b><small>inventory_number</small></span></div>
    <div><span><b>moduleReference</b><small>«ähnlich einem Fremdschlüssel»</small></span><span>=</span><span><b>Fremdschlüssel</b><small>creator_id → artists</small></span></div>
    <div><span><b>repeatableGroup</b><small>mehrere Zeilen in einem Datensatz</small></span><span>≈</span><span><b>Kindtabelle</b><small>provenance mit artwork_id</small></span></div>
    <div><span><b>vocabularyReference</b><small>ein Wert aus einem Thesaurus</small></span><span>≈</span><span><b>Aufzählung</b><small>role: owner, dealer, possessor …</small></span></div>
  </div>`;

  const grid = el.querySelector<HTMLElement>('.xdb-grid')!;
  const svg = el.querySelector<SVGSVGElement>('.xdb-lines')!;
  const info = el.querySelector<HTMLElement>('.xpl-info')!;
  const rowEl = (k: string, id: number) => grid.querySelector<HTMLElement>(`tr[data-t="${k}"][data-id="${id}"]`)!;
  let sel: [string, number] = ['provenance', 3035];

  const draw = () => {
    if (!el.isConnected) { observer.disconnect(); return; }
    const box = grid.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    grid.querySelectorAll('tr.sel, tr.rel').forEach((e) => e.classList.remove('sel', 'rel'));
    const [k, id] = sel;
    const { out, inc } = links(k, id);
    const me = rowEl(k, id);
    me.classList.add('sel');
    let paths = '';
    for (const l of [...out, ...inc]) {
      const a = rowEl(...l.from);
      const b = rowEl(...l.to);
      (a === me ? b : a).classList.add('rel');
      const ra = (a.querySelector(`[data-c="${l.col}"]`) ?? a).getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const right = rb.left + rb.width / 2 > ra.left + ra.width / 2;
      const ax = (right ? ra.right : ra.left) - box.left, ay = ra.top + ra.height / 2 - box.top;
      const bx = (right ? rb.left : rb.right) - box.left, by = rb.top + rb.height / 2 - box.top;
      const d = Math.max(36, Math.abs(bx - ax) / 2) * (right ? 1 : -1);
      paths += `<path d="M${ax},${ay} C${ax + d},${ay} ${bx - d},${by} ${bx},${by}"/><circle cx="${bx}" cy="${by}" r="3.5"/>`;
    }
    svg.innerHTML = paths;
    const name = (k2: string, id2: number) => escape(BY[k2].name(rowOf(k2, id2)));
    info.innerHTML = `<b>Zeile ${id} von <code>${k}</code></b> — ${name(k, id)}.`
      + (out.length ? `<br>Verweist auf: ${out.map((l) => `<code>${l.col} = ${l.to[1]}</code> → Zeile ${l.to[1]} von <code>${l.to[0]}</code> (${name(...l.to)})`).join('; ')}.` : '<br>Verweist auf keine andere Zeile.')
      + (inc.length ? `<br>Darauf verweisen: ${inc.map((l) => `Zeile ${l.from[1]} von <code>${l.from[0]}</code> (${name(...l.from)}) über <code>${l.col}</code>`).join('; ')}.` : '');
  };
  const pick = (tr: HTMLElement | null) => { if (tr?.dataset.t) { sel = [tr.dataset.t, Number(tr.dataset.id)]; draw(); } };
  grid.addEventListener('click', (e) => pick((e.target as HTMLElement).closest('tbody tr')));
  grid.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    pick((e.target as HTMLElement).closest('tbody tr'));
  });
  const observer = new ResizeObserver(draw);
  observer.observe(grid);
  grid.querySelectorAll('.scroll').forEach((s) => s.addEventListener('scroll', draw, { passive: true }));
  draw();
}
