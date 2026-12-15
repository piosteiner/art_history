// Erklärung "netzwerk": how the network around one entry is built, stage by stage — the real pipeline of the network
// view (views/graph.ts → src/graph-group.ts) run here in the browser on live API data, with the counts before and
// after each stage, what changed, and a small radial drawing of the stage.
//   1. Rohdaten       GET /v1/graph/<plural>/<slug>?depth=…&types=… (graph_links: stored and derived links)
//   2. Provenienz     pruneProvenance()
//   3. Familie        a second request, family links four steps out (people and artists only, as graph.ts does)
//   4. Ketten         provenanceChains() + sharedParentSiblings()
//   5. Paare          mergeEdges()
//   6. Bündel         bundle()
//   7. Zeichnung      what the network view then draws (d3-force there; here only rings by distance)
// The site's bundles of works by artist use the list of all artworks (≈ 7 MB) for works whose artist is not in the
// network; here that list is not loaded — the artist is read from the works' previews (/v1/previews) instead.
import './netzwerk.css';
import { getGraph, getPreviews, getVocabulary, PLURAL } from '../api';
import { escape } from '../html';
import { bundle, bundleName, mergeEdges, provenanceChains, pruneProvenance, sharedParentSiblings, type GNode } from '../graph-group';
import type { Category, GraphEdge, GraphNode, Plural } from '../types';

/** the network view's categories (views/graph.ts GRAPH_CATEGORIES) */
const ALL: Category[] = ['family', 'influence', 'education', 'collaboration', 'membership', 'patronage', 'publication', 'depiction', 'provenance', 'architecture', 'polity', 'event', 'literature'];

const EXAMPLES: { plural: Plural; slug: string; label: string }[] = [
  { plural: 'artworks', slug: 'the-astronomer', label: 'Vermeer, «L\'Astronome»' },
  { plural: 'people', slug: 'emil-georg-buhrle', label: 'Emil Bührle (Sammler)' },
  { plural: 'artists', slug: 'ferdinand-hodler', label: 'Ferdinand Hodler' },
];

interface Stage { key: string; title: string; fn: string; nodes: (GraphNode | GNode)[]; edges: number; lines?: boolean; text: string; examples: string[]; e: { source: string; target: string }[] }

const num = (n: number) => n.toLocaleString('de-CH');
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;
const nameOf = (nodes: GraphNode[]) => { const m = new Map(nodes.map((n) => [n.id, n.name])); return (id: string) => m.get(id) ?? id; };

