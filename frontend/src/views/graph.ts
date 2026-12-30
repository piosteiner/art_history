// The network around one entry (/v1/graph/<type>/<slug>): who influenced whom, studied where, belonged to which
// movement, was supported by which patron, made which work, owned it after whom (provenance) … laid out with d3-force.
// /graph/artists/vincent-van-gogh (?depth=1–4, ?categories=…, ?view=…, &open=<type/slug,…> steps opened by clicks,
// &arr=<code> a shared Arrange layout)
//   click a node: details and its links in the side panel, and its own next step opened (owner 2026-12-15: "start with
//   1 step and then expand following one branch") · click a line: what connects the two · double-click: center on it
//   Ctrl/Cmd/middle click: open its page in a new tab · drag nodes · wheel/pinch zooms, drag the background pans
import { drag } from 'd3-drag';
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force';
import { select } from 'd3-selection';
import { reducedMotion } from '../theme';
import { zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
import { getArrangement, getGraph, getRows, getVocabulary, PLURAL, saveArrangement, type ArrangementState } from '../api';
import { escape, href, html, impliedEnd, link, previewImg, render, TYPE_LABEL } from '../html';
import type { Category, GraphEdge, GraphNode, Plural } from '../types';
import { bundle, familyKind, mergeEdges, provenanceChains, pruneProvenance, sharedParentSiblings } from '../graph-group';
import { findAll } from '../search';
import { guard, loading, showError } from './common';
import { navigate } from '../router';

// place links are map material (presence/association), the API leaves them out of graphs by default
const GRAPH_CATEGORIES: Category[] = ['family', 'influence', 'education', 'collaboration', 'membership', 'patronage', 'publication', 'depiction', 'provenance', 'architecture', 'polity', 'event', 'literature'];
const CATEGORY_LABEL: Record<string, string> = {
  family: 'Family', influence: 'Influence', education: 'Education', collaboration: 'Collaboration', membership: 'Movements & groups',
  patronage: 'Patronage', depiction: 'Depictions', provenance: 'Collections', architecture: 'Buildings', publication: 'Publishers', polity: 'States & nationality', event: 'Events', literature: 'Literature',
};

import { LAYOUTS, radius, VIEW_HELP, VIEW_LABEL, VIEWS, type Drawn, type Edge, type Node, type View } from './graph-layouts';
import { arrange, type ArrangeApi } from './graph-arrange';
// Readable networks (2026-11-23, tried on screenshots of van Gogh, Japonisme, Hokusai, Bührle, the Kunsthaus and
// The Starry Night): owners pass on no provenance, one line per pair, bundles, names only for the main entries (the
// rest on hover or around the selected one), a free layout — rings by distance crowded everything into one corner.

export function graph(main: HTMLElement, plural: Plural | undefined, slug: string | undefined, params: URLSearchParams) {
  if (!plural || !slug) {
    render(main, html`<section class="page graph-start"><h1>Network</h1>
      <p>The network shows who influenced whom, who studied where, belonged to which movement, was supported by which patron, made or appears in which work,
      and which collectors, dealers and museums owned a work one after another. Every entry has one: search for where to start.</p>
      <form class="graph-search" role="search"><input type="search" placeholder="Start from an artist, a work, a movement, a collector…" aria-label="Start the network from"
        autocomplete="off"><ul class="plain-list graph-search-results"></ul></form>
      <h2>For example</h2>
      <ul class="plain-list graph-examples">
        <li><a href="/graph/artists/vincent-van-gogh">Vincent van Gogh</a> <span class="muted">— his teachers, friends, works and who owned them</span></li>
        <li><a href="/graph/movements/japonisme">Japonisme</a> <span class="muted">— Japanese prints and the painters in Europe who took them up</span></li>
        <li><a href="/graph/people/emil-georg-buhrle">Emil Bührle</a> <span class="muted">— a collection and where its works came from</span></li>
        <li><a href="/graph/artists/katsushika-hokusai">Katsushika Hokusai</a> <span class="muted">— pupils, series and the painters he influenced</span></li>
        <li><a href="/graph/people/ferdinando-ii-de-medici">Ferdinando II de' Medici</a> <span class="muted">— a family tree: his father, brothers, wife and son, and what they collected</span></li>
        <li><a href="/graph/artists/unkei">Unkei</a> <span class="muted">— a sculptors' family: his father and teacher Kōkei, his sons, the Kei school</span></li>
        <li><a href="/graph/events/tani-buncho-manpachiro-gathering-1792">Tani Bunchō's gathering, 1792</a> <span class="muted">— a painting-and-calligraphy party and its people</span></li>
      </ul></section>`);
    const input = main.querySelector<HTMLInputElement>('.graph-search input')!;
    const list = main.querySelector<HTMLElement>('.graph-search-results')!;
    const NO_GRAPH = new Set(['place', 'term', 'source']);
    let asked = 0;
    let timer: number | undefined;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = window.setTimeout(async () => {
        const q = input.value.trim();
        const mine = ++asked;
        if (q.length < 2) return render(list, html``);
        const { local, similar } = await findAll(q);
        if (mine !== asked) return;
        // as in the header: what each hit is ("Impression 1 in … · Museum of Fine Arts Boston · Onchi Kōshirō, 1943"),
        // a small picture, and the entry's preview on hover (owner 2026-11-26: alike titles were indistinguishable)
        const image = (item: unknown) => ((item ?? {}) as { image_url?: string | null }).image_url ?? null;
        const hits = [...local.map(({ e }) => ({ type: e.type, slug: e.slug, name: e.name, meta: e.meta, image: image(e.item) })),
          ...similar.map((h) => ({ type: h.type, slug: h.slug, name: h.name, meta: h.subtitle || [h.kind, h.period?.label].filter(Boolean).join(' · '), image: h.image_url ?? null }))]
          .filter((h) => !NO_GRAPH.has(h.type)).slice(0, 12);
        render(list, hits.length ? html`${hits.map((h) => html`<li class="graph-hit">${previewImg(h.image, h.type === 'artwork' ? h.slug : null, 48, 'graph-hit-img')}
          <span class="graph-hit-text"><a href="/graph/${PLURAL[h.type]}/${encodeURIComponent(h.slug)}" data-preview="${h.type}/${h.slug}">${h.name}</a>
          <span class="muted small">${TYPE_LABEL[h.type]}${h.meta ? ` · ${h.meta}` : ''}</span></span></li>`)}` : html`<li class="muted">Nothing found.</li>`);
      }, 200);
    });
    main.querySelector('form')!.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const a = list.querySelector<HTMLAnchorElement>('a');
      if (a) navigate(a.getAttribute('href')!);
    });
    input.focus();
    return;
  }
  loading(main);
  const current = guard();
  // one step to begin with (owner 2026-12-15) — a click on an entry opens its next step, branch by branch; Steps 2–4 show
  // everything that far at once
  const depth = Math.min(Math.max(Number(params.get('depth')) || 1, 1), 4);
  // the entries whose next step was opened by a click, in the order opened (kept in the address: shareable, reloadable)
  const expanded: string[] = (params.get('open') ?? '').split(',').filter((x) => /^[a-z]+\/./.test(x));
  const steps = new Map<string, { nodes: GraphNode[]; edges: GraphEdge[]; truncated: boolean }>();
  const pending = new Set<string>();
  let spawnFrom: string | null = null;   // the entry clicked last: what it brings in starts beside it
  let lastPos = new Map<string, { x: number; y: number }>();   // where the entries stood: a step added moves nothing else
  // provenance is the story of a work, a collector or a museum; around an artist or a movement it drowns the rest
  // (van Gogh: 1,428 of 1,794 links), so there it is off until ticked
  // (van Gogh: 1,428 of 1,794 links), so there it is off until ticked; states (nationality) only around a state —
  // elsewhere France links every French artist two steps away
  const defaultCats = GRAPH_CATEGORIES.filter((c) => (c !== 'provenance' || ['artworks', 'people', 'institutions'].includes(plural)) && (c !== 'polity' || plural === 'polities'));
  const chosenCats = params.get('categories')?.split(',').filter((c): c is Category => (GRAPH_CATEGORIES as string[]).includes(c)) ?? null;
  const view: View = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? params.get('view') as View : 'free';
  const open = new Set<string>();   // bundles opened by a click
  let reselect: string | null = null;   // the entry selected again after a redraw (the one whose step was opened)
  // a shared arrangement (?arr=): used until the visitor changes it, then theirs is kept in the browser as usual
  const arrCode = view === 'arrange' ? params.get('arr') : null;
  let shared: ArrangementState | null = null;
  let sharedMissing = false;
  const creators = new Map<string, { id: string; name: string }>();
  let stop: (() => void) | undefined;

  getVocabulary()
    .then(async (vocab) => {
      const cats = chosenCats ?? defaultCats;
      const types = cats.length !== GRAPH_CATEGORIES.length ? vocab.filter((v) => cats.includes(v.category)).map((v) => v.code) : undefined;
      // each work's artist, for bundling works whose artist the network doesn't reach — asked for the works in the
      // network only (2026-12-30: it was every artwork's list row on each network page)
      // the whole family tree, whatever the steps (owner 2026-11-23: "the family tree is always good to show") — the
      // family links alone, four generations out, around a person or an artist
      const familyTypes = vocab.filter((v) => v.category === 'family').map((v) => v.code);
      const withFamily = cats.includes('family') && ['people', 'artists'].includes(plural) && familyTypes.length > 0;
      const [g, fam, arrangement] = await Promise.all([getGraph(plural, slug, depth, types),
        withFamily ? getGraph(plural, slug, 4, familyTypes).catch(() => null) : null,
        arrCode ? getArrangement(arrCode).catch(() => null) : null,
        ...expanded.map((id) => stepOf(id, types).catch(() => null))]);
      if (!current()) return;
      // a code for another centre (the entry renamed, a link edited by hand) or gone: the view as usual, with a note
      if (arrangement && arrangement.root === g.root) shared = arrangement.state;
      else sharedMissing = !!arrCode;
      creators.clear();
      await addCreators([...g.nodes, ...(fam?.nodes ?? []), ...[...steps.values()].flatMap((st) => st.nodes)]);
      if (!current()) return;
      const redraw = () => {
        stop?.();
        stop = draw(g.root, g.nodes, g.edges, g.truncated, depth, cats, redraw, fam, types);
      };
      redraw();
    })
    .catch((err) => current() && showError(main, err));

  /** one entry's own next step: its links one step out (as if it were the centre — a collector's works too) */
  /** The main creators of the network's works not known yet (list rows of those works only, ≤ 300 a request). */
  async function addCreators(nodes: { id: string }[]) {
    const refs = [...new Set(nodes.map((n) => n.id))].filter((id) => id.startsWith('artwork/') && !creators.has(id));
    for (let k = 0; k < refs.length; k += 300) {
      const r = await getRows(refs.slice(k, k + 300)).catch(() => null);
      for (const w of r?.data.artworks ?? []) if (w.creator) creators.set(`artwork/${w.slug}`, { id: `artist/${w.creator.slug}`, name: w.creator.name });
    }
  }
  async function stepOf(id: string, types: string[] | undefined) {
    const i = id.indexOf('/');
    const type = id.slice(0, i) as keyof typeof PLURAL;
    if (!PLURAL[type]) return;
    const s = await getGraph(PLURAL[type], id.slice(i + 1), 1, types);
    await addCreators(s.nodes);
    const w = pruneProvenance(s.root, s.nodes, s.edges.filter((e) => s.nodes.some((n) => n.id === e.source) && s.nodes.some((n) => n.id === e.target)), 1);
    steps.set(id, { ...w, truncated: s.truncated });
  }
  const address = (next: { depth?: number; categories?: Category[]; view?: View; open?: string[] } = {}) => {
    const p = new URLSearchParams();
    p.set('depth', String(next.depth ?? depth));
    const v = next.view ?? view;
    if (v !== 'free') p.set('view', v);
    const c = next.categories ?? chosenCats;
    if (c && (c.length !== defaultCats.length || c.some((x) => !defaultCats.includes(x)))) p.set('categories', c.join(','));
    const o = next.open ?? expanded;
    if (o.length) p.set('open', o.join(','));
    if (arrCode && !next.view) p.set('arr', arrCode);
    return `/graph/${plural}/${encodeURIComponent(slug!)}?${p.toString().replace(/%2C/g, ',').replace(/%2F/g, '/')}`;
  };
  function setParams(next: { depth?: number; categories?: Category[]; view?: View }) {
    navigate(address(next));
  }

  function draw(rootId: string, nodesIn: GraphNode[], edgesIn: GraphEdge[], truncated: boolean, depthNow: number, cats: Category[], redraw: () => void,
    family: { nodes: GraphNode[]; edges: GraphEdge[] } | null = null, types?: string[]) {
    const known = new Set(nodesIn.map((n) => n.id));
    const sent = edgesIn.filter((e) => known.has(e.source) && known.has(e.target));
    const walked = pruneProvenance(rootId, nodesIn, sent, depthNow);
    // the steps opened by clicks, in order: each entry's own links one step further out from it — an opened entry no
    // longer in the network (its step closed further in) brings nothing
    {
      const depthOf = new Map(walked.nodes.map((n) => [n.id, n.depth]));
      const key = (e: GraphEdge) => `${e.source}\t${e.type}\t${e.target}`;
      const seen = new Set(walked.edges.map(key));
      // the family tree's relatives are in the network too: their steps open from them
      const famDepth = new Map((family?.nodes ?? []).map((n) => [n.id, n.depth]));
      const gone: string[] = [];
      for (const id of expanded) {
        const st = steps.get(id); const d = depthOf.get(id) ?? famDepth.get(id);
        if (d === undefined && st) gone.push(id);   // its step was closed further in: it closes with it
        if (!st || d === undefined) continue;
        for (const n of st.nodes) if (!depthOf.has(n.id)) { depthOf.set(n.id, d + 1); walked.nodes.push({ ...n, depth: d + 1 }); }
        for (const e of st.edges) if (!seen.has(key(e))) { seen.add(key(e)); walked.edges.push(e); }
        if (st.truncated) truncated = true;
        nodesIn = [...nodesIn, ...st.nodes.filter((n) => !known.has(n.id))];
        st.nodes.forEach((n) => known.add(n.id));
      }
      if (gone.length) {
        for (const id of gone) expanded.splice(expanded.indexOf(id), 1);
        history.replaceState(history.state, '', address());
      }
    }
    if (family) {   // relatives beyond the steps join with their family links
      const have = new Set(walked.nodes.map((n) => n.id));
      walked.nodes.push(...family.nodes.filter((n) => !have.has(n.id)));
      family.nodes.forEach((n) => have.add(n.id));
      const key = (e: GraphEdge) => `${e.source}\t${e.type}\t${e.target}`;
      const seen = new Set(walked.edges.map(key));
      walked.edges.push(...family.edges.filter((e) => have.has(e.source) && have.has(e.target) && !seen.has(key(e))));
      nodesIn = [...nodesIn, ...family.nodes.filter((n) => !known.has(n.id))];
    }
    const raw = walked.edges;
    const holderRoot = ['person', 'institution'].includes(nodesIn.find((n) => n.id === rootId)?.type ?? '');
    const shown = sharedParentSiblings(raw);
    const grouped = bundle(rootId, walked.nodes, mergeEdges(provenanceChains(walked.nodes, raw, { chains: !holderRoot }).filter((e) => !shown(e))), { open, creators });
    const nodes: Node[] = grouped.nodes.map((n) => ({ ...n, degree: 0 }));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const edges: Edge[] = grouped.edges.map((e) => ({ ...e }));
    for (const e of edges) {
      byId.get(e.source as string)!.degree++;
      byId.get(e.target as string)!.degree++;
    }
    // another centre keeps a depth the visitor chose; otherwise it opens with its own defaults (a collector: one step)
    const recenter = (n: Node) => `/graph/${PLURAL[n.type]}/${encodeURIComponent(n.slug)}${params.has('depth') ? `?depth=${depthNow}` : ''}`;
    // every name in a small network (a gathering's guests were nameless dots); in a big one the main entries
    const labelled = (n: Node) => nodes.length <= 40 || n.depth <= 1 || !!n.bundle || n.degree >= 4;
    const root = byId.get(rootId)!;
    const usedTypes = [...new Set(nodes.map((n) => n.type))];
    const usedCats = [...new Set(edges.map((e) => e.category))];

    render(main, html`<section class="page graph-page">
      <p class="crumbs"><a href="/graph">Network</a> / ${TYPE_LABEL[root.type]}</p>
      <h1>Network around ${link(root.type, root.slug, root.name)}</h1>
      <div class="graph-stage">
      <div class="graph-controls">
        <div class="seg graph-views" role="group" aria-label="View">
          <span class="muted">View</span>
          ${VIEWS.map((v) => html`<button type="button" data-view="${v}" class="${v === view ? 'on' : ''}" aria-pressed="${String(v === view)}" title="${VIEW_HELP[v]}">${VIEW_LABEL[v]}</button>`)}
        </div>
        <div class="seg" role="group" aria-label="Depth">
          <span class="muted">Steps</span>
          ${[1, 2, 3, 4].map((d) => html`<button type="button" data-depth="${d}" class="${d === depthNow ? 'on' : ''}" aria-pressed="${String(d === depthNow)}">${d}</button>`)}
        </div>
        <div class="graph-cats" role="group" aria-label="Kinds of links">
          ${GRAPH_CATEGORIES.map((c) => html`<label class="cat cat-${c}"><input type="checkbox" value="${c}" ${cats.includes(c) ? html`checked` : ''}>
            <i class="swatch"></i>${CATEGORY_LABEL[c]}</label>`)}
        </div>
        <div class="seg" role="group" aria-label="Zoom">
          <button type="button" data-zoom="out" aria-label="Zoom out">−</button>
          <button type="button" data-zoom="in" aria-label="Zoom in">+</button>
          <button type="button" data-zoom="fit">Fit</button>
          <button type="button" data-zoom="full" aria-pressed="false" title="Full screen (Esc to leave)">⛶ Full screen</button>
        </div>
      </div>
      <p class="muted small">${walked.nodes.length} entries, ${raw.length} links${truncated ? ' (cut off at 500 entries: choose fewer steps or kinds of links)' : ''}${nodes.some((n) => n.bundle) ? '; entries of one kind with the same links are bundled — click a bundle to list or open it' : ''}.
        <strong>${VIEW_LABEL[view]}:</strong> ${VIEW_HELP[view]}.
        Click an entry for its details and to open its next step, click it again to fold that step back, click a line for what connects the two, double-click an entry to center the network on it; dashed = not certain, faded and dashed = end of the period only implied; arrows show what passes on (teacher → student, Hokusai → Van Gogh for an influence, artist → work); a work's owners follow one another — work → first owner → the next …, a dotted line to whoever held it for them; families (teal) as a family tree: parents above their children, a double line between spouses, dash-dotted to other relatives.</p>
      <div class="graph-wrap">
        <svg class="graph view-${view}" role="img" aria-label="Network graph"></svg>
        <aside class="graph-info" aria-live="polite"></aside>
      </div>
      <div class="legend">${usedTypes.map((t) => html`<span><i class="dot node-${t}"></i>${TYPE_LABEL[t]}</span>`)}
        ${usedCats.map((c) => html`<span class="cat-${c}"><i class="line swatch"></i>${CATEGORY_LABEL[c] ?? c}</span>`)}</div>
      </div>
    </section>`);

    const svgEl = main.querySelector<SVGSVGElement>('svg.graph')!;
    const info = main.querySelector<HTMLElement>('.graph-info')!;
    let width = svgEl.clientWidth || 900;
    let height = svgEl.clientHeight || 600;
    const svg = select(svgEl).attr('viewBox', `0 0 ${width} ${height}`);

    // one arrowhead per category, coloured through CSS
    svg.append('defs').html(usedCats.map((c) => `<marker id="arrow-${escape(c)}" class="cat-${escape(c)}" viewBox="0 -4 8 8" refX="8" refY="0"
      markerWidth="7" markerHeight="7" orient="auto"><path d="M0,-4L8,0L0,4" class="arrowhead"/></marker>`).join(''));
    const viewport = svg.append('g');
    let nodeSel: Drawn['nodeSel'];
    let linkSel: Drawn['linkSel'];
    let sim: ReturnType<typeof forceSimulation<Node>> | null = null;
    let fitHow: Drawn['fit'] = { anchor: 'centre', min: 0 };
    let arr: ArrangeApi | null = null;
    if (view === 'free') {
      // family as a family tree: no arrows — parents above their children on an elbow line, spouses side by side on a
      // double line, siblings on one row (2026-11-23, owner: "family relationships should be portrayed in a family style")
      const kindOf = new Map(edges.map((e) => [e, familyKind(e.rels)]));
      const familyNodes = [...new Set(edges.filter((e) => kindOf.get(e)).flatMap((e) => [byId.get(e.source as string)!, byId.get(e.target as string)!]))];
      const familySet = new Set(familyNodes);
      const freeLinks = viewport.append('g').attr('class', 'edges').selectAll('path').data(edges).join('path')
        .attr('class', (e) => `edge cat-${e.category}${e.uncertain ? ' uncertain' : ''}${e.implied ? ' implied' : ''}${e.rels.every((r) => r.beside) ? ' beside' : ''}${kindOf.get(e) ? ` family-${kindOf.get(e)!.kind}` : ''}`)
        .attr('stroke-width', (e) => (kindOf.get(e)?.kind === 'spouse' ? 1.4 : Math.min(1.6 + Math.log2(e.rels.length), 5)))
        .attr('marker-end', (e) => (e.directed && !kindOf.get(e) ? `url(#arrow-${e.category})` : null));
      // a wide, invisible line over each one: thin lines are easy to miss with a click
      const freeHits = viewport.append('g').attr('class', 'edge-hits').selectAll('path').data(edges).join('path').attr('class', 'edge-hit');
      const freeNodes = viewport.append('g').attr('class', 'nodes').selectAll<SVGAElement, Node>('a').data(nodes).join((enter) => enter.append<SVGAElement>('a'))
        .attr('href', (n) => (n.bundle ? '#' : href(n.type, n.slug)))
        .attr('class', (n) => `node node-${n.type}${n.depth === 0 ? ' root' : ''}${n.bundle ? ' bundle' : ''}${expanded.includes(n.id) ? ' expanded' : ''}${labelled(n) ? '' : ' quiet'}`);
      freeNodes.append('circle').attr('r', radius);
      freeNodes.filter((n) => !!n.bundle).append('text').attr('class', 'count').attr('text-anchor', 'middle').attr('dy', '0.35em').text((n) => String(n.bundle!.members.length));
      freeNodes.append('text').attr('class', 'name').attr('dx', (n) => radius(n) + 4).attr('dy', '0.35em')
        .text((n) => (n.bundle ? n.name.replace(/^\d+ /, '') : n.name));
      freeNodes.append('title').text((n) => (n.bundle ? `${n.name} (click to list them)` : `${n.name} (${TYPE_LABEL[n.type]}${n.period ? `, ${n.period.label}` : ''})`));
      const nameOf = (id: string) => byId.get(id)?.name ?? nodesIn.find((x) => x.id === id)?.name ?? id;
      freeLinks.append('title').text((e) => e.rels.slice(0, 6).map((r) => `${nameOf(r.source)} ${r.label} ${nameOf(r.target)}${r.period ? ` ${r.period.label}` : ''}`).join('\n')
        + (e.rels.length > 6 ? `\n… ${e.rels.length - 6} more` : ''));
      // where the arrow ends (tests read it; the simulation turns source/target into nodes later)
      freeLinks.attr('data-to', (e) => nameOf(typeof e.target === 'string' ? e.target : (e.target as Node).id));

      root.fx = width / 2;
      root.fy = height / 2;
      // a step opened: everything stays where it stood, what it brings starts round the entry clicked
      const again = nodes.some((n) => lastPos.has(n.id) && n !== root);
      const from = (spawnFrom && lastPos.get(spawnFrom)) || null;
      for (const n of nodes) {
        const at = lastPos.get(n.id);
        if (at && n !== root) { n.x = at.x; n.y = at.y; } else if (from && n !== root) {
          const a = Math.random() * Math.PI * 2; n.x = from.x + Math.cos(a) * 60; n.y = from.y + Math.sin(a) * 60;
        }
      }
      lastPos = new Map();
      let ticks = 0;
      sim = forceSimulation(nodes)
        .force('link', forceLink<Node, Edge>(edges).id((n) => n.id).distance((e) => 110 + 30 * Math.min((e.target as Node).depth ?? 1, 3)).strength(0.5))
        .force('charge', forceManyBody().strength(-700))
        // labels sit to the right of the dots: keep neighbours a label's height and some width apart
        .force('collide', forceCollide<Node>().radius((n) => radius(n) + (labelled(n) ? 26 : 10)).strength(0.9))
        .force('x', forceX(width / 2).strength(0.04))
        .force('y', forceY(height / 2).strength(0.06))
        .force('family', familyForce)
        .on('tick', () => {
          drawFree();
          if (++ticks === 60 && !again) fit();   // a first overview while the layout still settles
        })
        .on('end', () => fit());
      if (again) sim.alpha(0.5);
      const p0 = (s: Node, t: Node, parent: string): [Node, Node] => (t.id === parent ? [t, s] : [s, t]);
      function familyForce(alpha: number) {
        for (const [e, fam] of kindOf) {
          if (!fam) continue;
          const kind = fam.kind;
          let s = e.source as Node, t = e.target as Node;
          if (typeof s !== 'object' || typeof t !== 'object') continue;
          if (fam.kind === 'parent') {   // the parent a generation (110 px) above
            if (t.id === fam.parent) [s, t] = [t, s];
            const gap = s.y! + 110 - t.y!;
            if (gap > 0) { t.vy! += gap * alpha * 0.6; s.vy! -= gap * alpha * 0.6; }
          } else if (kind === 'spouse' || kind === 'sibling') {   // one row, a name's width apart
            const dy = (t.y! - s.y!) * alpha * 0.5;
            s.vy! += dy; t.vy! -= dy;
          }
        }
        // everyone on a row of the family tree keeps the left one's name clear (labels sit right of the dots)
        for (let i = 0; i < familyNodes.length; i++) for (let j = i + 1; j < familyNodes.length; j++) {
          const [a, b] = familyNodes[i].x! <= familyNodes[j].x! ? [familyNodes[i], familyNodes[j]] : [familyNodes[j], familyNodes[i]];
          if (Math.abs(a.y! - b.y!) > 30) continue;
          const short = 36 + (a === root ? 8 : 6.5) * a.name.length - (b.x! - a.x!);
          if (short > 0) { const push = Math.min(short, 80) * alpha; b.vx! += push; a.vx! -= push; }
        }
        // names: two labels on one line don't run into each other — the right one moves up or down
        const named = nodes.filter((n) => labelled(n) && !familySet.has(n));
        for (let i = 0; i < named.length; i++) for (let j = i + 1; j < named.length; j++) {
          const [a, b] = named[i].x! <= named[j].x! ? [named[i], named[j]] : [named[j], named[i]];
          const dy = b.y! - a.y!;
          if (Math.abs(dy) >= 15 || b.x! - a.x! > radius(a) + 8 + (a === root ? 7.5 : 6.5) * a.name.length) continue;
          const push = (15 - Math.abs(dy)) * alpha * (dy >= 0 ? 1 : -1);
          if (a.fy == null) { b.vy! += push / 2; a.vy! -= push / 2; } else b.vy! += push;
        }
      }
      function drawFree() {
        freeLinks.attr('d', (e) => {
          const s = e.source as Node, t = e.target as Node;
          const fam = kindOf.get(e);
          const kind = fam?.kind;
          if (fam?.kind === 'parent') {   // down from the parent, across, down to the child
            const [p, c] = p0(s, t, fam.parent);
            const mid = (p.y! + c.y!) / 2;
            return `M${p.x},${p.y}V${mid}H${c.x}V${c.y}`;
          }
          if (kind === 'spouse') {   // a double line
            const dx = t.x! - s.x!, dy = t.y! - s.y!, len = Math.hypot(dx, dy) || 1;
            const ox = (-dy / len) * 2, oy = (dx / len) * 2;
            return `M${s.x! + ox},${s.y! + oy}L${t.x! + ox},${t.y! + oy}M${s.x! - ox},${s.y! - oy}L${t.x! - ox},${t.y! - oy}`;
          }
          return `M${s.x},${s.y}L${endX(e)},${endY(e)}`;
        });
        freeHits.attr('d', (e) => `M${(e.source as Node).x},${(e.source as Node).y}L${(e.target as Node).x},${(e.target as Node).y}`);
        freeNodes.attr('transform', (n) => `translate(${n.x},${n.y})`);
        for (const n of nodes) lastPos.set(n.id, { x: n.x!, y: n.y! });
      }

      // lines stop at the target's edge so the arrowhead stays visible
      const shorten = (e: Edge) => {
        const s = e.source as Node, t = e.target as Node;
        const dx = t.x! - s.x!, dy = t.y! - s.y!;
        const len = Math.hypot(dx, dy) || 1;
        return (len - radius(t) - 2) / len;
      };
      const endX = (e: Edge) => (e.source as Node).x! + ((e.target as Node).x! - (e.source as Node).x!) * shorten(e);
      const endY = (e: Edge) => (e.source as Node).y! + ((e.target as Node).y! - (e.source as Node).y!) * shorten(e);
      nodeSel = freeNodes;
      linkSel = freeLinks as unknown as Drawn['linkSel'];
      freeHits.on('click', (ev: MouseEvent, e) => { ev.stopPropagation(); pickEdge(e); });
      // less motion: the layout is computed at once and shown finished (dragging still moves nodes)
      if (reducedMotion()) {
        sim.stop();
        sim.tick(Math.ceil(Math.log(sim.alphaMin()) / Math.log(1 - sim.alphaDecay())));
        drawFree();
      }
      const simNow = sim;
      freeNodes.call(drag<SVGAElement, Node>()
        .on('start', (ev, n) => {
          if (!ev.active) simNow.alphaTarget(0.25).restart();
          n.fx = n.x;
          n.fy = n.y;
        })
        .on('drag', (ev, n) => {
          n.fx = ev.x;
          n.fy = ev.y;
        })
        .on('end', (ev, n) => {
          if (!ev.active) simNow.alphaTarget(0);
          if (n !== root) n.fx = n.fy = null;
        }));
    } else {
      for (const e of edges) {   // the other views take the ends as entries straight away
        e.source = byId.get(e.source as string)!;
        e.target = byId.get(e.target as string)!;
      }
      const lctx = { viewport, nodes, edges, root, catOrder: GRAPH_CATEGORIES, catLabel: CATEGORY_LABEL, width };
      let d: Drawn;
      if (view === 'arrange') {
        const a = arrange({ ...lctx, height, menuHost: main.querySelector<HTMLElement>('.graph-wrap')!, shared });
        arr = a.api;
        d = a;
      } else d = LAYOUTS[view](lctx);
      nodeSel = d.nodeSel;
      linkSel = d.linkSel;
      fitHow = d.fit;
    }

    // ---- zoom, pan, drag ----
    const zoomer: ZoomBehavior<SVGSVGElement, unknown> = zoom<SVGSVGElement, unknown>().scaleExtent([0.2, 4])
      .filter((ev: Event) => (ev.type === 'wheel' ? true : !(ev as MouseEvent).button))
      .on('zoom', (ev) => { viewport.attr('transform', ev.transform.toString()); arr?.onZoom(ev.transform.k); });
    svg.call(zoomer).on('dblclick.zoom', null);
    function fit() {
      if (view !== 'free') {   // the drawing's own box, framed as the view asks
        const b = viewport.node()!.getBBox();
        const k = Math.min(1, Math.max(fitHow.min, Math.min((width - 30) / b.width, (height - 30) / b.height)));
        const fitsX = k * b.width <= width - 30, fitsY = k * b.height <= height - 30;
        const tx = fitHow.anchor === 'centre' || fitsX ? width / 2 - k * (b.x + b.width / 2) : 15 - k * b.x;
        const ty = fitHow.anchor === 'centre' || fitsY ? height / 2 - k * (b.y + b.height / 2) : 15 - k * b.y;
        svg.call(zoomer.transform, zoomIdentity.translate(tx, ty).scale(k));
        return;
      }
      const xs = nodes.map((n) => n.x!), ys = nodes.map((n) => n.y!);
      const [x0, x1, y0, y1] = [Math.min(...xs) - 40, Math.max(...xs) + 160, Math.min(...ys) - 40, Math.max(...ys) + 40];
      const k = Math.min(width / (x1 - x0), height / (y1 - y0), 1); // never enlarge beyond 100 %
      svg.call(zoomer.transform, zoomIdentity.translate(width / 2 - k * (x0 + x1) / 2, height / 2 - k * (y0 + y1) / 2).scale(k));
    }
    if (view !== 'free' || reducedMotion()) fit();
    main.querySelector('.graph-controls')!.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('button');
      if (!b) return;
      if (b.dataset.view) setParams({ view: b.dataset.view as View });
      else if (b.dataset.depth) setParams({ depth: Number(b.dataset.depth) });
      else if (b.dataset.zoom === 'in') svg.call(zoomer.scaleBy, 1.4);
      else if (b.dataset.zoom === 'out') svg.call(zoomer.scaleBy, 1 / 1.4);
      else if (b.dataset.zoom === 'fit') fit();
      else if (b.dataset.zoom === 'full') toggleFull();
    });
    // full screen like the map's: controls, network, side panel and legend together; where the browser has no
    // Fullscreen API (iPhone) the stage fills the window instead
    const stage = main.querySelector<HTMLElement>('.graph-stage')!;
    const fullBtn = main.querySelector<HTMLButtonElement>('[data-zoom="full"]')!;
    const isFull = () => document.fullscreenElement === stage || stage.classList.contains('pseudo-full');
    function toggleFull() {
      if (isFull()) {
        if (document.fullscreenElement) void document.exitFullscreen();
        else { stage.classList.remove('pseudo-full'); resized(); }
      } else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => { stage.classList.add('pseudo-full'); resized(); });
      else { stage.classList.add('pseudo-full'); resized(); }
    }
    function resized() {
      fullBtn.setAttribute('aria-pressed', String(isFull()));
      fullBtn.textContent = isFull() ? '✕ Leave full screen' : '⛶ Full screen';
      requestAnimationFrame(() => {
        width = svgEl.clientWidth || width;
        height = svgEl.clientHeight || height;
        svg.attr('viewBox', `0 0 ${width} ${height}`);
        fit();
      });
    }
    const onFull = () => resized();
    document.addEventListener('fullscreenchange', onFull);
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && stage.classList.contains('pseudo-full')) toggleFull(); };
    document.addEventListener('keydown', onKey);
    main.querySelector('.graph-cats')!.addEventListener('change', () => {
      const picked = [...main.querySelectorAll<HTMLInputElement>('.graph-cats input:checked')].map((i) => i.value as Category);
      setParams({ categories: picked.length ? picked : GRAPH_CATEGORIES });
    });

    // ---- select, highlight, recenter ----
    const neighbours = (n: Node) => {
      const ids = new Set([n.id]);
      edges.forEach((e) => {
        const s = (e.source as Node).id, t = (e.target as Node).id;
        if (s === n.id) ids.add(t);
        if (t === n.id) ids.add(s);
      });
      return ids;
    };
    const focus = (n: Node | null) => {
      const ids = n ? neighbours(n) : null;
      nodeSel.classed('faded', (m) => !!ids && !ids.has(m.id)).classed('near', (m) => !!ids && ids.has(m.id));
      linkSel.classed('faded', (e) => !!n && (e.source as Node).id !== n.id && (e.target as Node).id !== n.id);
    };
    let selected: Node | null = null;
    const choose = (n: Node) => {
      selected = n;
      linkSel.classed('picked', false);
      nodeSel.classed('selected', (m) => m === n);
      focus(n);
      showInfo(n);
    };
    /** a click on an entry: its own links one step further out join the network, nothing else moves */
    async function openStep(n: Node) {
      if (pending.has(n.id)) return;
      pending.add(n.id);
      info.querySelector('.graph-step')?.replaceChildren(document.createTextNode('Opening its next step…'));
      try {
        if (!steps.has(n.id)) await stepOf(n.id, types);
        if (!steps.has(n.id) || expanded.includes(n.id)) return;
        expanded.push(n.id);
        spawnFrom = n.id; reselect = n.id;
        history.replaceState(history.state, '', address());
        redraw();
      } catch {
        info.querySelector('.graph-step')?.replaceChildren(document.createTextNode("Its next step couldn't be loaded."));
      } finally {
        pending.delete(n.id);
      }
    }
    /** close an opened step again: with it the steps opened from what it brought */
    function closeStep(n: Node) {
      const i = expanded.indexOf(n.id);
      if (i < 0) return;
      expanded.splice(i, 1);
      spawnFrom = null; reselect = n.id;
      history.replaceState(history.state, '', address());
      redraw();
    }
    /** a click on a line: what connects the two, each relationship with its dates, certainty and note */
    function pickEdge(e: Edge) {
      selected = null;
      const s = e.source as Node, t = e.target as Node;
      nodeSel.classed('selected', false).classed('faded', (m) => m !== s && m !== t).classed('near', (m) => m === s || m === t);
      linkSel.classed('faded', (x) => x !== e).classed('picked', (x) => x === e);
      const ref = (id: string) => { const x = byId.get(id) ?? nodesIn.find((y) => y.id === id); return x ? link(x.type, x.slug, x.name) : id; };
      const cats = [...new Set(e.rels.map((r) => CATEGORY_LABEL[r.category] ?? r.category))];
      render(info, html`<h2 class="graph-edge-title">${s.name} — ${t.name}</h2>
        <p class="muted">${e.rels.length === 1 ? 'Connection' : `${e.rels.length} connections`} · ${cats.join(', ')}</p>
        <ul class="plain-list graph-links">${e.rels.map((r) => html`<li class="cat-${r.category}"><i class="line swatch"></i>
          ${ref(r.source)} <strong class="rel-label">${r.label}</strong> ${ref(r.target)}
          ${r.period ? html` <span class="muted">${r.period.label}</span>` : ''}${impliedEnd(r.end_basis)}${r.certainty && r.certainty !== 'attested' ? html` <span class="tag">${r.certainty}</span>` : ''}
          ${r.derived ? html` <span class="tag" title="worked out from other records (a provenance step, a creator …)">derived</span>` : ''}
          ${r.note ? html`<div class="rel-note">${r.note}</div>` : ''}</li>`)}</ul>`);
      newTabs();
    }
    linkSel.on('click', (ev: MouseEvent, e) => { ev.stopPropagation(); pickEdge(e); });
    nodeSel
      .on('mouseenter', (_, n) => focus(n))
      .on('mouseleave', () => focus(selected))
      .on('click', (ev: MouseEvent, n) => {
        if (!n.bundle && (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button !== 0)) return; // new tab/window
        ev.preventDefault();
        choose(n);
        // a click opens an entry's next step, a click on an opened entry folds it back (owner 2026-12-16)
        if (!n.bundle && n !== root) { if (expanded.includes(n.id)) closeStep(n); else void openStep(n); }
      })
      .on('dblclick', (ev: MouseEvent, n) => {
        ev.preventDefault();
        if (n.bundle) {
          open.add(n.id);
          redraw();
        } else if (n !== root) navigate(recenter(n));
      });
    svg.on('click', (ev: MouseEvent) => {
      if (ev.target === svgEl) {
        selected = null;
        nodeSel.classed('selected', false);
        focus(null);
        showInfo(null);
      }
    });

    // pages open in a new tab, so the network stays as it is (owner 2026-11-23); only re-centring stays here
    const newTabs = () => info.querySelectorAll<HTMLAnchorElement>('a[href]:not([data-here])').forEach((a) => {
      a.target = '_blank';
      a.rel = 'noopener';
    });
    function showInfo(n: Node | null) {
      if (n && arr && !arr.visible(n)) n = selected = null;
      if (!n) {
        if (!arr) return render(info, html`<p class="muted">Click an entry to see its links here.</p>`);
        const away = arr.hidden();
        const own = location.pathname + location.search.replace(/[?&]arr=[^&]*/, '').replace(/^&/, '?');
        render(info, html`${arr.fromLink() ? html`<p class="arrange-shared">An arrangement shared by a link. Changing it makes it your own, kept in this browser
            (in place of your own arrangement of this network, if you have one). <a href="${own}" data-here>Show your own arrangement</a></p>`
          : sharedMissing ? html`<p class="arrange-shared">The shared arrangement of this link wasn't found — this is the network as usual.</p>` : ''}
          <p class="muted">Click an entry to see its links here. Drag an entry to move it with everything reached through it; right-click it to hide it or fold away its branch.</p>
          <p class="graph-actions"><button type="button" class="button-link" data-share>Share this arrangement</button></p>
          <div class="arrange-share" hidden><input type="text" readonly aria-label="Link to this arrangement"> <span class="muted" aria-live="polite"></span></div>
          ${away.length ? html`<h3>Hidden (${away.length})</h3><ul class="plain-list arrange-hidden">${away.map((m) => html`<li>${m.name}
            <span class="muted">${arr!.folded(m) && arr!.visible(m) ? `branch of ${arr!.branchSize(m)} folded` : ''}</span>
            <button type="button" class="button-link" data-show="${m.id}">Show</button></li>`)}</ul>
            <p class="graph-actions"><button type="button" class="button-link" data-show-all>Show all</button></p>` : ''}
          <p class="graph-actions"><button type="button" class="button-link" data-reset>Start the arrangement over</button></p>`);
        info.querySelectorAll<HTMLButtonElement>('[data-show]').forEach((b) => b.addEventListener('click', () => arr!.show(b.dataset.show!)));
        info.querySelector('[data-show-all]')?.addEventListener('click', () => arr!.showAll());
        info.querySelector('[data-reset]')!.addEventListener('click', () => { arr!.reset(); fit(); });
        info.querySelector<HTMLButtonElement>('[data-share]')!.addEventListener('click', async (ev) => {
          const b = ev.currentTarget as HTMLButtonElement;
          const box = info.querySelector<HTMLElement>('.arrange-share')!;
          const input = box.querySelector('input')!;
          const msg = box.querySelector('span')!;
          b.disabled = true;
          try {
            const code = await saveArrangement(root.id, arr!.state());
            const u = new URL(location.href);
            u.searchParams.set('arr', code);
            input.value = u.toString();
            input.hidden = false;
            box.hidden = false;
            input.select();
            msg.textContent = '';
            navigator.clipboard?.writeText(input.value).then(() => { msg.textContent = 'Link copied.'; }, () => { msg.textContent = 'Copy the link.'; });
          } catch (err) {
            box.hidden = false;
            input.hidden = true;
            msg.textContent = err instanceof Error ? `Couldn't share it: ${err.message}` : "Couldn't share it.";
          } finally {
            b.disabled = false;
          }
        });
        return;
      }
      if (n.bundle) {
        const b = n.bundle;
        render(info, html`<h2>${n.name}</h2>
          <p class="muted">${CATEGORY_LABEL[b.category] ?? b.category} · each linked only to ${b.parents.map((id) => byId.get(id)?.name ?? id).join(', ')} here</p>
          <p class="graph-actions"><button type="button" class="button-link" data-open="${n.id}">Show them in the network</button></p>
          <ul class="plain-list graph-links">${b.members.map((m) => html`<li>${link(m.type, m.slug, m.name)}${m.period ? html` <span class="muted">${m.period.label}</span>` : ''}</li>`)}</ul>`);
        info.querySelector<HTMLButtonElement>('[data-open]')!.addEventListener('click', () => {
          open.add(n.id);
          redraw();
        });
        newTabs();
        return;
      }
      const mine = edges.filter((e) => (e.source as Node) === n || (e.target as Node) === n);
      const ref = (id: string) => {
        if (id === n.id) return 'this';
        const x = byId.get(id) ?? nodesIn.find((y) => y.id === id);
        return x ? link(x.type, x.slug, x.name) : id;
      };
      const relRow = (r: GraphEdge) => html`<li class="cat-${r.category}"><i class="line swatch"></i>
          ${ref(r.source)} <span class="muted">${r.label}</span> ${ref(r.target)}
          ${r.period ? html` <span class="muted">${r.period.label}</span>` : ''}${impliedEnd(r.end_basis)}${r.certainty && r.certainty !== 'attested' ? html` <span class="tag">${r.certainty}</span>` : ''}
          ${r.note ? html`<div class="rel-note">${r.note}</div>` : ''}</li>`;
      render(info, html`<h2>${n.name}</h2>
        <p class="muted">${TYPE_LABEL[n.type]}${n.kind ? ` · ${n.kind}` : ''}${n.period ? ` · ${n.period.label}` : ''}</p>
        <p class="graph-actions"><a class="button-link" href="${href(n.type, n.slug)}">Open page ↗</a>
          ${n !== root ? html`<a class="button-link" data-here href="${recenter(n)}">Center the network here</a>` : ''}</p>
        ${n !== root ? html`<p class="graph-step muted small">${expanded.includes(n.id)
          ? html`Its next step is open — click the entry again or <button type="button" class="button-link" data-close-step>close this step</button>.`
          : pending.has(n.id) ? 'Opening its next step…' : html`<button type="button" class="button-link" data-open-step>Open its next step</button>`}</p>` : ''}
        ${arr ? html`<p class="graph-actions arrange-actions">${n !== root ? html`<button type="button" class="button-link" data-arr="hide">Hide</button>` : ''}
          ${arr.branchSize(n) ? html`<button type="button" class="button-link" data-arr="fold">${arr.folded(n) ? `Show its branch (${arr.branchSize(n)})` : `Fold away its branch (${arr.branchSize(n)})`}</button>
          <button type="button" class="button-link" data-arr="spread">${n === root ? 'Lay out the whole tree again' : 'Spread its branch out'}</button>` : ''}</p>` : ''}
        <ul class="plain-list graph-links">${mine.flatMap((e) => {
          const other = ((e.source as Node) === n ? e.target : e.source) as Node;
          return other.bundle ? [html`<li class="cat-${e.category}"><i class="line swatch"></i>${other.name} <span class="muted">· ${CATEGORY_LABEL[e.category] ?? e.category}</span></li>`]
            : e.rels.map(relRow);
        })}</ul>`);
      info.querySelector('[data-close-step]')?.addEventListener('click', () => closeStep(n!));
      info.querySelector('[data-open-step]')?.addEventListener('click', () => void openStep(n!));
      if (arr) {
        const a = arr, m = n;
        info.querySelectorAll<HTMLButtonElement>('[data-arr]').forEach((b) => b.addEventListener('click', () => {
          if (b.dataset.arr === 'hide') a.hide(m);
          else if (b.dataset.arr === 'fold') a.toggleBranch(m);
          else a.spread(m);
        }));
      }
      newTabs();
    }

    arr?.onChange(() => {
      if (!arr!.fromLink()) shared = null;   // changed: theirs now — a redraw (a bundle opened) keeps their version
      if (selected && !arr!.visible(selected)) { selected = null; nodeSel.classed('selected', false); focus(null); }
      showInfo(selected);
    });
    const again = reselect ? byId.get(reselect) : null;
    reselect = null;
    if (again) choose(again); else showInfo(null);
    document.title = `Network around ${root.name} · Art History`;
    return () => {
      sim?.stop();
      document.removeEventListener('fullscreenchange', onFull);
      document.removeEventListener('keydown', onKey);
      if (document.fullscreenElement === stage) void document.exitFullscreen();
    };
  }

  return () => stop?.();
}

