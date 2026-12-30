// Start page: map + timeline over what the pickers select (per type: all, none or chosen entries).
// - no time window, nothing chosen individually → every place, sized by its number of links
// - no time window, entries chosen             → their routes and places, one colour per entry
// - a time window on the timeline              → who/what of the selection was physically where (artworks: their provenance in the window)
// Museums and events are layers over that, with pickers of their own (selection.ts LAYERS): "auto" by default — museums
// linked to what the map shows (holders of the chosen works, venues of the chosen people's stays), events in the time
// window, else in the span of the chosen entries (their lives; an artwork from its making until today). In a time
// window only the museums that existed then (founded … dissolved, API 106) and the events in it.
// The state lives in the URL (/?artists=…&movements=none&institutions=all&from=1888&to=1889) and is remembered locally.
// The home page (/) shows curated views (/v1/featured, edited in the admin panel): the first one, others at
// /?featured=<slug>, everything at /?all. A view is a saved URL query; changing the picks or the window makes it your own.
import { ask } from '../dialog';
import { createSetWith, deleteMyView, getClusters, getGraph, getEntityMap, getEventsMap, getFeatured, getMyViews, getPlacesMap, getPresence, getPreviews, getProvenances, getRows, getSet, getSites, getView, listAll, PLURAL, previewDescription, saveMyView, updateMyView, type MyView, type StudyItem, type StudySet } from '../api';
import { account } from '../account';
import { wireTextLinks } from '../glossary';
import { entries } from '../catalog';
import { creatorsOf, href, html, linksInNewTab, PLURAL_LABEL, render, thumb, trusted } from '../html';
import { plural } from '../format';
import { listOf, onMap, selectionOf, type EntryRef } from '../selection-actions';
import { compareUrl, encounterLine } from '../crossings';
import { findEncounters, type Encounter, type Stay } from '../encounters';
import {
  CLUSTER_BELOW, COLORS, createMap, focusEncounter, showClusters, highlightRoute, PALETTE, placedProvenance, provenanceInWindow, showEncounters, showEvents, showPlaces, showPresence, showSelection,
  showSites, unplacedSteps, type ColoredEntityMap, type RouteInfo,
} from '../map';
import { fit, overlaps } from '../map-core';
import { mountPickers, type PickerGroup } from '../picker';
import { replaceQuery } from '../router';
import { ALL, chosen, GROUPS, includes, isGroup, LAYERS, layerIncludes, parseSelection, writeSelection, type Key, type Selection } from '../selection';
import { navigate } from '../router';
import { reducedMotion } from '../theme';
import { renderTimeline, type TimelineRow } from '../timeline';
import type { DateRange, EntityType, EventsMap, FeaturedView, Plural, PresenceMap, ProvenanceMap, SitesMap, StopProps } from '../types';
import { showError } from './common';

const STORAGE_KEY = 'arthistory:explore';
const MAX_ROUTES = 24; // one request each; beyond that, use a time window

type Window = { from: number; to: number } | null;

const THIS_YEAR = new Date().getFullYear();
/** An artwork still there: its timeline bar runs until today. */
const TODAY: DateRange = { label: 'today', from: null, to: null, from_year: THIS_YEAR, to_year: THIS_YEAR };
const yearsMeet = (from: number | null | undefined, to: number | null | undefined, w: NonNullable<Window>) =>
  (from ?? -Infinity) <= w.to && (to ?? Infinity) >= w.from;

function readWindow(params: URLSearchParams): Window {
  const from = Number(params.get('from'));
  const to = Number(params.get('to'));
  return params.has('from') && params.has('to') && Number.isInteger(from) && Number.isInteger(to) && from <= to ? { from, to } : null;
}

function remembered(): URLSearchParams | null {
  try {
    const q = localStorage.getItem(STORAGE_KEY);
    return q ? new URLSearchParams(q) : null;
  } catch {
    return null;
  }
}

/** The curated views around the one shown; `home`: shown at a plain / (the first view). */
interface Curated { views: FeaturedView[]; view: FeaturedView; home: boolean; mine?: MyView; set?: ShownSet }
/** A study set shown on the map (/?set=<id or share code>, or an own view linked to it — 265): its entries as they are now */
interface ShownSet { id: string | null; code: string | null; name: string }

/**
 * The map's query for a set's entries: its pickers hold the set's entries (none where it has none of a kind); a layer
 * holds the set's museums or events, else keeps what `base` says (the address's or the view's: automatic by default).
 * The time window comes from `base`.
 */
function withSet(base: URLSearchParams, items: StudyItem[]): URLSearchParams {
  const q = new URLSearchParams(base);
  q.delete('set');
  const sel = parseSelection(q);
  const ofSet = selectionOf(items);
  for (const g of GROUPS) sel[g] = ofSet[g];
  for (const l of LAYERS) if (items.some((i) => i.type === l)) sel[l] = ofSet[l];
  writeSelection(sel, q);
  return q;
}

/** The intro of a set on the map: its description, a link to it, what of it the map can't show */
function setIntro(set: StudySet, items: StudyItem[], to: string): string {
  const off = items.filter((i) => !onMap(i.type));
  const kinds = [...new Set(off.map((i) => PLURAL_LABEL[PLURAL[i.type]].toLowerCase()))];
  return html`${set.description_html ? trusted(set.description_html) : ''}<p class="muted small set-on-map">Study set · <a href="${to}">${plural(items.length, 'entry', 'entries')} — open the set →</a>${
    off.length ? ` · ${plural(off.length, 'entry', 'entries')} not on the map (${kinds.join(', ')})` : ''}</p>`.value;
}

/** More linked works than this: the view starts without them and offers them (a collector's 209 works would each draw
 *  their provenance across the map — owner 2026-12-01). */
const FOCUS_MAX_WORKS = 25;

/**
 * "Show on the map and timeline" from an entry (/?focus=<plural>/<slug>, owner 2026-12-01): the entry and every entry
 * linked to it directly — makers, owners, movements, states, museums, events; works up to FOCUS_MAX_WORKS — as an
 * explicit selection (everything else "none"), from the same links as the network (graph_links, one step). The address
 * becomes that selection with `around=` (the note above the map) and `more_works=` (works left out).
 */
async function focusQuery(focus: string): Promise<string> {
  const [plural, ...rest] = focus.split('/');
  const slug = decodeURIComponent(rest.join('/'));
  const graph = await getGraph(plural as Plural, slug, 1);
  const sel: Selection = { ...ALL };
  for (const g of GROUPS) sel[g] = { mode: 'none' };
  const near = graph.nodes.filter((n) => n.depth <= 1);
  const of = (type: string) => near.filter((n) => n.type === type).map((n) => n.slug);
  for (const g of GROUPS) if (of(g).length) sel[g] = { mode: 'some', slugs: of(g) };
  const root = near.find((n) => n.depth === 0);
  const works = of('artwork').filter((s) => !(root?.type === 'artwork' && root.slug === s));
  const tooMany = works.length > FOCUS_MAX_WORKS;
  if (tooMany) sel.artwork = root?.type === 'artwork' ? { mode: 'some', slugs: [root.slug] } : { mode: 'none' };
  sel.institution = of('institution').length ? { mode: 'some', slugs: of('institution') } : { mode: 'none' };
  sel.event = of('event').length ? { mode: 'some', slugs: of('event') } : { mode: 'none' };
  const p = new URLSearchParams();
  writeSelection(sel, p);
  p.set('around', `${plural}/${slug}`);
  if (tooMany) p.set('more_works', String(works.length));
  return p.toString();
}