async function build(ex: (typeof EXAMPLES)[number]): Promise<Stage[]> {
  // the view's defaults (views/graph.ts): a collector or a museum one step, everything else two; provenance only
  // around works, people and institutions; states only around a state
  const holder = ex.plural === 'people' || ex.plural === 'institutions';
  const depth = holder ? 1 : 2;
  const cats = ALL.filter((c) => (c !== 'provenance' || ['artworks', 'people', 'institutions'].includes(ex.plural)) && (c !== 'polity' || ex.plural === 'polities'));
  const vocab = await getVocabulary();
  const types = vocab.filter((v) => cats.includes(v.category)).map((v) => v.code);
  const familyTypes = vocab.filter((v) => v.category === 'family').map((v) => v.code);
  const withFamily = ['people', 'artists'].includes(ex.plural);
  const [g, fam] = await Promise.all([getGraph(ex.plural, ex.slug, depth, types), withFamily ? getGraph(ex.plural, ex.slug, 4, familyTypes).catch(() => null) : null]);
  const rootId = g.root;
  const name = nameOf([...g.nodes, ...(fam?.nodes ?? [])]);
  const stages: Stage[] = [];

  // 1. what the API sent
  const known = new Set(g.nodes.map((n) => n.id));
  const sent = g.edges.filter((e) => known.has(e.source) && known.has(e.target));
  const byCat = new Map<string, number>();
  sent.forEach((e) => byCat.set(e.category, (byCat.get(e.category) ?? 0) + 1));
  const derived = sent.filter((e) => e.derived).length;
  stages.push({ key: 'api', title: 'Rohdaten aus der API', fn: `GET /v1/graph/${ex.plural}/${ex.slug}?depth=${depth}`, nodes: g.nodes, edges: sent.length, e: sent,
    text: `Die API geht von «${name(rootId)}» ${depth === 1 ? 'einen Schritt' : `${depth} Schritte`} weit durch die Tabelle <code>graph_links</code>, die jede Verbindung schon fertig enthält: gespeicherte Beziehungen und abgeleitete (aus der Provenienz, aus den Urheber:innen der Werke). Kategorien nach den Voreinstellungen der Netzwerkansicht${cats.includes('provenance') ? ', mit Provenienz' : ', ohne Provenienz'}.${g.truncated ? ' Die Antwort ist bei 500 Einträgen abgeschnitten.' : ''}`,
    examples: [...[...byCat].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, n]) => `${plural(n, 'Verbindung', 'Verbindungen')} der Kategorie ${c}`),
      `davon ${plural(derived, 'abgeleitete', 'abgeleitete')}`] });

  // 2. provenance pruned: a holder passes the walk on through provenance only at the centre
  const walked = pruneProvenance(rootId, g.nodes, sent, depth);
  const kept = new Set(walked.nodes.map((n) => n.id));
  const dropped = g.nodes.filter((n) => !kept.has(n.id));
  stages.push({ key: 'prune', title: 'Provenienz kürzen', fn: 'pruneProvenance() in src/graph-group.ts', nodes: [...walked.nodes], edges: walked.edges.length, e: [...walked.edges],
    text: 'Ein:e Besitzer:in, ein Handel oder ein Museum führt den Weg über die Provenienz nur weiter, wenn es das Zentrum ist. Sonst würde das Netz eines Werks den ganzen übrigen Bestand jedes früheren Besitzes zeigen. Die Abstände werden neu gezählt.',
    examples: dropped.length ? [`${plural(dropped.length, 'Eintrag', 'Einträge')} fallen weg, etwa ${dropped.slice(0, 4).map((n) => `«${escape(n.name)}»`).join(', ')}`]
      : [!cats.includes('provenance') ? 'Hier fällt nichts weg: Um Künstler:innen ist die Provenienz voreingestellt aus — sie würde alles andere überdecken.'
        : depth === 1 ? 'Hier fällt nichts weg: Ein Schritt um eine Sammlung reicht ohnehin nicht weiter.' : 'Hier fällt nichts weg.'] });

  // 3. the family, four steps out (people and artists)
  if (fam) {
    const have = new Set(walked.nodes.map((n) => n.id));
    const added = fam.nodes.filter((n) => !have.has(n.id));
    walked.nodes.push(...added);
    added.forEach((n) => have.add(n.id));
    const key = (e: GraphEdge) => `${e.source}\t${e.type}\t${e.target}`;
    const seen = new Set(walked.edges.map(key));
    const more = fam.edges.filter((e) => have.has(e.source) && have.has(e.target) && !seen.has(key(e)));
    walked.edges.push(...more);
    stages.push({ key: 'family', title: 'Familie dazu', fn: `GET /v1/graph/${ex.plural}/${ex.slug}?depth=4&types=child_of,…`, nodes: [...walked.nodes], edges: walked.edges.length, e: [...walked.edges],
      text: 'Um Personen und Künstler:innen holt die Ansicht die Familie zusätzlich vier Schritte weit, unabhängig von der gewählten Tiefe — ein Stammbaum ist immer lesbar.',
      examples: added.length ? [`${plural(added.length, 'Verwandte:r', 'Verwandte')} dazu, etwa ${added.slice(0, 4).map((n) => `«${escape(n.name)}»`).join(', ')}`] : ['Keine weiteren Verwandten: Die erfassten sind schon im Netz.'] });
  }

  // 4. provenance as chains; sibling lines a shared parent already shows
  const raw = walked.edges;
  const holderRoot = ['person', 'institution'].includes(g.nodes.find((n) => n.id === rootId)?.type ?? '');
  const shown = sharedParentSiblings(raw);
  const chained = provenanceChains(walked.nodes, raw, { chains: !holderRoot }).filter((e) => !shown(e));
  const passed = raw.filter((e) => e.type === 'transferred_to').length - chained.filter((e) => e.type === 'transferred_to').length;
  const ownedGone = raw.filter((e) => e.type === 'owned_by').length - chained.filter((e) => e.type === 'owned_by').length;
  const beside = chained.filter((e) => e.beside).length;
  stages.push({ key: 'chains', title: 'Provenienz als Kette', fn: 'provenanceChains() und sharedParentSiblings() in src/graph-group.ts', nodes: [...walked.nodes], edges: chained.length, e: chained,
    text: holderRoot
      ? 'Um eine Sammlung bleiben die Linien vom Werk zum Besitz (die Werke werden später gebündelt). Ein «passed to» zwischen zwei Besitzenden bleibt nur, wenn sein Werk im Netz ist und mit beiden verbunden.'
      : 'Die Besitzenden eines Werks werden zur Kette: Das Werk zeigt nur auf den ersten Besitz (oder den ersten nach einer Lücke), jeder weitere hängt am «passed to» davor. Verwahrende stehen ohne Pfeil daneben. Geschwisterlinien, die ein gemeinsamer Elternteil schon zeigt, fallen weg.',
    examples: !raw.some((e) => e.category === 'provenance') ? ['Keine Provenienz in diesem Netz: Hier ändert sich nichts.']
      : [`${plural(passed, '«passed to» eines anderen Werks', '«passed to» anderer Werke')} weggelassen`,
        ...(holderRoot ? [] : [`${plural(ownedGone, 'Linie Werk → Besitz', 'Linien Werk → Besitz')} durch die Kette ersetzt`, `${plural(beside, 'Verwahrung', 'Verwahrungen')} daneben`])] });

  // 5. one line per pair
  const merged = mergeEdges(chained);
  const most = [...merged].sort((a, b) => b.rels.length - a.rels.length)[0];
  stages.push({ key: 'merge', title: 'Eine Linie pro Paar', fn: 'mergeEdges() in src/graph-group.ts', nodes: [...walked.nodes], edges: merged.length, lines: true, e: merged,
    text: 'Zwei Einträge verbindet am Ende eine Linie, mit allen ihren Beziehungen zusammen. Ihre Farbe ist die der wichtigsten Beziehung; eine Familienbeziehung geht allem vor, eine gespeicherte der Provenienz. Ein Pfeil nur, wenn alle in dieselbe Richtung zeigen.',
    examples: most && most.rels.length > 1 ? [`die dichteste: «${escape(name(most.source))}» – «${escape(name(most.target))}» mit ${num(most.rels.length)} Beziehungen (${[...new Set(most.rels.map((r) => r.label))].slice(0, 4).map(escape).join(', ')})`] : ['Hier hat kein Paar mehr als eine Beziehung.'] });

  // 6. bundles — each work's artist: from the network's own creator links, else from the works' previews
  const creators = new Map<string, { id: string; name: string }>();
  if (holderRoot) {
    const works = walked.nodes.filter((n) => n.type === 'artwork').map((n) => n.id);
    for (let i = 0; i < works.length; i += 100) {
      const hints = await getPreviews(works.slice(i, i + 100)).catch(() => ({} as Record<string, { subtitle: string | null }>));
      for (const [ref, h] of Object.entries(hints)) {
        const who = (h.subtitle ?? '').split(',')[0].split(' · ')[0].trim();
        if (who && !/^(c\.|ca\.|um |before|after|\d)/i.test(who)) creators.set(ref, { id: `name:${who}`, name: who });
      }
    }
  }
  const grouped = bundle(rootId, walked.nodes, merged, { creators });
  const groups = [...grouped.bundles.values()].sort((a, b) => b.members.length - a.members.length);
  stages.push({ key: 'bundle', title: 'Bündel', fn: 'bundle() und bundleName() in src/graph-group.ts', nodes: grouped.nodes, edges: grouped.edges.length, lines: true, e: grouped.edges,
    text: 'Werke anderer Künstler:innen, die nur über diese erreicht werden, werden ein Knoten («13 works by …»); um eine Sammlung ihre Werke nach Künstler:in. Einträge eines Typs mit genau denselben 1–4 Nachbarn werden ebenfalls einer. Ein Klick auf ein Bündel öffnet es in der Ansicht.',
    examples: groups.length ? groups.slice(0, 5).map((b) => `«${escape(bundleName(b))}»`).concat(groups.length > 5 ? [`und ${num(groups.length - 5)} weitere Bündel`] : []) : ['Nichts zu bündeln.'] });

  // 7. drawn
  const deg = new Map<string, number>();
  grouped.edges.forEach((e) => { deg.set(e.source, (deg.get(e.source) ?? 0) + 1); deg.set(e.target, (deg.get(e.target) ?? 0) + 1); });
  const labelled = grouped.nodes.filter((n) => grouped.nodes.length <= 40 || n.depth <= 1 || !!(n as GNode).bundle || (deg.get(n.id) ?? 0) >= 4).length;
  stages.push({ key: 'draw', title: 'Zeichnung', fn: 'views/graph.ts mit d3-force (und views/graph-layouts.ts für die anderen Ansichten)', nodes: grouped.nodes, edges: grouped.edges.length, lines: true, e: grouped.edges,
    text: `Erst jetzt wird gezeichnet: Kräfte ziehen verbundene Einträge zusammen und stossen alle anderen ab. Namen stehen nur bei Haupteinträgen — dem Zentrum und seinen Nachbarn, Bündeln und gut verbundenen Einträgen; bei höchstens 40 Einträgen bei allen.`,
    examples: [`${plural(labelled, 'Name', 'Namen')} von ${num(grouped.nodes.length)} Einträgen beschriftet`, `<a href="/graph/${PLURAL[g.nodes.find((n) => n.id === rootId)!.type]}/${encodeURIComponent(ex.slug)}">Das echte Netzwerk öffnen →</a>`] });
  return stages;
}

