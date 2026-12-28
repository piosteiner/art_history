import { ownThumbsReady } from '../account';
import { applySuggestion, listAll, listEntities, suggest } from '../api';
import { describeQuery, parseQuery } from '../query';
import { navigate, replaceUrl } from '../router';
import { mountRelationFilter, relationsFromUrl, relationsToUrl, type RelationState } from '../relation-filter';
import { addAllToSetMenu, mapAddress, onMap } from '../selection-actions';
import { partLabel, partWord, wholeKind } from '../series';
import { countryName, countryText, creatorNames, creatorsOf, dateLabel, displayName, link, personDates, personWhat, href, html, langAttr, PLURAL_LABEL, ownThumb, previewImg, render, thumb, type Html } from '../html';
import type { NameEntry } from '../types';

/** The original-language name, shown small on the card ("神奈川沖浪裏"). */
const original = (item: unknown) => (item as { names?: NameEntry[] }).names?.find((n) => n.role === 'original');
import type { ArtistItem, ArtworkItem, InstitutionItem, ItemByPlural, LiteratureItem, Plural, TermItem } from '../types';
import { guard, showError } from './common';
import { entries, explain, fold, highlight, PROVENANCE_CATEGORY_LABEL, STATUS_LABEL, matches, ordered, saveSort, savedSort, saveView, savedView, sortEntries, sortOptions, type Entry, type ListView } from '../catalog';

type AnyItem = ItemByPlural[Plural];

/** What a card shows: name, a date line, a detail line and an optional thumbnail. */
/** HTML as plain text, its entities decoded (a citation's "&quot;" read as "). */
const plainText = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';

export function cardParts(plural: Plural, item: AnyItem) {
  let name = '';
  let date = '';
  let detail = '';
  let image: string | null = null;
  switch (plural) {
    case 'artists': {
      const a = item as ItemByPlural['artists'];
      [name, date, image] = [a.name, personDates(a), a.image_url];  // or "active …" (API 147)
      detail = countryText(a.country) ?? '';
      break;
    }
    case 'artworks': {
      const a = item as ItemByPlural['artworks'];
      [name, date, image] = [displayName(a).text, dateLabel(a.created), a.image_url];
      detail = [a.part_of ? [partLabel(a.part_number, partWord(a.part_of)), a.part_of.title].filter(Boolean).join(' · ') : '', wholeKind(a), creatorNames(a), countryText(a.country)].filter(Boolean).join(' · ');
      break;
    }
    case 'places': {
      const p = item as ItemByPlural['places'];
      // what it is, where others share its name what sets it apart (API 162), its country
      [name, detail] = [p.name, [p.designation ?? p.kind, p.qualifier && p.qualifier !== p.designation && p.qualifier !== p.kind ? p.qualifier : null,
        countryName(p.country_code)].filter(Boolean).join(' · ')];
      break;
    }
    case 'movements': {
      const m = item as ItemByPlural['movements'];
      [name, date, detail] = [m.name, dateLabel(m.period), m.kind ?? ''];
      break;
    }
    case 'institutions': {
      const i = item as ItemByPlural['institutions'];
      [name, date, detail, image] = [i.name, i.founded ? `founded ${i.founded.label}` : '', [i.kind, countryText(i.country)].filter(Boolean).join(' · '), i.image_url];
      break;
    }
    case 'people': {
      const p = item as ItemByPlural['people'];
      [name, date, detail, image] = [p.name, personDates(p), [personWhat(p), countryText(p.country)].filter(Boolean).join(' · '), p.image_url];
      break;
    }
    case 'bibliography': {
      const s = item as ItemByPlural['bibliography'];
      [name, date, detail] = [s.siglum || s.name, s.reading_status ? STATUS_LABEL[s.reading_status] : '', plainText(s.citation)];
      break;
    }
    case 'glossary': {
      const t = item as ItemByPlural['glossary'];
      [name, date, detail, image] = [t.name, t.category, `${t.collects ? `Files ${t.collects} terms. ` : ''}${t.definition ?? ''}`, t.image_url];
      break;
    }
    case 'events': {
      const e = item as ItemByPlural['events'];
      [name, date, detail, image] = [e.name, dateLabel(e.period), [e.kind, e.place?.name, countryText(e.country), e.part_of ? `part of ${e.part_of.name}` : ''].filter(Boolean).join(' · '), e.image_url];
      break;
    }
    case 'literary-works': {
      const w = item as ItemByPlural['literary-works'];
      [name, date, detail, image] = [w.name, dateLabel(w.written), [w.kind, w.authors.map((a) => a.name).join(', '),
        w.part_of ? `${w.part_number ? `no. ${w.part_number} in ` : 'part of '}${w.part_of.name}` : w.parts_count ? `${w.parts_count} parts` : '',
        w.illustrations_count ? `${w.illustrations_count} ${w.illustrations_count === 1 ? 'work of art' : 'works of art'}` : ''].filter(Boolean).join(' · '), w.image_url];
      break;
    }
    case 'polities': {
      const p = item as ItemByPlural['polities'];
      [name, date, detail] = [p.name, dateLabel(p.period), [p.kind, p.country_codes.map((c) => countryName(c) ?? c).join(', ')].filter(Boolean).join(' · ')];
      break;
    }
  }
  return { name, date, detail, image };
}