export function explore(main: HTMLElement, params: URLSearchParams) {
  const focus = params.get('focus');
  if (focus) {
    let gone = false;
    render(main, html`<section class="explore"><p class="muted small">Loading what is linked to it…</p></section>`);
    focusQuery(focus).then((q) => { if (!gone) navigate(`/?${q}`, { replace: true }); })
      .catch(() => { if (!gone) render(main, html`<section class="explore"><p class="flash">This entry could not be loaded — <a href="/?all">show everything</a>.</p></section>`); });
    return () => { gone = true; };
  }
  // a short address (/?v=<code>, API 072): the stored selection, shown under that address until it is changed
  const code = params.get('v');
  if (code) {
    let gone = false;
    let cleanup: (() => void) | undefined;
    render(main, html`<section class="explore"><p class="muted small">Loading…</p></section>`);
    getView(code).then((v) => {
      if (gone) return;
      cleanup = start(main, new URLSearchParams(v.query), null, false);  // the address stays /?v=… until a change
    }).catch(() => {
      if (gone) return;
      render(main, html`<section class="explore"><p class="flash">This short link is unknown — <a href="/?all">show everything</a>.</p></section>`);
    });
    return () => {
      gone = true;
      cleanup?.();
    };
  }
  // a study set on the map (/?set=<id> — the account's own or one it is a member of — or /?set=<share code> for a public
  // set; owner 2026-12-09): its entries as they are now, its name and description as the intro
  const setRef = params.get('set');
  if (setRef) {
    let gone = false;
    let cleanup: (() => void) | undefined;
    render(main, html`<section class="explore"><p class="muted small">Loading the set…</p></section>`);
    const ownId = /^\d+$/.test(setRef) ? setRef : null;
    getSet(ownId ? { own: ownId } : { code: setRef }).then((r) => {
      if (gone) return;
      if (!r) { render(main, html`<section class="explore"><p class="flash">${ownId ? 'Log in to see this set on the map.' : 'This set is not shared (any more).'} <a href="/?all">Show everything</a></p></section>`); return; }
      const q = withSet(params, r.items);
      const to = ownId ? `/sets/${ownId}` : `/sets/s/${setRef}`;
      cleanup = start(main, q, { views: [], view: { slug: '', title: r.set.name, intro_html: setIntro(r.set, r.items, to), query: q.toString() }, home: false,
        set: { id: ownId, code: ownId ? null : setRef, name: r.set.name } });
    }).catch(() => { if (!gone) render(main, html`<section class="explore"><p class="flash">This set could not be loaded — <a href="/?all">show everything</a>.</p></section>`); });
    return () => { gone = true; cleanup?.(); };
  }
  // an account's own saved view (/?mine=<id>, API 227): its selection with its name and description; a view of a set
  // (265) shows the set's entries as they are now, with the view's window and layers
  const mine = params.get('mine');
  if (mine) {
    let gone = false;
    let cleanup: (() => void) | undefined;
    render(main, html`<section class="explore"><p class="muted small">Loading…</p></section>`);
    getMyViews().then(async (list) => {
      if (gone) return;
      const v = list?.find((x) => x.id === mine);
      if (!v) { render(main, html`<section class="explore"><p class="flash">${list ? 'This view is not among your saved views.' : 'Log in to open your saved views.'} <a href="/?all">Show everything</a></p></section>`); return; }
      const ofSet = v.set_id ? await getSet({ own: v.set_id }).catch(() => null) : null;
      if (gone) return;
      const q = ofSet ? withSet(new URLSearchParams(v.query), ofSet.items) : new URLSearchParams(v.query);
      const intro = ofSet ? `${v.description_html ?? ''}${setIntro({ ...ofSet.set, description_html: null }, ofSet.items, `/sets/${v.set_id}`)}` : v.description_html;
      cleanup = start(main, q, { views: [], view: { slug: '', title: v.name, intro_html: intro, query: q.toString() }, home: false, mine: v,
        set: ofSet ? { id: v.set_id!, code: null, name: ofSet.set.name } : undefined });
    }).catch(() => { if (!gone) render(main, html`<section class="explore"><p class="flash">Your views could not be loaded.</p></section>`); });
    return () => { gone = true; cleanup?.(); };
  }
  const slug = params.get('featured');
  if ([...params.keys()].length && slug === null) return start(main, params, null);
  // the home page and /?featured=…: the curated views first; without any (or without the API) everything, as before
  let gone = false;
  let cleanup: (() => void) | undefined;
  render(main, html`<section class="explore"><p class="muted small">Loading…</p></section>`);
  getFeatured().catch(() => [] as FeaturedView[]).then((views) => {
    if (gone) return;
    const view = views.find((v) => v.slug === slug) ?? views[0];
    cleanup = view ? start(main, new URLSearchParams(view.query), { views, view, home: slug === null }) : start(main, new URLSearchParams(), null, slug === null);
  });
  return () => {
    gone = true;
    cleanup?.();
  };
}

/** A curated view's picture: its first artwork's (else its first artist's), all in one request to the previews. */
let featuredPics: Promise<Record<string, string>> | null = null;
function featuredPictures(el: HTMLElement, views: FeaturedView[]) {
  const refOf = (v: FeaturedView) => {
    const q = new URLSearchParams(v.query);
    const first = (k: string) => (q.get(k) ?? '').split(',').map((x) => x.trim()).find((x) => x && x !== 'none' && x !== 'by-artists');
    const a = first('artworks');
    return a ? `artwork/${a}` : first('artists') ? `artist/${first('artists')!}` : null;
  };
  const refs = new Map(views.map((v) => [v.slug, refOf(v)]));
  featuredPics ??= getPreviews([...new Set([...refs.values()].filter((r): r is string => !!r))].slice(0, 100))
    .then((data) => Object.fromEntries(Object.entries(data).flatMap(([k, h]) => (h.image_url ? [[k, h.image_url]] : []))))
    .catch(() => ({}));
  void featuredPics.then((pics) => {
    el.querySelectorAll<HTMLElement>('.featured-card').forEach((card) => {
      const url = pics[refs.get(card.dataset.view!) ?? ''];
      const box = card.querySelector<HTMLElement>('.featured-pic');
      if (url && box && !box.firstChild) { const img = document.createElement('img'); img.src = thumb(url, 250); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; box.append(img); }
    });
  });
}