/** rings by distance from the centre, entries of one type side by side; lines as they stand at this stage */
function drawing(stage: Stage, rootId: string, edges: { source: string; target: string }[]) {
  const W = 360, R = [0, 70, 125, 165, 172];
  const rings = new Map<number, (GraphNode | GNode)[]>();
  for (const n of stage.nodes) { const d = n.id === rootId ? 0 : Math.min(Math.max(n.depth, 1), 4); (rings.get(d) ?? rings.set(d, []).get(d)!).push(n); }
  const pos = new Map<string, [number, number]>();
  for (const [d, ns] of rings) {
    ns.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
    ns.forEach((n, i) => {
      const a = (i / ns.length) * 2 * Math.PI - Math.PI / 2 + d * 0.3;
      pos.set(n.id, d === 0 ? [W / 2, W / 2] : [W / 2 + R[d] * Math.cos(a), W / 2 + R[d] * Math.sin(a)]);
    });
  }
  const many = stage.nodes.length > 150;
  const lines = edges.map((e) => { const a = pos.get(e.source), b = pos.get(e.target); return a && b ? `M${a[0].toFixed(1)},${a[1].toFixed(1)}L${b[0].toFixed(1)},${b[1].toFixed(1)}` : ''; }).join('');
  const dots = stage.nodes.map((n) => {
    const [x, y] = pos.get(n.id)!;
    const b = (n as GNode).bundle;
    const r = n.id === rootId ? 7 : b ? Math.min(3 + Math.sqrt(b.members.length) * 1.3, 11) : many ? 1.8 : 3;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" style="fill:var(--n-${n.type},var(--muted))"${b ? ' class="xnw-bundle"' : ''}><title>${escape(n.name)}</title></circle>`;
  }).join('');
  return `<svg class="xnw-svg" viewBox="0 0 ${W} ${W}" role="img" aria-label="${escape(`${stage.title}: ${num(stage.nodes.length)} Einträge, ${num(stage.edges)} Linien`)}"><path class="xnw-lines" d="${lines}"/>${dots}</svg>`;
}