// A whole's mark in the corner of its preview: S series, V versions, C cycle, P pair … (the kind's first letter), else
// its number of parts — with the kind in words as the title (owner 2026-11-04)
const wholeMark = (a: ItemByPlural['artworks']) => {
  const letter = a.is_group && a.kind ? a.kind.trim().charAt(0).toUpperCase() : a.parts ? String(a.parts) : '';
  return letter ? html`<span class="whole-mark" title="${wholeKind(a)}" aria-label="${wholeKind(a)}">${letter}</span>` : '';
};
/**
 * The preview of a list entry. A whole (a series, a cycle, versions — or any work with parts): with two or more of
 * its parts pictured, a mosaic of up to four of them, else its own picture (or its first part's); either way its mark
 * in the corner, so it is told apart from a single work at a glance (owner 2026-11-04).
 */
function preview(plural: Plural, item: AnyItem, image: string | null | undefined, width: number, cls: string): Html | null {
  const single = previewImg(image, plural === 'artworks' ? item.slug : null, width, cls);
  if (plural !== 'artworks') return single;
  const a = item as ItemByPlural['artworks'];
  if (!a.is_group && !a.parts) return single;
  // the parts in order: a public picture, else the logged-in account's own reference image (Birds and Flowers: its
  // twelve months have only the owner's) — the first four there are
  const cells = (a.part_previews ?? (a.part_images ?? []).map((url) => ({ slug: '', url })))
    .map((p) => (p.url ? { url: p.url, own: null } : { url: null, own: p.slug ? ownThumb(p.slug, 250) : null }))
    .filter((c) => c.url || c.own).slice(0, 4);
  if (cells.length >= 2) {
    return html`<span class="${cls} whole-preview mosaic mosaic-${String(cells.length)}">${cells.map((c) => {
      if (!c.url) return html`<img class="own-image" src="${c.own!}" alt="" loading="lazy" title="your reference image (private)">`;
      const small = thumb(c.url, 120);   // a cell is a quarter of the preview: the smallest rendition does
      return html`<img src="${small}" alt="" loading="lazy" crossorigin="anonymous" data-full="${c.url}"${small !== c.url ? html` data-fallback="${c.url}"` : ''}>`;
    })}${wholeMark(a)}</span>`;
  }
  return single ? html`<span class="${cls} whole-preview">${single}${wholeMark(a)}</span>` : null;
}

/**
 * One card. While searching, the matched words are highlighted and `why` names the hidden field that matched
 * ("Born in: Zundert").
 */
export function card(plural: Plural, item: AnyItem, words: string[] = [], why: Html | null = null, typeLabel = '', extra: Html | null = null, to = ''): Html {
  const { name, date, detail, image } = cardParts(plural, item);
  // without a picture: a text card with a coloured edge instead of an empty striped box (2026-12-28)
  const pic = preview(plural, item, image, 250, 'card-img');
  return html`<li class="card${pic ? '' : ' card-textonly'}">
    <a class="card-link" href="${href(plural, item.slug)}${to}">
      ${pic ?? ''}
      <span class="card-text">
        ${typeLabel ? html`<span class="card-type">${typeLabel}</span>` : ''}
        <span class="card-name"${langAttr(displayName(item as never).lang)}>${highlight(name, words)}</span>
        ${original(item) ? html`<span class="card-original"${langAttr(original(item)!.lang)}>${highlight(original(item)!.text, words)}</span>` : ''}
        ${date ? html`<span class="card-date">${highlight(date, words)}</span>` : ''}
        ${detail ? html`<span class="card-detail">${highlight(detail, words)}</span>` : ''}
        ${why ? html`<span class="card-why">${why}</span>` : ''}
      </span>
    </a>
    ${extra ? html`<div class="card-extra">${extra}</div>` : ''}
  </li>`;
}

/**
 * One row of the compact list: the name (and its original) in the first column, the date line and the detail beside
 * it — on a phone below it. A small picture only where the entry has one and the list shows pictures (`thumbs`).
 */