/** `home`: shown at a plain / — offers the reader's last own view. */
function start(main: HTMLElement, params: URLSearchParams, curated: Curated | null, home = curated?.home ?? false) {
  let sel: Selection = parseSelection(params);
  let win: Window = readWindow(params);

  render(main, html`<section class="explore">
    <div class="intro">
      <h1>Art history on a map and a timeline</h1>
      <p>Where artists were born, lived and travelled, where their works were made and where they are now. Choose what to show, then pick a time window on the timeline to see who was where.</p>
    </div>
    <nav class="featured" id="featured" aria-label="Curated views" hidden></nav>
    <div class="featured-intro" id="featured-intro" hidden></div>
    <div class="my-views" id="my-views" hidden></div>
    <p class="restored" id="restored" hidden></p>
    <p class="around-note" id="around-note" hidden></p>
    <div id="pickers" class="pickers-wrap"><p class="muted small">Loading entries…</p></div>
    <div class="view-chips" id="chips" hidden></div>
    <div class="map-wrap">
      <div class="map" id="map"></div>
      <div class="legend" id="legend"></div>
      <div class="layer-toggles">
        <span class="sites-toggle" id="sites-toggle" hidden></span>
        <span class="sites-toggle" id="events-toggle" hidden></span>
      </div>
    </div>
    <p class="map-status muted" id="map-status"></p>
    <section class="encounters" id="encounters" hidden aria-live="polite"></section>
    <div id="timeline"></div>
  </section>`);
  // a link to an entry anywhere on the page (the view's text, map popups, the lists under the map) opens in a new tab,
  // so the map stays as it is (owner 2026-11-04); stay in the tab: the picker names (a click ticks them; Ctrl+click
  // opens), the view switches and "explore everything" (/?…), and the site's own menu (outside this section)
  linksInNewTab(main.querySelector('.explore')!, '.explore a:not(.pick-link)', (h) => h === '/' || h.startsWith('/?') || h.startsWith('?'));

  // around an entry (/?focus=… resolved, see focusQuery): say so, and offer the linked works left out
  const around = params.get('around');
  if (around) {
    const [aPlural, ...aRest] = around.split('/');
    const aSlug = aRest.join('/');
    const more = Number(params.get('more_works')) || 0;
    const noteEl = main.querySelector<HTMLElement>('#around-note')!;
    getGraph(aPlural as Plural, aSlug, 1).then((graph) => {
      const root = graph.nodes.find((n) => n.depth === 0);
      const linked = graph.nodes.filter((n) => n.depth === 1).length;
      noteEl.hidden = false;
      render(noteEl, html`Showing <a href="/${aPlural}/${encodeURIComponent(aSlug)}">${root?.name ?? aSlug}</a> and the ${String(linked)} ${linked === 1 ? 'entry' : 'entries'} linked to it.
        ${more ? html` <button type="button" class="link more-works">+ ${String(more)} linked works: show them</button>` : ''}`);
      noteEl.querySelector('.more-works')?.addEventListener('click', () => {
        const p = new URLSearchParams(location.search);
        const works = graph.nodes.filter((n) => n.depth <= 1 && n.type === 'artwork').map((n) => n.slug);
        p.set('artworks', works.join(','));
        p.delete('more_works');
        navigate(`/?${p}`, { replace: true });
      });
    }).catch(() => { /* the note is a help, the map works without it */ });
  }

  const map = createMap(main.querySelector<HTMLElement>('#map')!);
  const status = main.querySelector<HTMLElement>('#map-status')!;
  const legend = main.querySelector<HTMLElement>('#legend')!;
  const encountersEl = main.querySelector<HTMLElement>('#encounters')!;

  // ---- layers: museums and sites, events (their own pickers; "auto" by default — see the top) ----------------------
  // museums and sites with their own location (institutions; buildings, which follow the artwork picker)
  const sitesKey = main.querySelector<HTMLElement>('#sites-toggle')!;
  const eventsKey = main.querySelector<HTMLElement>('#events-toggle')!;
  let sites: SitesMap | null = null;
  let events: EventsMap | null = null;
  let venues = new Set<string>(); // institutions at the stops the map shows (the exact venue of a stay)
  const useVenues = (refs: ({ slug: string } | null | undefined)[]) => { venues = new Set(refs.flatMap((r) => (r ? [r.slug] : []))); };
  const spanText = (w: NonNullable<Window>) => (w.from === w.to ? String(w.from) : `${w.from}–${w.to}`);

  /**
   * The lives the chosen entries span: artists' and people's lives (or their active years), movements' periods,
   * works' making — not polities (centuries) and not the works' time until today (owner 2026-11-23: an event outside
   * every life chosen matters only when it touched something chosen).
   */
  function selectionLives(): { from: number; to: number }[] {
    return entityRows().filter((r) => r.group !== 'Polities').flatMap((r) => {
      const from = r.from?.from_year;
      // no death date: living if born within the last 100 years (as the Quality check has it), else a life of 90 years
      const to = r.group === 'Artworks' ? (r.from?.to_year ?? from)
        : r.to ? (r.to.to_year ?? r.to.from_year)
        : from != null && from < THIS_YEAR - 100 ? from + 90 : THIS_YEAR;
      return from != null && to != null ? [{ from, to }] : [];
    });
  }
  /**
   * "auto" for events: linked to something chosen (it concerns them, they took part, a work depicts it, a provenance
   * step happened in it; museums: those linked to what the map shows) or within a chosen life. Every event before the
   * lists are in.
   */
  function eventMatcher(): (f: EventsMap['features'][number]) => boolean {
    if (!lists) return () => true;
    const lives = selectionLives();
    const museums = linkedMuseums();
    const touched = (ref: string) => {
      const [type, slug] = ref.split('/') as [EntityType, string];
      if (type === 'institution') return museums.has(slug);
      return isGroup(type) && includes(sel, type, slug, artistsOf);
    };
    return (f) => (f.properties.linked ?? []).some(touched) || lives.some((l) => overlaps(f.properties.period, l));
  }
  /** Museums linked to what the map shows: holders (now and before) of the works included, venues of the stays. */
  function linkedMuseums() {
    const linked = new Set(venues);
    for (const a of lists?.artworks ?? []) {
      if (!a.holders || !includes(sel, 'artwork', a.slug, artistsOf)) continue;
      for (const h of [...a.holders.now, ...a.holders.before]) linked.add(h.slug);
    }
    return linked;
  }
  const existed = (f: SitesMap['features'][number]) => !win || yearsMeet(f.properties.from_year, f.properties.to_year, win);
  function shownSites() {
    if (!sites) return [];
    const linked = linkedMuseums();
    return sites.features.filter((f) => existed(f) && (f.properties.type === 'artwork'
      ? includes(sel, 'artwork', f.properties.slug, artistsOf)
      : layerIncludes(sel, 'institution', f.properties.slug, (slug) => linked.has(slug))));
  }
  /** Events in the window (if one is set) that are picked — "auto": those that matter to what is chosen (eventMatcher). */
  function eventShown(f: EventsMap['features'][number], matters: (f: EventsMap['features'][number]) => boolean) {
    if (win && !overlaps(f.properties.period, win)) return false;
    return layerIncludes(sel, 'event', f.properties.slug, () => matters(f));
  }
  /** What "auto" picks in the pickers, so their ticks and counts show it. */
  function autoPicks() {
    const linked = linkedMuseums();
    const matters = eventMatcher();
    return {
      institution: new Set((sites?.features ?? []).filter((f) => f.properties.type === 'institution' && existed(f) && linked.has(f.properties.slug)).map((f) => f.properties.slug)),
      event: new Set((events?.features ?? []).filter((f) => (!win || overlaps(f.properties.period, win)) && matters(f)).map((f) => f.properties.slug)),
    };
  }
  let autoNow = { institution: new Set<string>(), event: new Set<string>() }; // drawLayers() fills it

  function drawLayers() {
    autoNow = autoPicks();
    pickers?.refresh();
    if (sites?.features.length) {
      const shown = shownSites();
      showSites(map, { ...sites, features: shown }, true);
      sitesKey.hidden = false;
      sitesKey.innerHTML = html`<i class="dot" style="background:${COLORS.site}"></i> Museums and sites (${String(shown.length)}${win ? ` that existed in ${spanText(win)}` : ''})`.value;
    }
    if (events?.features.length) {
      const matters = eventMatcher();
      const shown = events.features.filter((f) => eventShown(f, matters));
      showEvents(map, { ...events, features: shown }, { visible: true, window: null });
      eventsKey.hidden = false;
      const range = win ? ` in ${spanText(win)}` : '';
      eventsKey.innerHTML = html`<i class="dot" style="background:${COLORS.event}"></i> Events (${String(shown.length)}${range})`.value;
    }
  }
  getSites().then((fc) => {
    if (!main.contains(sitesKey)) return;
    sites = fc;
    drawLayers();
  }).catch(() => { /* optional layer */ });
  getEventsMap().then((fc) => {
    if (!main.contains(eventsKey)) return;
    events = fc;
    drawLayers();
    drawTimeline();
  }).catch(() => { /* optional layer */ });

  // ---- curated views: a switcher (links: each view has its address), the shown one's intro; "Explore everything" ----
  const featuredEl = main.querySelector<HTMLElement>('#featured')!;
  const featuredIntro = main.querySelector<HTMLElement>('#featured-intro')!;
  let own = !curated; // the picks or the window were changed: the view is the reader's own now
  function drawFeatured() {
    if (!curated) return;
    featuredEl.hidden = !curated.views.length && !curated.mine;
    const at = (v: FeaturedView) => (v === curated.views[0] ? '/' : `/?featured=${encodeURIComponent(v.slug)}`);
    // one row of cards with a picture each, swiped sideways (2026-12-28; was chips over several lines)
    render(featuredEl, html`<div class="featured-row">${curated.views.map((v) => html`<a class="chip featured-card${!own && v === curated.view ? ' on' : ''}" href="${at(v)}" data-view="${v.slug}"${!own && v === curated.view ? html` aria-current="page"` : ''}><span class="featured-pic" aria-hidden="true"></span><span class="featured-title">${v.title}</span></a>`)}
      <a class="featured-all" href="/?all">Explore everything →</a></div>`);
    featuredPictures(featuredEl, curated.views);
    featuredEl.querySelector('.featured-card.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    featuredIntro.hidden = own;
    if (own) return;
    render(featuredIntro, html`<h2>${curated.view.title}</h2>${curated.view.intro_html ? html`<div class="prose">${trusted(curated.view.intro_html)}</div>` : ''}`);
    // its [[links]]: the same previews as in an entry's text (the API sends the intro without them)
    const refs = [...new Set([...featuredIntro.querySelectorAll<HTMLAnchorElement>('a.entry-link:not(.missing)')].map((a) => a.dataset.entry!).filter(Boolean))];
    wireTextLinks(featuredIntro, undefined); // missing entries → plain text at once
    if (refs.length) getPreviews(refs).then((entries) => {
      if (own) return;
      wireTextLinks(featuredIntro, undefined, undefined, entries);
      // a link hovered before the previews came: open it now (a further pointerenter would only come on the next hover)
      featuredIntro.querySelector('a.entry-link:hover')?.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    }).catch(() => { /* plain links */ });
  }
  drawFeatured();

  // ---- the account's own views (API 227): open one, save the current selection, update or edit the one shown ----------
  const myEl = main.querySelector<HTMLElement>('#my-views')!;
  let myViews: MyView[] = [];
  /** the start map's query as it is now (what persist() writes to the address) */
  const queryNow = () => {
    const p = new URLSearchParams();
    writeSelection(sel, p);
    if (win) { p.set('from', String(win.from)); p.set('to', String(win.to)); }
    return p.toString();
  };
  /** The entries the selection names (owner 2026-12-09: a view → a study set): every picker's and layer's chosen ones,
   *  artworks "by the chosen artists" resolved; a picker showing everything gives none (a set of every work is no set). */
  const selectedEntries = (): EntryRef[] => {
    const out: EntryRef[] = [];
    for (const k of [...GROUPS, ...LAYERS]) {
      const p = sel[k];
      if (p.mode === 'some') out.push(...p.slugs.map((slug) => ({ type: k as EntityType, slug })));
    }
    if (sel.artwork.mode === 'by-artists' && lists) {
      for (const a of lists.artworks) if (includes(sel, 'artwork', a.slug, artistsOf)) out.push({ type: 'artwork', slug: a.slug });
    }
    return out;
  };
  function drawMine(note = '') {
    myEl.hidden = false;
    const shown = curated?.mine;
    const ofSet = curated?.set;
    render(myEl, html`<span class="muted small">Your views</span>
      ${myViews.map((v) => html`<a class="chip${shown && v.id === shown.id && !own ? ' on' : ''}" href="/?mine=${v.id}">${v.name}</a>`)}
      <button type="button" class="link-button my-save">${shown && own ? `Save as a new view…` : 'Save this view…'}</button>
      ${shown && own ? html`<button type="button" class="link-button my-update">Update “${shown.name}” with this selection</button>` : ''}
      ${shown ? html`<button type="button" class="link-button my-edit">Edit “${shown.name}”…</button> <button type="button" class="link-button muted my-delete">Delete</button>` : ''}
      ${ofSet && !own ? html`<a class="link-button" href="${ofSet.id ? `/sets/${ofSet.id}` : `/sets/s/${ofSet.code}`}">Study set “${ofSet.name}” →</a>`
        : html`<button type="button" class="link-button my-set" title="A new study set with the entries this view names — the view stays linked to it">Make a study set of it…</button>`}
      <span class="small my-msg" role="status">${note}</span>
      <form class="my-set-form" hidden><label>Name of the set <input name="name" maxlength="120" required></label>
        <span class="muted small">with <span class="my-set-count"></span>${shown && !own ? html` — “${shown.name}” stays linked to it` : ''}</span>
        <button type="submit">Make the set</button> <button type="button" class="secondary my-set-cancel">Cancel</button></form>
      <form class="my-form" hidden><label>Name <input name="name" maxlength="120" required></label>
        <label class="my-desc"><span>Description</span><textarea name="description" rows="5" maxlength="10000" placeholder="What this view shows, what to look at …"></textarea></label>
        <button type="submit">Save</button> <button type="button" class="secondary my-cancel">Cancel</button></form>`);
    const form = myEl.querySelector<HTMLFormElement>('.my-form')!;
    const nameIn = form.querySelector<HTMLInputElement>('input[name=name]')!;
    const area = form.querySelector<HTMLTextAreaElement>('textarea')!;
    let editing: MyView | null = null;
    const open = (v: MyView | null) => {
      editing = v;
      nameIn.value = v?.name ?? '';
      area.value = v?.description ?? '';
      area.dispatchEvent(new Event('md-set'));   // the editor shows it too, once it exists
      form.hidden = false;
      if (!form.querySelector('.md-editor')) void import('../md-editor').then((m) => { if (!form.querySelector('.md-editor')) m.markdownEditor(area, previewDescription); });
      nameIn.focus();
    };
    const msg = myEl.querySelector<HTMLElement>('.my-msg')!;
    const setForm = myEl.querySelector<HTMLFormElement>('.my-set-form')!;
    const setName = setForm.querySelector<HTMLInputElement>('input[name=name]')!;
    setForm.querySelector('.my-set-cancel')!.addEventListener('click', () => { setForm.hidden = true; });
    setForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const entries = selectedEntries();
      const description = shown && !own ? shown.description ?? '' : '';
      msg.textContent = 'Making the set…';
      createSetWith(setName.value.trim(), listOf(entries), description)
        .then(async (r) => {
          const id = r?.set?.id;
          if (!id) return;
          if (shown && !own) await updateMyView(shown.id, { set_id: id });   // the view now shows the set
          setForm.hidden = true;
          render(msg, html`Made the study set <a href="/sets/${id}">${r!.set.name}</a> with ${plural(r!.added?.count ?? entries.length, 'entry', 'entries')}${
            r!.added?.unknown ? ` (${r!.added.unknown} not found)` : ''}.`);
        })
        .catch((err: Error) => { msg.textContent = err.message; });
    });
    myEl.querySelector('.my-save')?.addEventListener('click', () => open(null));
    // a view → a study set: its entries now; an own view shown unchanged is linked to the new set (265)
    myEl.querySelector('.my-set')?.addEventListener('click', () => {
      const entries = selectedEntries();
      if (!entries.length) { msg.textContent = 'Pick entries first: the pickers show everything, and a set of everything is no set.'; return; }
      const name = shown && !own ? shown.name : curated?.view.title && !own ? curated.view.title : '';
      setForm.hidden = false;
      setName.value = name;
      setForm.querySelector('.my-set-count')!.textContent = plural(entries.length, 'entry', 'entries');
      setName.focus();
    });
    myEl.querySelector('.my-edit')?.addEventListener('click', () => open(shown!));
    myEl.querySelector('.my-cancel')?.addEventListener('click', () => { form.hidden = true; });
    myEl.querySelector('.my-update')?.addEventListener('click', () => {
      updateMyView(shown!.id, { query: queryNow() }).then((v) => { if (v) location.assign(`/?mine=${v.id}`); }).catch((err: Error) => { msg.textContent = err.message; });
    });
    myEl.querySelector('.my-delete')?.addEventListener('click', async () => {
      if (!(await ask(`Delete your view “${shown!.name}”? The entries stay; only the saved selection and its text go.`, { title: 'Delete this view?', ok: 'Delete', danger: true }))) return;
      deleteMyView(shown!.id).then(() => location.assign('/?all')).catch((err: Error) => { msg.textContent = err.message; });
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const description = (form.querySelector<HTMLTextAreaElement>('textarea[name=description]') ?? area).value;
      const save = editing ? updateMyView(editing.id, { name: nameIn.value, description })
        : saveMyView({ name: nameIn.value, description, query: queryNow(), set_id: ofSet?.id && !own ? ofSet.id : undefined });
      save.then((v) => { if (v) location.assign(`/?mine=${v.id}`); }).catch((err: Error) => { msg.textContent = err.message; });
    });
  }
  account().then((who) => {
    if (!who || !main.contains(myEl)) return;
    getMyViews().then((list) => { myViews = list ?? []; drawMine(); }).catch(() => drawMine());
  }).catch(() => {});

  // the reader's last own view, one click away from the home page (no longer restored by itself)
  const restoredEl = main.querySelector<HTMLElement>('#restored')!;
  const last = home ? remembered() : null;
  if (last && [...last.keys()].some((k) => k !== 'all')) {
    const w = readWindow(last);
    const parts = [w ? `time window ${w.from === w.to ? w.from : `${w.from}–${w.to}`}` : '', [...last.keys()].some((k) => !['from', 'to', 'all'].includes(k)) ? 'your selection' : '']
      .filter(Boolean).join(' and ');
    render(restoredEl, html`<a href="/?${last.toString()}">Continue where you left off</a>${parts ? ` (${parts})` : ''}`);
    restoredEl.hidden = false;
  }

  // ---- crossed paths: entries at the same place at the same time, listed under the map ----
  const SHOW_FIRST = 6;
  let crossed: Encounter[] = [];
  let crossedCoords: (slug: string) => [number, number] | undefined = () => undefined;
  // a hundred more at a time (2026-12-30): every entry crosses paths 11,000 times — all at once was 9.5 MB of HTML
  const SHOW_MORE = 100;
  let crossedShown = SHOW_FIRST;
  // they need each artwork's artists (a work with its own artist is no encounter): held back until the lists are in
  let artistsKnown = false;
  let pendingCrossings: Parameters<typeof crossings> | null = null;
  function crossings(stays: Stay[], coords: (slug: string) => [number, number] | undefined) {
    if (!artistsKnown) {
      pendingCrossings = [stays, coords];
      return;
    }
    crossed = findEncounters(stays, { artistsOf, window: win });
    crossedCoords = coords;
    showEncounters(map, crossed, coords);
    drawCrossings();
  }
  function drawCrossings() {
    encountersEl.hidden = !crossed.length;
    if (!crossed.length) return;
    const shown = crossed.slice(0, crossedShown);
    render(encountersEl, html`<h2>Crossed paths <span class="muted small">at the same place at the same time, marked with a yellow halo on the map${win ? ` · ${win.from === win.to ? win.from : `${win.from}–${win.to}`}` : ''}</span></h2>
      <ul class="encounters-list">${shown.map((e, i) => encounterLine(e, { actions: html`<div class="encounter-actions">
        <button type="button" class="link-button" data-encounter="${String(i)}">show on the map</button>
        <a href="${compareUrl(e)}">only these two →</a></div>` }))}</ul>
      ${crossed.length > shown.length ? html`<button type="button" class="link-button" data-crossed-more>${crossed.length - shown.length <= SHOW_MORE ? `show all ${crossed.length}` : `show ${SHOW_MORE} more`}</button>
        <span class="muted small">${shown.length.toLocaleString('en-GB')} of ${crossed.length.toLocaleString('en-GB')}</span>` : ''}
      ${shown.length > SHOW_FIRST ? html` <button type="button" class="link-button" data-crossed-fewer>show fewer</button>` : ''}`);
  }
  encountersEl.addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    if (b.dataset.crossedMore !== undefined || b.dataset.crossedFewer !== undefined) {
      crossedShown = b.dataset.crossedMore !== undefined ? crossedShown + SHOW_MORE : SHOW_FIRST;
      return drawCrossings();
    }
    const e = crossed[Number(b.dataset.encounter)];
    if (e) {
      focusEncounter(map, e, crossedCoords);
      main.querySelector('#map')!.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    }
  });
  const timelineEl = main.querySelector<HTMLElement>('#timeline')!;
  const pickersEl = main.querySelector<HTMLElement>('#pickers')!;

  const colorOf = (() => {
    let index = new Map<string, string>();
    return {
      reset() {
        index = new Map(chosen(sel).map((c, i) => [`${c.type}/${c.slug}`, PALETTE[i % PALETTE.length]]));
      },
      get: (type: EntityType, slug: string) => index.get(`${type}/${slug}`) ?? routeColors.get(`${type}/${slug}`),
    };
  })();
  colorOf.reset();

  // ---- routes on the start map / in a time window: one colour each, named in the legend ----
  let routeColors = new Map<string, string>();
  const LEGEND_FIRST = 12;
  let legendAll = false;
  let lastRoutes: RouteInfo[] = [];
  /** Keeps the colours and redraws the timeline when they changed (its bars use the same colours). */
  function useRoutes(info: RouteInfo[]) {
    lastRoutes = info;
    const next = new Map(info.map((i) => [i.key, i.color]));
    const changed = next.size !== routeColors.size || [...next].some(([k, c]) => routeColors.get(k) !== c);
    routeColors = next;
    if (changed) timeline?.redraw(); // repaint only: a rebuild would wipe years being typed
  }
  const routeLegend = () => {
    const shown = legendAll ? lastRoutes : lastRoutes.slice(0, LEGEND_FIRST);
    return html`${shown.map((r) => html`<span class="route-key" data-route="${r.key}" tabindex="0" title="Highlight ${r.name}'s route"><i class="line" style="background:${r.color}"></i>${r.name}</span>`)}
      ${lastRoutes.length > LEGEND_FIRST ? html`<button type="button" class="link-button" data-legend-all>${legendAll ? 'fewer' : `+ ${lastRoutes.length - LEGEND_FIRST} more`}</button>` : ''}`;
  };
  // hover or focus a name: its route stands out; click: stays highlighted until clicked again
  let pinned: string | null = null;
  const routeKeyOf = (ev: Event) => (ev.target as Element).closest<HTMLElement>('[data-route]')?.dataset.route ?? null;
  const showRoute = (key: string | null) => {
    highlightRoute(map, key ? [key] : pinned ? [pinned] : []);
    legend.querySelectorAll<HTMLElement>('[data-route]').forEach((el) => el.classList.toggle('on', el.dataset.route === (key ?? pinned)));
  };
  legend.addEventListener('mouseover', (ev) => { const k = routeKeyOf(ev); if (k) showRoute(k); });
  legend.addEventListener('mouseout', (ev) => { if (routeKeyOf(ev)) showRoute(null); });
  legend.addEventListener('focusin', (ev) => { const k = routeKeyOf(ev); if (k) showRoute(k); });
  legend.addEventListener('click', (ev) => {
    if ((ev.target as Element).closest('[data-legend-all]')) {
      legendAll = !legendAll;
      return redrawLegend();
    }
    const k = routeKeyOf(ev);
    if (!k) return;
    pinned = pinned === k ? null : k;
    showRoute(null);
  });
  let redrawLegend = () => {};

  // ---- the time window, above the map: on a phone the timeline that set it is far below; ✕ clears it ----
  // (the picks are named by the pickers' own buttons right above)
  const chipsEl = main.querySelector<HTMLElement>('#chips')!;
  function drawChips() {
    chipsEl.hidden = !win;
    if (!win) return;
    const span = win.from === win.to ? String(win.from) : `${win.from}–${win.to}`;
    render(chipsEl, html`<button type="button" class="chip" title="Show all times again" aria-label="Remove the time window ${span}">Time window ${span} <span aria-hidden="true">✕</span></button>`);
  }
  chipsEl.addEventListener('click', (ev) => {
    if (!(ev.target as Element).closest('.chip')) return;
    if (timeline) return timeline.setWindow(null); // reports back through onWindow
    win = null;
    persist();
    updateMap();
  });

  function persist() {
    drawChips();
    if (!own) {
      own = true;
      drawFeatured();
      if (!myEl.hidden) drawMine();
    }
    const p = new URLSearchParams();
    writeSelection(sel, p);
    if (win) {
      p.set('from', String(win.from));
      p.set('to', String(win.to));
    }
    if (![...p.keys()].length) p.set('all', ''); // a plain / is the home page
    replaceQuery(p);
    try {
      localStorage.setItem(STORAGE_KEY, p.toString());
    } catch {
      /* private mode: the URL still has it */
    }
  }

  // ---- map -----------------------------------------------------------------------------------------

  let request = 0; // a slower, older response must not overwrite a newer one
  async function updateMap() {
    const mine = ++request;
    const stale = () => mine !== request;
    status.textContent = 'Loading…';
    try {
      if (win) await presence(win, stale);
      else if (chosen(sel).length) await routes(stale);
      else await overview(stale);
    } catch (err) {
      if (!stale()) showError(status, err);
    }
    if (!stale()) drawLayers(); // the overlays were re-added: museums and events back on top, filtered by the window
    if (!stale()) void drawClusters();
  }

  // zoomed out without single picks: numbered bubbles of nearby places (API 091) instead of every dot — they count
  // every stay, not the selection, so not when entries are chosen; refetched per (rounded) zoom and window
  let clusterRequest = 0;
  async function drawClusters() {
    const mine = ++clusterRequest;
    const zoom = Math.round(map.getZoom());
    if (zoom >= CLUSTER_BELOW || chosen(sel).length) return showClusters(map, null);
    try {
      const fc = await getClusters(zoom, win);
      if (mine === clusterRequest) showClusters(map, fc);
    } catch {
      if (mine === clusterRequest) showClusters(map, null); // the dots stay
    }
  }
  map.on('zoomend', () => void drawClusters());

  /**
   * The artworks among the rows with a placed provenance step ("artwork/slug" → provenance): drawn in its order instead
   * of a route by date, as on their own page — all in one request (API /v1/map/provenances; cached).
   */
  async function provenancesOf(rows: { entity: { type: EntityType; slug: string } }[]) {
    const artworks = [...new Set(rows.filter((r) => r.entity.type === 'artwork').map((r) => r.entity.slug))].sort();
    const all = artworks.length ? await getProvenances(artworks).catch(() => ({} as Awaited<ReturnType<typeof getProvenances>>)) : {};
    // as placedProvenance(): only one with a placed step replaces the route
    return new Map(Object.entries(all).flatMap(([slug, prov]) =>
      prov.features.some((f) => f.properties.layer === 'provenance_stop') ? [[`artwork/${slug}`, prov] as const] : []));
  }
  const PROVENANCE_KEY = 'artworks: their provenance in its order (dashed: handover not documented, dotted: implied)';
  let knownProvenances = new Map<string, ProvenanceMap>();  // the overview's last provenances (artwork/slug → map)

  // Start map without single picks or a time window: every place plus the routes of everything selected, from all
  // dated presence links (one request; /v1/map/presence fails below year -4713, PostgreSQL's oldest date).
  const ALL_TIME = { from: -3000, to: new Date().getFullYear() + 1 };
  async function overview(stale: () => boolean) {
    const types = (['artist', 'person', 'artwork'] as const).filter((t) => sel[t].mode !== 'none');
    const [places, all] = await Promise.all([
      getPlacesMap(),
      types.length ? getPresence(ALL_TIME.from, ALL_TIME.to, [...types]) : Promise.resolve({ type: 'FeatureCollection', features: [] } as PresenceMap),
    ]);
    if (stale()) return;
    const rows = all.features.filter((f) => includes(sel, f.properties.entity.type, f.properties.entity.slug, artistsOf))
      .map((f) => ({ ...f.properties, point: f.geometry.coordinates }));
    const where = new Map(places.features.map((f) => [f.properties.slug, f.geometry.coordinates] as const));
    // drawn at once with routes by date; the artworks' provenances (one request for all, the slowest part) replace
    // their routes when they come — the map is usable meanwhile
    const draw = (provenances: Map<string, ProvenanceMap>) => {
      useRoutes(showPlaces(map, places, rows, (slug) => where.get(slug), provenances));
      redrawLegend = () => render(legend, html`${routeLegend()}
        <span class="legend-key"><i class="dot" style="background:${COLORS.place}"></i> someone or something of the selection was there ·
          <i class="dot" style="background:${COLORS.association}"></i> associations only ·
          <i class="ring" style="border-color:${COLORS.place}"></i> country or region · lines = routes in date order${provenances.size ? `; ${PROVENANCE_KEY}` : ''}</span>`);
      redrawLegend();
    };
    // the provenances already in (an earlier run, or the cache) at once — a redraw must never put the routes by date back
    draw(knownProvenances);
    useVenues(rows.map((r) => r.institution));
    crossings(rows, (slug) => where.get(slug));
    pinned = null;
    const entries = new Set(rows.map((r) => `${r.entity.type}/${r.entity.slug}`)).size;
    status.textContent = rows.length
      ? `${entries} ${entries === 1 ? 'entry' : 'entries'} at ${new Set(rows.map((r) => r.place.slug)).size} places. Click a place to see what happened there; hover or click a route to follow it.`
      : 'Nothing in the selection has dated places yet.';
    const provenances = await provenancesOf(rows);
    if (!provenances.size) return;
    knownProvenances = provenances;
    if (stale()) return;
    draw(provenances);
  }

  async function routes(stale: () => boolean) {
    useRoutes([]);
    const picks = chosen(sel);
    const shown = picks.slice(0, MAX_ROUTES);
    const maps = await Promise.all(shown.map((c) =>
      getEntityMap(PLURAL[c.type] as Exclude<Plural, 'places'>, c.slug).catch(() => null)));
    if (stale()) return;
    const items: ColoredEntityMap[] = maps.flatMap((fc, i) =>
      fc ? [{ fc, color: colorOf.get(shown[i].type, shown[i].slug) ?? PALETTE[0], gone: gone(shown[i].type, shown[i].slug) }] : []);
    showSelection(map, items);
    const at = new Map<string, [number, number]>();
    const stays: Stay[] = items.flatMap((i) => i.fc.features.flatMap((f) => {
      if (f.geometry.type !== 'Point' || f.properties.layer !== 'presence') return [];
      const p = f.properties as StopProps;
      at.set(p.place.slug, f.geometry.coordinates as [number, number]);
      return [{ entity: i.fc.entity, place: p.place, label: p.label, period: p.period, note: p.note, institution: p.institution, artwork: p.artwork, point: f.geometry.coordinates as [number, number] }];
    }));
    useVenues(items.flatMap((i) => i.fc.features.map((f) => (f.properties as StopProps).institution)));
    crossings(stays, (slug) => at.get(slug));
    const withPlaces = items.filter((i) => i.fc.features.some((f) => f.geometry.type === 'Point') || placedProvenance(i.fc));
    // artworks with a placed provenance step look as on their own page: numbered holders in the chain's order
    const held = items.flatMap((i) => { const prov = placedProvenance(i.fc); return prov ? [{ i, prov }] : []; });
    render(legend, html`${items.map((i) => html`<span><i class="dot" style="background:${i.color}"></i>
        <a href="${href(i.fc.entity.type, i.fc.entity.slug)}">${i.fc.entity.name}</a></span>`)}
      <span class="legend-key">filled dot + line = was there, in date order · ring = association, not travel</span>
      ${held.length ? html`<span class="legend-key">numbers = an artwork's holders, in the provenance's order (not by date) ·
        line solid: handover documented, dashed: not documented, dotted: implied · hollow: probably</span>` : ''}
      ${held.filter(({ prov }) => prov.unplaced.length).map(({ i, prov }) => html`<div class="legend-note unplaced">
        <i class="dot" style="background:${i.color}"></i> ${i.fc.entity.name} — not on the map (place not recorded): ${unplacedSteps(prov)}</div>`)}`);
    const missing = items.length - withPlaces.length;
    status.textContent = [
      `${withPlaces.length} of ${picks.length} chosen entries on the map.`,
      missing > 0 ? `${missing} without places yet.` : '',
      picks.length > MAX_ROUTES ? `Only the first ${MAX_ROUTES} are drawn; pick a time window to see all.` : '',
    ].filter(Boolean).join(' ');
  }

  // In a time window the viewport stays put while the window is dragged along the timeline; the map fits the stops
  // when the picks change (a curated view opened, an artist added) — before, a window view kept whatever the last
  // view showed, and "Seized in Paris" opened on the whole world with Europe a thumbnail.
  let fittedPicks = '';
  function fitWindow(points: [number, number][], provenances: Map<string, ProvenanceMap>) {
    const picks = new URLSearchParams();
    writeSelection(sel, picks);
    const key = picks.toString();
    if (key === fittedPicks) return;
    const stops = [...provenances.values()].flatMap((p) => p.features.flatMap((f) => (f.geometry.type === 'Point' ? [f.geometry.coordinates as [number, number]] : [])));
    const coords = points.length ? points : stops;
    if (!coords.length) return;
    fittedPicks = key;
    fit(map, coords);
  }

  async function presence(w: NonNullable<Window>, stale: () => boolean) {
    const types = (['artist', 'person', 'artwork'] as const).filter((t) => sel[t].mode !== 'none');
    const span = w.from === w.to ? `${w.from}` : `${w.from}–${w.to}`;
    pinned = null;
    let provenances = new Map<string, ProvenanceMap>();
    redrawLegend = () => render(legend, html`${routeLegend()}
      <span class="legend-key"><i class="dot" style="background:${COLORS.presence}"></i> physically there in ${span} · lines = routes through the stops in ${span}, in date order${provenances.size
        ? `; ${PROVENANCE_KEY}, its steps dated in ${span}` : ''}</span>`);
    if (!types.length) {
      useRoutes(showPresence(map, { type: 'FeatureCollection', features: [] }));
      useVenues([]);
      redrawLegend();
      status.textContent = 'Artists, people and artworks are all hidden, so there is nothing to place on the map.';
      return;
    }
    const fc = await getPresence(w.from, w.to, [...types]);
    if (stale()) return;
    // the API filters by type; single picks are filtered here (backend wish: an `entities=` parameter)
    const features = fc.features.filter((f) => includes(sel, f.properties.entity.type, f.properties.entity.slug, artistsOf));
    // an artwork that was somewhere in the window: its provenance's steps dated in the window, in the chain's order
    const all = await provenancesOf(features.map((f) => f.properties));
    if (stale()) return;
    provenances = new Map([...all].map(([key, prov]) => [key, provenanceInWindow(prov, w)]));
    useRoutes(showPresence(map, { ...fc, features }, provenances));
    fitWindow(features.map((f) => f.geometry.coordinates as [number, number]), provenances);
    redrawLegend();
    const at = new Map(features.map((f) => [f.properties.place.slug, f.geometry.coordinates] as const));
    useVenues(features.map((f) => f.properties.institution));
    crossings(features.map((f) => ({ ...f.properties, point: f.geometry.coordinates })), (slug) => at.get(slug));
    const who = new Set(features.map((f) => `${f.properties.entity.type}/${f.properties.entity.slug}`));
    const where = new Set(features.map((f) => f.properties.place.slug));
    status.textContent = features.length
      ? `${who.size} ${who.size === 1 ? 'entry' : 'people and works'} at ${where.size} ${where.size === 1 ? 'place' : 'places'} in ${span}. Click a circle for details.`
      : `Nothing in the selection is dated in ${span}.`;
  }

  // ---- timeline + pickers (need the entry lists) ---------------------------------------------------

  // an artwork's artists (main creator and co-creators), for "works by the chosen artists" (known once the lists are loaded)
  const artists = new Map<string, string[]>();
  const artistsOf = (artwork: string) => artists.get(artwork);

  let timeline: ReturnType<typeof renderTimeline> | undefined;
  let lists: Awaited<ReturnType<typeof loadLists>> | undefined;
  // an artwork destroyed or lost (not partly destroyed): its map's end is the last known place, not "today"
  const fates = new Map<string, string>();
  const gone = (type: EntityType, slug: string) => type === 'artwork' && !!fates.get(slug) && fates.get(slug) !== 'partly_destroyed';

  // The whole lists only where they are needed (2026-12-30 — every view loaded all seven, ≈ 37 requests and 3 MB, and a
  // scraper loading the start map thousands of times a day made that the server's main load): a picker showing
  // everything or "by chosen artists" needs them, and so does choosing (a picker opened). Otherwise every use filters by
  // the selection, so the chosen entries' own rows give the same timeline, museums, events and crossed paths.
  const needsAll = (s: Selection) => GROUPS.some((g) => s[g].mode === 'all' || s[g].mode === 'by-artists');
  const chosenRefs = (s: Selection) =>
    [...GROUPS, ...LAYERS].flatMap((k) => { const p = s[k]; return p.mode === 'some' ? p.slugs.map((slug) => `${k}/${slug}`) : []; });
  let full = false;        // `lists` hold every entry (else only the chosen ones)
  let totals: Partial<Record<Plural, number>> = {};
  function loadLists(all: boolean) {
    const refs = all ? [] : chosenRefs(sel);
    if (all || refs.length > 300) {
      return Promise.all([
        listAll('artists'), listAll('artworks'), listAll('movements'), listAll('polities'), listAll('people'),
        listAll('institutions'), listAll('events'),
      ]).then(([artists, artworks, movements, polities, people, institutions, events]) => ({
        full: true, artists: artists.data, artworks: artworks.data, movements: movements.data, polities: polities.data, people: people.data,
        institutions: institutions.data, events: events.data,
      }));
    }
    return getRows(refs).then(({ data: d, totals: t }) => {
      totals = t;
      return {
        full: false, artists: d.artists ?? [], artworks: d.artworks ?? [], movements: d.movements ?? [], polities: d.polities ?? [],
        people: d.people ?? [], institutions: d.institutions ?? [], events: d.events ?? [],
      };
    });
  }
  /** The whole lists, once (a picker opened, or the selection now shows everything); then `open` that picker. */
  let loadingAll: Promise<void> | null = null;
  function loadAll(open?: Key) {
    loadingAll ??= loadLists(true).then(useLists).catch((err) => {
      loadingAll = null;
      showError(pickersEl, err);
    });
    void loadingAll.then(() => { if (open) pickers?.open(open); });
  }

  /** The chosen entries' rows on the timeline (and their span, for the events' "auto"). */
  function entityRows(): TimelineRow[] {
    if (!lists) return [];
    const keep = <T extends { slug: string }>(type: EntityType, items: T[]) => items.filter((i) => includes(sel, type, i.slug, artistsOf));
    // artworks: from their making until today (destroyed or lost: until the last known; we have only the making) —
    // the provenance runs on long after the artists' deaths. Rows only for works picked (all 100+ would bury the rest).
    const artworkRows = sel.artwork.mode === 'all' ? [] : keep('artwork', lists.artworks).filter((a) => a.created)
      .map((a) => ({ group: 'Artworks', label: a.title, href: href('artwork', a.slug), key: `artwork/${a.slug}`, from: a.created, to: gone('artwork', a.slug) ? a.created : TODAY, color: colorOf.get('artwork', a.slug) }));
    return [
      ...keep('polity', lists.polities).map((p) => ({ group: 'Polities', label: p.name, href: href('polity', p.slug), key: `polity/${p.slug}`, from: p.period, to: p.period, color: colorOf.get('polity', p.slug) })),
      ...keep('movement', lists.movements).map((m) => ({ group: 'Movements', label: m.name, href: href('movement', m.slug), key: `movement/${m.slug}`, from: m.period, to: m.period, color: colorOf.get('movement', m.slug) })),
      ...keep('artist', lists.artists).map((a) => ({ group: 'Artists', label: a.name, href: href('artist', a.slug), key: `artist/${a.slug}`, from: a.birth ?? a.active, to: a.birth || a.death ? a.death : a.active, color: colorOf.get('artist', a.slug) })),
      ...keep('person', lists.people).map((p) => ({ group: 'People', label: p.name, href: href('person', p.slug), key: `person/${p.slug}`, from: p.birth ?? p.active, to: p.birth || p.death ? p.death : p.active, color: colorOf.get('person', p.slug) })),
      ...artworkRows,
    ];
  }

  /** Built once; when the picks or the events layer change only its rows are replaced (zoom and typed years stay). */
  function drawTimeline() {
    if (!lists) return;
    // events as the picker has them — not the window: the timeline is where it is picked
    const matters = eventMatcher();
    const rows: TimelineRow[] = [
      ...entityRows(),
      ...(events ? events.features.filter((f) => f.properties.period && layerIncludes(sel, 'event', f.properties.slug, () => matters(f)))
        .map((f) => ({ group: 'Events', label: f.properties.name, href: href('event', f.properties.slug), from: f.properties.period, to: f.properties.period })) : []),
    ];
    if (timeline) return timeline.setRows(rows);
    timeline = renderTimeline(timelineEl, rows, {
      initialWindow: win,
      colorFor: (r) => (r.key ? routeColors.get(r.key) : undefined),
      onWindow: (w) => {
        win = w;
        persist();
        updateMap();
      },
    });
  }

  let pickers: ReturnType<typeof mountPickers> | undefined;
  /** Lists in (the chosen entries' rows or every entry): the works' artists and fates, the pickers, timeline, layers. */
  function useLists(l: Awaited<ReturnType<typeof loadLists>>) {
    if (!main.contains(timelineEl)) return;
    if (full && !l.full) return; // the whole lists came first
    lists = l;
    full = l.full;
    const partialOf = (plural: Plural, layer?: 'institution' | 'event') => (full ? undefined
      : { total: totals[plural] ?? 0, autoCount: layer ? () => autoNow[layer].size : undefined });
    l.artworks.forEach((a) => {
      artists.set(a.slug, creatorsOf(a).map((c) => c.slug));
      if (a.fate) fates.set(a.slug, a.fate);
    });
    const redraw = !win && chosen(sel).some((c) => gone(c.type, c.slug)); // drawn before the fates were known
    artistsReady();
    if (redraw && sel.artwork.mode !== 'by-artists') updateMap();
    const groups: PickerGroup[] = [
      { group: 'artist', plural: 'artists', label: 'Artists', entries: entries('artists', l.artists), partial: partialOf('artists') },
      { group: 'artwork', plural: 'artworks', label: 'Artworks', entries: entries('artworks', l.artworks), partial: partialOf('artworks') },
      { group: 'movement', plural: 'movements', label: 'Movements', entries: entries('movements', l.movements), partial: partialOf('movements') },
      { group: 'polity', plural: 'polities', label: 'Polities', entries: entries('polities', l.polities), partial: partialOf('polities') },
      { group: 'person', plural: 'people', label: 'People', entries: entries('people', l.people), partial: partialOf('people') },
      // only museums with a place of their own on the map (the sites layer); events with a position
      { group: 'institution', plural: 'institutions', label: 'Museums', autoLabel: 'the museums linked to what the map shows — holding or having held the works, or where the people stayed — and in a time window only those that existed then',
        entries: entries('institutions', l.institutions.filter((i) => !sites || sites.features.some((f) => f.properties.type === 'institution' && f.properties.slug === i.slug))),
        partial: partialOf('institutions', 'institution') },
      { group: 'event', plural: 'events', label: 'Events', autoLabel: 'the events that matter to what is chosen — linked to it (concerning it, taken part in, depicted, a step of a work’s provenance; the museums shown) or within the chosen artists’ and people’s lives, movements’ periods and works’ making — and in a time window only those then',
        entries: entries('events', l.events.filter((e) => !events || events.features.some((f) => f.properties.slug === e.slug))),
        partial: partialOf('events', 'event') },
    ];
    pickers?.destroy();
    pickers = mountPickers(pickersEl, groups, sel, (next) => {
      const entitiesChanged = GROUPS.some((g) => JSON.stringify(next[g]) !== JSON.stringify(sel[g]));
      sel = next;
      persist();
      if (!full && needsAll(sel)) loadAll(); // "Show everything" before a picker was opened
      drawTimeline();
      if (!entitiesChanged) return drawLayers(); // only museums or events: the map's routes stay
      colorOf.reset();
      updateMap();
    }, (layer, slug) => (layer === 'institution' || layer === 'event') && autoNow[layer].has(slug), (group) => loadAll(group));
    drawTimeline();
    drawLayers(); // the lists know the works' holders and the selection's span
  }
  loadLists(needsAll(sel))
    .then(useLists)
    .catch((err) => {
      showError(pickersEl, err);
      showError(timelineEl, err);
      artistsReady(); // crossed paths without the artists rather than none
    });

  /** The artworks' artists are known: "works by the chosen artists" can be drawn, crossed paths listed. */
  function artistsReady() {
    artistsKnown = true;
    if (sel.artwork.mode === 'by-artists') return updateMap(); // the map itself waited for them
    if (pendingCrossings) crossings(...pendingCrossings);
    pendingCrossings = null;
  }

  drawChips();
  // drawn at once, without waiting for the entry lists — unless the selection itself needs them
  if (sel.artwork.mode !== 'by-artists') updateMap();
  else status.textContent = 'Loading…';

  return () => {
    pickers?.destroy();
    timeline?.destroy();
    map.remove();
  };
}