export function mount(el: HTMLElement) {
  el.innerHTML = `<h4>Wie das Netzwerk entsteht</h4>
  <p>Die Netzwerkansicht zeichnet nicht einfach, was die Datenbank liefert: Zwischen der Antwort der API und der Zeichnung liegen mehrere Schritte, die ein grosses Netz lesbar machen. Hier laufen genau diese Funktionen der Website, auf den aktuellen Daten eines Beispiels.</p>
  <div class="xnw-ex" role="group" aria-label="Beispiel">${EXAMPLES.map((e, i) => `<button type="button" data-ex="${i}" aria-pressed="${i === 0}">${escape(e.label)}</button>`).join('')}</div>
  <div class="xnw-steps" role="tablist" aria-label="Schritte"></div>
  <div class="xnw-stage" aria-live="polite"><p class="muted small">Daten werden geladen…</p></div>`;
  const steps = el.querySelector<HTMLElement>('.xnw-steps')!;
  const out = el.querySelector<HTMLElement>('.xnw-stage')!;
  let stages: Stage[] = [];
  let at = 0;
  let rootId = '';
  let edgeSets: { source: string; target: string }[][] = [];
  let run = 0;

  const show = (i: number, focus = false) => {
    at = Math.max(0, Math.min(stages.length - 1, i));
    steps.querySelectorAll<HTMLButtonElement>('button').forEach((b, k) => { b.setAttribute('aria-selected', String(k === at)); b.tabIndex = k === at ? 0 : -1; });
    if (focus) steps.querySelectorAll<HTMLButtonElement>('button')[at]?.focus();
    const s = stages[at];
    const prev = stages[at - 1];
    const change = (a: number, b: number) => (prev ? `${num(a)} → <b>${num(b)}</b>` : `<b>${num(b)}</b>`);
    out.innerHTML = `<div class="xnw-body"><div>
      <h5 class="xnw-title">Schritt ${at + 1}: ${escape(s.title)}</h5>
      <p class="xnw-fn"><code>${escape(s.fn)}</code></p>
      <p class="xnw-counts"><span>Einträge ${change(prev?.nodes.length ?? 0, s.nodes.length)}</span><span>${s.lines ? 'Linien' : 'Verbindungen'} ${change(prev?.edges ?? 0, s.edges)}</span></p>
      <p>${s.text}</p>
      <ul class="xnw-list">${s.examples.map((x) => `<li>${x}</li>`).join('')}</ul>
      <div class="xnw-nav"><button type="button" data-go="-1"${at === 0 ? ' disabled' : ''}>← Zurück</button><button type="button" data-go="1"${at === stages.length - 1 ? ' disabled' : ''}>Weiter →</button></div>
    </div>${drawing(s, rootId, edgeSets[at])}</div>`;
  };

  const load = async (i: number) => {
    const mine = ++run;
    el.querySelectorAll<HTMLButtonElement>('[data-ex]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.ex) === i)));
    out.innerHTML = '<p class="muted small">Daten werden geladen…</p>';
    steps.innerHTML = '';
    try {
      const built = await buildWithEdges(EXAMPLES[i]);
      if (mine !== run) return;
      ({ stages, rootId, edgeSets } = built);
      steps.innerHTML = stages.map((s, k) => `<button type="button" role="tab" data-step="${k}" title="${escape(s.title)}">${k + 1}<span> ${escape(s.title)}</span></button>`).join('');
      show(0);
    } catch {
      if (mine === run) out.innerHTML = '<p class="muted small">Die Daten konnten nicht geladen werden.</p>';
    }
  };

  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b) return;
    if (b.dataset.ex) load(Number(b.dataset.ex));
    else if (b.dataset.step) show(Number(b.dataset.step));
    else if (b.dataset.go) show(at + Number(b.dataset.go));
  });
  steps.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); show(at + 1, true); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); show(at - 1, true); }
    else if (e.key === 'Home') { e.preventDefault(); show(0, true); }
    else if (e.key === 'End') { e.preventDefault(); show(stages.length - 1, true); }
  });
  load(0);
}

/** the stages and the centre's id */
async function buildWithEdges(ex: (typeof EXAMPLES)[number]) {
  const stages = await build(ex);
  return { stages, rootId: stages[0].nodes.find((n) => n.depth === 0)?.id ?? '', edgeSets: stages.map((s) => s.e) };
}