function row(plural: Plural, item: AnyItem, words: string[] = [], why: Html | null = null, extra: Html | null = null, thumbs = false, to = ''): Html {
  const { name, date, detail, image } = cardParts(plural, item);
  const orig = original(item);
  return html`<li class="row${thumbs ? ' row-thumbs' : ''}">
    <a class="row-link" href="${href(plural, item.slug)}${to}">
      ${thumbs ? preview(plural, item, image, 120, 'row-img') ?? html`<span class="row-img" aria-hidden="true"></span>` : ''}
      <span class="row-name"><span class="card-name"${langAttr(displayName(item as never).lang)}>${highlight(name, words)}</span>${
        orig ? html` <span class="card-original"${langAttr(orig.lang)}>${highlight(orig.text, words)}</span>` : ''}</span>
      <span class="row-date">${date ? highlight(date, words) : ''}</span>
      <span class="row-detail">${detail ? highlight(detail, words) : ''}${why ? html`<span class="card-why">${why}</span>` : ''}</span>
    </a>
    ${extra ? html`<div class="card-extra">${extra}</div>` : ''}
  </li>`;
}

export function list(main: HTMLElement, plural: Plural) {
  render(main, html`<section class="page">
    <h1>${PLURAL_LABEL[plural]}</h1>
    <div class="list-tools">
      <input class="filter" type="search" placeholder="Search ${PLURAL_LABEL[plural].toLowerCase()}…" aria-label="Search">
      <label class="list-sort" hidden>Sort <select aria-label="Sort"></select></label>
      <button type="button" class="filters-button" aria-expanded="false" aria-controls="filter-panel" hidden>Filters</button>
      <span class="view-switch" role="group" aria-label="Show as">
        <button type="button" data-view="cards" title="Cards with pictures">▦ Cards</button><button type="button" data-view="rows" title="A compact list">☰ List</button>
      </span>
    </div>
    <p class="muted small" id="stats"></p>
    <div class="active-filters" id="active-filters" hidden></div>
    <div class="filter-panel" id="filter-panel" hidden role="region" aria-label="Filters">
      <div class="category-filter" id="categories" hidden role="group" aria-label="Filter"></div>
      <div class="category-filter" id="gap-filter" hidden></div>
      <div class="rel-filter" id="relations"></div>
      <p class="filter-panel-end"><button type="button" class="button-link filter-done">Show the results</button></p>
    </div>
    <p class="muted" id="count"></p>
    <p class="selection-bar small" id="selection-bar" hidden><span class="selection-what"></span>
      <button type="button" class="link-button selection-map" hidden>Show on the start map →</button>
      <span class="selection-set"></span></p>
    <ul class="cards" id="items"></ul>
  </section>`);
  const items = main.querySelector<HTMLElement>('#items')!;
  const count = main.querySelector<HTMLElement>('#count')!;
  const filter = main.querySelector<HTMLInputElement>('.filter')!;
  const sortLabel = main.querySelector<HTMLLabelElement>('.list-sort')!;
  const sortSelect = sortLabel.querySelector('select')!;
  const current = guard();
  // cards or the compact list (savedView: the section's default, or the visitor's choice)
  let view: ListView = savedView(plural);
  const switchEl = main.querySelector<HTMLElement>('.view-switch')!;
  const showView = () => {
    items.className = view === 'rows' ? 'rows' : 'cards';
    switchEl.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.classList.toggle('on', b.dataset.view === view);
      b.setAttribute('aria-pressed', String(b.dataset.view === view));
    });
  };
  showView();
  switchEl.addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest<HTMLButtonElement>('button[data-view]');
    if (!b || b.dataset.view === view) return;
    view = b.dataset.view as ListView;
    saveView(plural, view);
    showView();
    draw();
  });
  filter.value = new URLSearchParams(location.search).get('q') ?? '';
  // one "Filters" button (2026-12-28): the categories, open questions and relationships in a panel; what is on shows as chips
  const filtersButton = main.querySelector<HTMLButtonElement>('.filters-button')!;
  const panel = main.querySelector<HTMLElement>('#filter-panel')!;
  const activeEl = main.querySelector<HTMLElement>('#active-filters')!;
  const openPanel = (on: boolean) => {
    panel.hidden = !on;
    filtersButton.setAttribute('aria-expanded', String(on));
    filtersButton.classList.toggle('on', on);
  };
  filtersButton.addEventListener('click', () => openPanel(panel.hidden === true));
  panel.querySelector('.filter-done')!.addEventListener('click', () => { openPanel(false); filtersButton.focus(); });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { openPanel(false); filtersButton.focus(); } });

  let sort = '';
  let all: Entry<AnyItem>[] = [];
  let similar: Entry<AnyItem>[] = []; // typo-tolerant name matches from the API that the field search missed
  let query = '';
  // typos (API 113): nothing found as typed → the corrected query is searched instead (`corrected`, with a way back);
  // few found → "Did you mean …?" (`suggested`). `literal`: the visitor asked for the query as typed.
  let corrected: string | null = null;
  let suggested: string | null = null;
  let literal = '';
  // values of one field as tick boxes: glossary by category (`?category=technique`), bibliography by reading status
  // (`?status=read`), events by kind (`?kind=trial`), artworks by their 1933–1945 provenance category (`?provenance=D`,
  // shown once any work is assessed); "All" shows everything
  const FILTER = ({ glossary: { field: 'category', param: 'category' }, bibliography: { field: 'reading_status', param: 'status' },
    events: { field: 'kind', param: 'kind' }, artworks: { field: 'provenance_category', param: 'provenance' } } as Record<string, { field: string; param: string }>)[plural];
  const fieldOf = (e: Entry<AnyItem>) => String((e.item as unknown as Record<string, unknown>)[FILTER?.field ?? ''] ?? 'other');
  /** Every value the entry is filed under: a term's main category and the further ones it is also shown in (API 235). */
  const fieldsOf = (e: Entry<AnyItem>) => [fieldOf(e), ...(plural === 'glossary' ? ((e.item as TermItem).also_in ?? []) : [])];
  const labelOf = (v: string) => (plural === 'bibliography' ? STATUS_LABEL[v] ?? v : plural === 'artworks' ? PROVENANCE_CATEGORY_LABEL[v] ?? v : v);
  // glossary: a term filed under a collection (the era names under Japanese, Korean, Chinese calendar — API `parent.collection`,
  // owner 2026-11-04) is left out of the list and its counts; a search still finds it
  const filed = (e: Entry<AnyItem>) => plural === 'glossary' && !!(e.item as TermItem).parent?.collection;
  const listed = () => all.filter((e) => !filed(e));
  // several values at once as tick boxes (owner 2026-11-06, like the quiz's regions): `null` = all, [] = none ticked,
  // else the ticked values (`?category=religion,politics`); from "All" the first click keeps that value alone
  const fromUrl = FILTER ? new URLSearchParams(location.search).get(FILTER.param) : null;
  let chosen: string[] | null = fromUrl ? fromUrl.split(',').map((s) => s.trim()).filter(Boolean) : null;
  if (chosen && !chosen.length) chosen = null;
  const inChosen = (e: Entry<AnyItem>) => chosen === null || fieldsOf(e).some((c) => chosen!.includes(c));
  // artworks: the parts of one whole (`?part_of=<slug>`, linked from the series page), in their order
  const partOf = plural === 'artworks' ? new URLSearchParams(location.search).get('part_of') : null;
  // artworks: what one museum holds and held (`?institution=<slug>`), optionally of one artist (`&artist=<slug>`) —
  // linked from the museums list ("12 works by Vincent van Gogh"); there now first, then formerly there
  const heldBy = plural === 'artworks' ? new URLSearchParams(location.search).get('institution') : null;
  const byArtist = heldBy ? new URLSearchParams(location.search).get('artist') : null;
  const holding = (e: Entry<AnyItem>) => {
    const h = (e.item as ArtworkItem).holders;
    return h?.now.some((x) => x.slug === heldBy) ? 'now' : h?.before.some((x) => x.slug === heldBy) ? 'before' : null;
  };
  const inHolding = (e: Entry<AnyItem>) => !!holding(e) && (!byArtist || creatorsOf(e.item as ArtworkItem).some((c) => c.slug === byArtist));
  const museumName = () => all.flatMap((e) => { const h = (e.item as ArtworkItem).holders; return h ? [...h.now, ...h.before] : []; })
    .find((x) => x.slug === heldBy)?.name ?? heldBy ?? '';
  const holdingSections = (hits: Entry<AnyItem>[]) => {
    const sorted = sortEntries(hits, sort);
    return [...sorted.filter((e) => holding(e) === 'now').map((entry) => ({ entry, heading: `In the ${museumName()} now`, counted: true })),
      ...sorted.filter((e) => holding(e) === 'before').map((entry) => ({ entry, heading: 'Formerly there', counted: true }))];
  };
  const categoriesEl = main.querySelector<HTMLElement>('#categories')!;
  // artworks: works with no holder known somewhere in 1933–1945 (API 078, `?provenance_gap=1933-1945`)
  const gapEl = main.querySelector<HTMLElement>('#gap-filter')!;
  let gapOnly = plural === 'artworks' && new URLSearchParams(location.search).get('provenance_gap') === '1933-1945';
  const openQuestion = (e: Entry<AnyItem>) => !!(e.item as { provenance_coverage?: { gap_1933_1945: boolean } | null }).provenance_coverage?.gap_1933_1945;
  // relationships (API 264): "born in Switzerland", "has not worked in Italy" — the slugs they let through, null = no condition
  let relState: RelationState = relationsFromUrl(new URLSearchParams(location.search));
  let relSlugs: Set<string> | null = null;
  let stopRelations: (() => void) | null = null;
  const urlNow = () => {
    const q = new URLSearchParams();
    relationsToUrl(relState, q);
    if (chosen?.length && FILTER) q.set(FILTER.param, chosen.join(','));
    if (gapOnly) q.set('provenance_gap', '1933-1945');
    if (heldBy) q.set('institution', heldBy);
    if (byArtist) q.set('artist', byArtist);
    if (query) q.set('q', query);  // the search too: back from an entry returns to it
    return `/${plural}${q.size ? `?${q}` : ''}`;
  };
  /** The chips of what is on, each with × to take it off; the button says how many and shows only when there is a filter. */
  function drawActive() {
    const chips: { label: Html | string; off: string }[] = [];
    if (FILTER && chosen) chips.push({ label: html`${plural === 'artworks' ? 'Provenance 1933–1945: ' : ''}${chosen.length ? chosen.map(labelOf).join(', ') : 'nothing ticked'}`, off: 'categories' });
    if (gapOnly) chips.push({ label: 'Open questions 1933–1945', off: 'gap' });
    if (relState.conditions.length) chips.push({ label: `${String(relState.conditions.length)} ${relState.conditions.length === 1 ? 'relationship' : 'relationships'}${relState.conditions.length > 1 ? ` (${relState.match})` : ''}`, off: 'relations' });
    activeEl.hidden = !chips.length;
    render(activeEl, html`${chips.map((c) => html`<span class="active-chip">${c.label} <button type="button" data-off="${c.off}" aria-label="Remove this filter">×</button></span>`)}
      ${chips.length > 1 ? html`<button type="button" class="link-button" data-off="all">Clear all</button>` : ''}`);
    const available = !categoriesEl.hidden || !gapEl.hidden || !!main.querySelector('#relations')!.childElementCount;
    filtersButton.hidden = !available && !chips.length;
    render(filtersButton, html`Filters${chips.length ? html` <span class="filters-count">${String(chips.length)}</span>` : ''}`);
  }
  activeEl.addEventListener('click', (ev) => {
    const off = (ev.target as Element).closest<HTMLElement>('[data-off]')?.dataset.off;
    if (!off) return;
    if (off === 'categories' || off === 'all') { chosen = null; if (FILTER) drawCategories(); }
    if (off === 'gap' || off === 'all') { gapOnly = false; if (plural === 'artworks') drawGapFilter(); }
    if (off === 'relations' || off === 'all') {
      relState = { conditions: [], match: relState.match };
      relSlugs = null;
      stopRelations?.();
      stopRelations = mountRelations();
    }
    replaceUrl(urlNow());
    drawActive();
    draw();
  });

  function drawGapFilter() {
    const n = all.filter(openQuestion).length;
    gapEl.hidden = !n && !gapOnly;
    render(gapEl, html`<button type="button" class="${gapOnly ? 'on' : ''}" aria-pressed="${String(gapOnly)}"
      title="No holder known for some time between 30 January 1933 and 8 May 1945 — a research question, not in itself a sign of looting">Works with open questions 1933–1945 <span class="muted">${String(n)}</span></button>
      <a class="gap-filter-link" href="/provenance/1933-1945">Through whose hands, 1933–1945 →</a>`);
  }
  gapEl.addEventListener('click', (ev) => {
    if (!(ev.target as Element).closest('button')) return;
    gapOnly = !gapOnly;
    replaceUrl(urlNow());
    drawGapFilter();
    drawActive();
    draw();
  });
  function drawCategories() {
    const counts = new Map<string, number>();
    const shown = listed();
    for (const e of shown) for (const c of fieldsOf(e)) counts.set(c, (counts.get(c) ?? 0) + 1);
    if (chosen?.length) {
      // values no entry has (an old address) are dropped; every value ticked is "All"
      const kept = chosen.filter((c) => counts.has(c));
      chosen = !kept.length || kept.length === counts.size ? null : kept;
    }
    categoriesEl.hidden = counts.size < 2 && !chosen;
    const collections = all.filter((e) => (e.item as TermItem).collects);
    const filedCount = all.length - shown.length;
    const ticked = (c: string) => chosen === null || chosen.includes(c);
    render(categoriesEl, html`${plural === 'artworks' ? html`<span class="category-filter-label" title="Categories of the Swiss Federal Office of Culture">Provenance 1933–1945</span>` : ''}<button type="button" data-category="" class="${chosen ? '' : 'on'}" aria-pressed="${String(!chosen)}" title="Select all">All <span class="muted">${String(shown.length)}</span></button>
      <button type="button" data-none class="${chosen && !chosen.length ? 'on' : ''}" aria-pressed="${String(!!chosen && !chosen.length)}" title="Clear all, then tick the ones you want">None</button>
      ${[...counts].sort(([a], [b]) => a.localeCompare(b)).map(([c, n]) => html`<button type="button" data-category="${c}" class="tick${chosen?.includes(c) ? ' on' : ''}" aria-pressed="${String(ticked(c))}">${labelOf(c)} <span class="muted">${String(n)}</span></button>`)}
      ${filedCount ? html`<p class="muted small filed-note">${String(filedCount)} era names are filed under ${collections.map((c, i) => html`${i ? (i === collections.length - 1 ? ' and ' : ', ') : ''}<a href="${href('term', c.slug)}">${c.name}</a>`)} — search finds them by name.</p>` : ''}`);
  }
  categoriesEl.addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest<HTMLButtonElement>('button[data-category], button[data-none]');
    if (!b) return;
    const c = b.dataset.category;
    if (b.hasAttribute('data-none')) chosen = [];          // clear all
    else if (!c) chosen = null;                             // select all
    else if (chosen === null) chosen = [c];                 // from "All": that one alone
    else chosen = chosen.includes(c) ? chosen.filter((x) => x !== c) : [...chosen, c];
    if (chosen?.length) {
      const values = new Set(listed().flatMap(fieldsOf));
      if (chosen.length >= values.size && [...values].every((v) => chosen!.includes(v))) chosen = null;   // all ticked = All
    }
    replaceUrl(urlNow());
    drawCategories();
    drawActive();
    draw();
  });

  /** Museums: the artists of their works whose names the search matches (every word), most works first; artists: the
   * collections holding or that held their works (API 164) — "Borghese" finds the artists with works there. */
  const heldMatched = (e: Entry<AnyItem>, words: string[]) => {
    if (!words.length) return [];
    const held = plural === 'institutions' ? (e.item as InstitutionItem).artists_held
      : plural === 'artists' ? (e.item as ArtistItem).collections : null;
    return (held ?? []).filter((a) => words.every((w) => fold(a.name).includes(w)));
  };
  const worksLink = (e: Entry<AnyItem>, a: { slug: string; name: string; now: number; before: number }) => {
    const n = a.now + a.before;
    const [artist, museum] = plural === 'institutions' ? [a.slug, e.slug] : [e.slug, a.slug];
    const there = plural === 'institutions' ? `by ${a.name}` : `in ${a.name}`;
    return html`<a href="/artworks?${new URLSearchParams({ artist, institution: museum }).toString()}">${String(n)} ${n === 1 ? 'work' : 'works'} ${there}</a>${
      a.before ? html` <span class="muted">(${a.now ? `${a.now} there now, ` : ''}${String(a.before)} formerly)</span>` : ''}`;
  };

  // the entries the list shows now, when it is narrowed down (a search, a filter): on the start map or into a study set
  // (owner 2026-12-09) — the bar's buttons ask for them when clicked
  let shownNow: Entry<AnyItem>[] = [];
  const bar = main.querySelector<HTMLElement>('#selection-bar')!;
  const mapButton = bar.querySelector<HTMLButtonElement>('.selection-map')!;
  const theseWords = () => (shownNow.length === 1 ? 'this entry' : `these ${shownNow.length} entries`);
  addAllToSetMenu(bar.querySelector<HTMLElement>('.selection-set')!, () => shownNow.map((e) => ({ type: e.type, slug: e.slug })), theseWords);
  mapButton.addEventListener('click', () => {
    mapButton.disabled = true;
    mapAddress(shownNow.map((e) => ({ type: e.type, slug: e.slug })))
      .then((to) => navigate(to))
      .catch((err: Error) => { mapButton.textContent = `Could not open the map: ${err.message}`; })
      .finally(() => { mapButton.disabled = false; });
  });
  function drawBar(hits: Entry<AnyItem>[], narrowed: boolean) {
    shownNow = hits;
    bar.hidden = !narrowed || !hits.length;
    if (bar.hidden) return;
    bar.querySelector('.selection-what')!.textContent = `${hits.length === 1 ? 'This one' : `These ${hits.length}`}:`;
    mapButton.hidden = !hits.some((e) => onMap(e.type));
  }

  function draw() {
    const asked = query;
    const query_ = corrected ?? query;
    const parsed = parseQuery(query_);
    const words = parsed.words;
    // literary works: the list shows whole works, their chapters only when a search finds them (on the work's page
    // as its contents)
    const inWhole = partOf ? all.filter((e) => (e.item as { part_of?: { slug: string } | null }).part_of?.slug === partOf)
      : plural === 'literary-works' && !query_ ? all.filter((e) => !(e.item as LiteratureItem).part_of)
        : plural === 'glossary' && !query_ ? listed() : all;
    const pool = inWhole.filter(inChosen).filter((e) => !gapOnly || openQuestion(e))
      .filter((e) => !heldBy || inHolding(e)).filter((e) => !relSlugs || relSlugs.has(e.slug));
    const hits = query_ ? pool.filter((e) => matches(e, parsed)) : pool;
    drawBar(hits, hits.length < inWhole.length || (!!query_ && hits.length > 0));
    let last = '';
    // the list's small pictures: only where a good share of the section has them (artists, artworks …)
    const thumbs = view === 'rows' && all.filter((e) => cardParts(plural, e.item).image).length >= all.length / 10;
    // a date column only when an entry has something for it (the bibliography's reading status, mostly empty)
    items.classList.toggle('rows-nodate', view === 'rows' && !all.some((e) => cardParts(plural, e.item).date));
    const one = (e: Entry<AnyItem>) => (view === 'rows' ? row(plural, e.item, words, null, null, thumbs) : card(plural, e.item));
    const entryHtml = (e: Entry<AnyItem>) => {
      const p = cardParts(plural, e.item);
      const byArtist = heldMatched(e, words);
      // a museum found through an artist: how many of their works, linked to them (instead of "Works by: …")
      const m = query_ && !byArtist.length ? explain(e, query_, `${p.date} ${p.detail} ${original(e.item)?.text ?? ""}`) : null;
      const why = m?.why ?? null;
      // found through a name in its provenance (API 241): the work opens at its Provenance with the name marked
      const to = m?.via.includes('Provenance') ? `?hl=${encodeURIComponent(query_.trim())}#provenance` : '';
      const extra = byArtist.length ? html`${byArtist.map((a, i) => html`${i ? ' · ' : ''}${worksLink(e, a)}`)}` : null;
      return view === 'rows' ? row(plural, e.item, words, why, extra, thumbs, to) : card(plural, e.item, words, why, '', extra, to);
    };
    const worksOf = (e: Entry<AnyItem>) => heldMatched(e, words).reduce((n, a) => n + a.now + a.before, 0);
    const list = heldBy ? holdingSections(hits) : ordered(hits, query_, sort);
    // museums found through an artist, artists through a museum: within each section, those with the most works first
    if ((plural === 'institutions' || plural === 'artists') && words.length) {
      for (const h of ['With works by a matching artist', 'With works now in a matching collection', 'With works formerly in a matching collection']) {
        const at = list.findIndex((x) => x.heading === h);
        if (at < 0) continue;
        const tier = list.filter((x) => x.heading === h).sort((a, b) => worksOf(b.entry) - worksOf(a.entry));
        list.splice(at, tier.length, ...tier);
      }
    }
    // sections of the hits ("Now in the collection", "Formerly in the collection") say how many they hold
    const sizes = new Map<string, number>();
    for (const x of list) if (x.counted) sizes.set(x.heading, (sizes.get(x.heading) ?? 0) + 1);
    render(items, html`
      ${list.map(({ entry: e, heading: h }) => {
        const n = sizes.get(h);
        const head = h !== last ? html`<li class="cards-heading">${h}${n ? html` <span class="muted heading-count">${String(n)}</span>` : ''}</li>` : '';
        last = h;
        return html`${head}${entryHtml(e)}`;
      })}
      ${similar.length ? html`<li class="cards-heading cards-heading-similar">Similar names</li>${similar.map(one)}` : ''}
      ${!hits.length && !similar.length ? html`<li class="muted">${query_ ? `Nothing found for “${query_}”.` : relSlugs ? 'No entry has these relationships.' : chosen && !chosen.length ? 'Nothing ticked — tick one or more above, or “All”.' : 'No entries yet.'}</li>` : ''}`);
    const total = pool.length;
    render(count, query_
      ? html`${hits.length} of ${total} match${similar.length ? `, ${similar.length} similar ${similar.length === 1 ? 'name' : 'names'}` : ''}${
        parsed.special ? html` <span class="query-read" title="How the search was read">· ${describeQuery(parsed)}</span>` : ''}${
        corrected ? html`<span class="query-fix"> — nothing for “${asked}”, showing “${corrected}”. <button type="button" class="link-button" data-literal>Search for “${asked}” instead</button></span>` : ''}${
        suggested ? html`<span class="query-fix"> — did you mean <button type="button" class="link-button" data-suggest="${suggested}">${suggested}</button>?</span>` : ''}`
      : relSlugs ? html`${total} of ${String(inWhole.length)} ${inWhole.length === 1 ? 'entry' : 'entries'} <span class="muted">· with these relationships</span>`
        : html`${total} ${total === 1 ? 'entry' : 'entries'}${all.length > inWhole.length ? html` <span class="muted">(${String(all.length - inWhole.length)} more filed under their calendars)</span>` : ''}`);
  }

  // same search as the explore pickers: every word in name, details or hidden fields (type, birthplace …)
  let request = 0;
  async function search(q: string) {
    query = q;
    replaceUrl(urlNow());
    similar = [];
    corrected = null;
    suggested = null;
    draw();
    const positive = parseQuery(q).positive;
    if (positive.length < 3) return;
    const mine = ++request;
    const local = all.filter((e) => matches(e, q)).length;
    // a misspelt word (API 113): nothing found → search the correction; few found → offer it
    if (local < 3 && literal !== q) {
      suggest(positive).then((s) => {
        if (mine !== request || !current() || query !== q || !s.query) return;
        const fixed = applySuggestion(q, s);
        if (fixed === q) return;
        const found = all.filter((e) => matches(e, fixed)).length;
        if (!found) return;
        if (local) suggested = fixed; else { corrected = fixed; similar = []; }
        draw();
      }).catch(() => { /* no suggestion: the search as typed stands */ });
    }
    try {
      const res = await listEntities(plural, { q: positive, limit: 20 });
      if (mine !== request || !current() || query !== q || corrected) return;
      // typo-tolerant name matches only when nothing matched as typed (otherwise mostly noise, see search.ts)
      similar = local ? [] : entries(plural, res.data as ItemByPlural[typeof plural][]) as Entry<AnyItem>[];
      if (similar.length) draw();
    } catch {
      /* the field search above still stands */
    }
  }
  // "Search for … instead" / "did you mean …?"
  count.addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest<HTMLButtonElement>('button[data-literal], button[data-suggest]');
    if (!b) return;
    if (b.dataset.suggest) filter.value = b.dataset.suggest;
    else literal = query;
    void search(filter.value.trim());
  });

  Promise.all([listAll(plural), ownThumbsReady]).then(([res]) => res)
    .then((res) => {
      if (!current()) return;
      all = entries(plural, res.data as ItemByPlural[typeof plural][]) as Entry<AnyItem>[];
      if (FILTER) drawCategories();
      if (plural === 'artworks') drawGapFilter();
      stopRelations = mountRelations();
      drawActive();
      if (partOf) {
        const whole = all.find((x) => x.slug === partOf);
        render(main.querySelector('#stats')!, html`Parts of ${whole ? link('artwork', partOf, whole.name) : partOf} · <a href="/artworks">all artworks</a>`);
        if (sortSelect.querySelector('option[value=series]')) { sort = 'series'; sortSelect.value = 'series'; }
      }
      if (heldBy) {
        const artist = byArtist ? all.flatMap((e) => creatorsOf(e.item as ArtworkItem)).find((c) => c.slug === byArtist) : null;
        render(main.querySelector('#stats')!, html`${byArtist ? html`Works by ${link('artist', byArtist, artist?.name ?? byArtist)} held` : 'Works held'} by
          ${link('institution', heldBy, museumName())}, now or before · <a href="/artworks">all artworks</a>`);
      }
      const stats = (res as unknown as { stats?: { total: number; read: number; reading: number; to_read: number } }).stats;
      if (stats && stats.total) render(main.querySelector('#stats')!, html`${String(stats.read)} read · ${String(stats.reading)} reading · ${String(stats.to_read)} to read`);
      const options = sortOptions(plural, all);
      sort = savedSort(plural, options);
      render(sortSelect, html`${options.map((o) => html`<option value="${o.id}" ${o.id === sort ? html`selected` : ''}>${o.label}</option>`)}`);
      sortLabel.hidden = options.length < 2;
      search(filter.value.trim());
    })
    .catch((err) => showError(items, err));

  function mountRelations() {
    return mountRelationFilter(main.querySelector<HTMLElement>('#relations')!, plural, relState,
      (slugs) => { relSlugs = slugs; if (current()) draw(); },
      (st) => { relState = st; replaceUrl(urlNow()); drawActive(); });
  }

  sortSelect.addEventListener('change', () => {
    sort = sortSelect.value;
    saveSort(plural, sort);
    draw();
  });

  let timer: number | undefined;
  filter.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => search(filter.value.trim()), 150);
  });
  return () => { clearTimeout(timer); stopRelations?.(); };
}
