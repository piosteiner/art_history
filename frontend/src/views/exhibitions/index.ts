// Exhibition plans (backend 270, owner 2026-12-12): draw a floor of one or several rooms in metres, then hang the
// database's artworks at their real size in 3D, put sculpture on plinths and objects in vitrines, write room texts and
// labels, set windows, the light and the walls' colours. Logged-in accounts; shared like boards (private · link · public).
//   /exhibitions            the account's plans, a new one
//   /exhibitions/<id>       the editor: Plan (2D) | 3D, saved as it changes (with the version it started from)
//   /exhibitions/s/<code>   a shared plan, to look at and walk through
//   /exhibitions/shared     public plans
// A plan never changes the database's entries.
import {
  ApiError, copyExhibition, copySharedExhibition, createExhibition, deleteExhibition, exhibitionLiveUrl, getAccount, getEntity, getExhibition,
  getExhibitionEditors, getExhibitionInvite, getExhibitionLists, getPublicExhibitions, getSharedExhibition, inviteExhibition, joinExhibition,
  leaveExhibition, loginUrl, removeExhibitionEditor, saveExhibition, saveExhibitionBeacon, searchText, shareExhibition, type ExhibitionMeta,
  getBoard, getBoards, getPreviews, PLURAL, getSet, getSets, type SetRef, type StudyItem, uploadExhibitionUnderlay, removeExhibitionUnderlay, exhibitionUnderlayUrl,
} from '../../api';
import { ask, askText } from '../../dialog';
import { day, plural } from '../../format';
import { fold } from '../../fold';
import { autoWidth, html, ownImageUrl, ownThumb, render, thumb, type Html } from '../../html';
import type { Artwork, EntityType, TextHit } from '../../types';
import { boardEntries, toBoard, toSet, type Held } from '../../connect';
import { loggedOutPage } from '../account';
import { ownThumbsReady } from '../../account';
import '../boards.css';
import './exhibitions.css';
import { FLOOR_TOOLS, mountPlanEditor, newFloorItem, type PlanEditor, type Selection, type Tool } from './plan-editor';
import {
  besides, CENTRE_HEIGHT, CEILING_COLOR, defaultFrame, EMPTY, eraseWall, hangAll, type ToHang, NARROW, PASSAGE, FLOOR_COLOR, FRAME_NAME, frameOf, GAP, isWallItem, labelText, layoutVitrine, len,
  LIGHT, LUX, luxOf, metaOf, outerOf, preset, routePath, routeRooms, scatterVisitors, SENS_NAME, sensOf, sensOfItem, sizeOf, snap, standsFree,
  sunHours, turnOf, uid, exposure, lxh, inSunAt, OPEN, DAYS, lamps, LAMP, LAMP_DECAY, LUX_K, MAX_LAMPS, roomAt, roomHeight, roomTextDraft, sideRoom, bounds, ROOF, type DraftWork, PANEL_SIZE, panelText, WHO, whoOf, type Who, VISITOR_COLORS, WALL_COLOR, wallColour, wallHeight, worksOf,
  addLevel, levelAbove, worksAll, panelsAll, stairOf, heightToFit, inkOn, TEXT_SIZES, textFit, type FloorItem, checksAll, fitStairs, floorOfItem, GROUND, levelName, removeLevel, levelBelow, levelPlan, levels, mergeLevel,
  type EntryMeta, type FrameStyle, type Issue, type Item, type Outside, type Plan, type PlanEntry, type Sensitivity, type WallItem,
} from './plan';
import type { Hit, Scene3D } from './scene';
import { STAIR_HINT, STAIR_NAME, STAIR_STYLES, STAIR_WIDTH, stairShape, type StairStyle } from './stairs';
import { advance, applyOps, diff, openLive, snapOf, type LiveOp, type Peer, type Snap } from './live';

export interface ExhibitionsRoute { id: string | null; code: string | null; browse: boolean; join?: string }

const VIS_LABEL: Record<ExhibitionMeta['visibility'], string> = { private: 'Private', link: 'Anyone with the link', public: 'Public' };
const VIS_HELP: Record<ExhibitionMeta['visibility'], string> = {
  private: 'only you see it.',
  link: 'anyone with the link can look at it and walk through it (no account needed); it isn\'t listed anywhere. Only you change it.',
  public: 'anyone can look at it, and it is listed under Shared exhibitions. Only you change it.',
};
/** wall colours museums use: whites, greys, the classic reds, greens and blues */
/** lettering colours to pick from (besides "Automatic") */
const INKS = ['#1d1d1f', '#ffffff', '#3d3d3f', '#f4f2ee', '#7a2e2a', '#23395b', '#2f4a3a', '#c9a96e'];
const SWATCHES = ['#f4f2ee', '#ffffff', '#e4e0d8', '#c9c5bd', '#8c8a86', '#3d3d3f', '#7a2e2a', '#a33b2b', '#2f4a3a', '#5d7a64', '#23395b', '#4f6d8f', '#c9a96e', '#d8c3a5'];
const KIND_LABEL: Record<Item['kind'], string> = { work: 'a work', text: 'a text', label: 'a label', plinth: 'a plinth', vitrine: 'a vitrine', bench: 'a bench', barrier: 'a barrier', skylight: 'a skylight', light: 'a ceiling light', visitor: 'a visitor', stair: 'a stair' };
const shareUrl = (code: string) => `${location.origin}/exhibitions/s/${code}`;
/** a touch screen: the 3D view's hints speak of the stick and taps */
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

export function exhibitionsPage(main: HTMLElement, route: ExhibitionsRoute): () => void {
  const cleanups: (() => void)[] = [];
  if (route.join) joinPage(main, route.join);
  else if (route.code) shared(main, route.code, cleanups);
  else if (route.id) editor(main, route.id, cleanups);
  else if (route.browse) browse(main);
  else list(main);
  return () => cleanups.forEach((c) => c());
}

function loggedOut(main: HTMLElement) {
  loggedOutPage(main, 'boards-page', 'Exhibitions', html`<p>Plan an exhibition: draw the rooms in metres — walls, doors,
    windows, free-standing walls —, then hang artworks from the database at their real size in 3D, set sculpture on
    plinths, write room texts and labels, and walk through it. Log in to make plans; shared ones you can look at without
    an account (<a href="/exhibitions/shared">Shared exhibitions</a>).</p>`);
}

/** a list's small floor plan: the walls (from the list's `outline`), fitted into 96 × 64; empty plans get an empty frame */
function outlineSvg(o: [number, number, number, number][] | undefined): Html {
  const ws = (o ?? []).filter((w) => w.every((v) => Number.isFinite(v)));
  if (!ws.length) return html`<span class="xp-thumb xp-thumb-empty" aria-hidden="true"></span>`;
  const xs = ws.flatMap((w) => [w[0], w[2]]); const ys = ws.flatMap((w) => [w[1], w[3]]);
  const x0 = Math.min(...xs); const y0 = Math.min(...ys); const bw = Math.max(1, Math.max(...xs) - x0); const bh = Math.max(1, Math.max(...ys) - y0);
  const s = Math.min(84 / bw, 52 / bh); const ox = (96 - bw * s) / 2; const oy = (64 - bh * s) / 2;
  const f = (v: number) => v.toFixed(1);
  const d = ws.map((w) => `M${f(ox + (w[0] - x0) * s)} ${f(oy + (w[1] - y0) * s)}L${f(ox + (w[2] - x0) * s)} ${f(oy + (w[3] - y0) * s)}`).join('');
  return html`<svg class="xp-thumb" viewBox="0 0 96 64" width="96" height="64" aria-hidden="true"><path d="${d}"/></svg>`;
}

// ---- the account's plans ----------------------------------------------------------------------------------------
function list(main: HTMLElement, note = '') {
  document.title = 'Your exhibitions · Art History';
  getExhibitionLists().then((r) => {
    if (!r) return loggedOut(main);
    const xs = r.exhibitions; const editing = r.editing ?? [];
    render(main, html`<section class="page boards-page"><h1>Your exhibitions</h1>
      <p class="muted">Floor plans of your own: rooms drawn in metres, then the database's works hung at their real size
        in 3D, with room texts, labels, plinths and vitrines. Only you see a plan unless you share it.
        <a href="/exhibitions/shared">Shared exhibitions →</a></p>
      <form class="boards-new"><input name="title" placeholder="Name of a new exhibition — e.g. Hodler and Geneva" aria-label="Name of a new exhibition" maxlength="120" required>
        <button type="submit">Create</button></form>
      <p class="boards-msg small" role="status">${note}</p>
      ${xs.length ? html`<ul class="boards-list">${xs.map((x) => html`<li class="boards-item xp-listed">
        <a class="xp-thumb-link" href="/exhibitions/${x.id}" tabindex="-1">${outlineSvg(x.outline)}</a><a class="boards-name" href="/exhibitions/${x.id}">${x.title}</a>${x.visibility !== 'private' ? html` <span class="tag">${x.visibility === 'public' ? 'public' : 'link'}</span>` : ''}
        <span class="muted small">${plural(x.work_count, 'work')} · changed ${day(x.updated_at)}</span>
        <span class="boards-actions"><button type="button" class="link-button" data-copy="${x.id}">Copy</button>
          <button type="button" class="link-button" data-delete="${x.id}" data-title="${x.title}">Delete</button></span></li>`)}</ul>`
        : html`<p class="muted">No exhibitions yet.</p>`}
      ${editing.length ? html`<h2>Shared with you to edit</h2><ul class="boards-list">${editing.map((x) => html`<li class="boards-item xp-listed">
        <a class="xp-thumb-link" href="/exhibitions/${x.id}" tabindex="-1">${outlineSvg(x.outline)}</a><a class="boards-name" href="/exhibitions/${x.id}">${x.title}</a>
        <span class="muted small">${x.owner ? `by ${x.owner} · ` : ''}${plural(x.work_count, 'work')} · changed ${day(x.updated_at)}</span></li>`)}</ul>` : ''}
    </section>`);
    const msg = main.querySelector<HTMLElement>('.boards-msg')!;
    main.querySelector<HTMLFormElement>('.boards-new')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const t = (new FormData(e.target as HTMLFormElement).get('title') as string).trim();
      createExhibition(t).then((x) => { if (x) location.assign(`/exhibitions/${x.id}`); }).catch((err: Error) => { msg.textContent = err.message; });
    });
    main.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((b) => b.addEventListener('click', () => {
      copyExhibition(b.dataset.copy!).then(() => list(main, 'Copied.')).catch((err: Error) => { msg.textContent = err.message; });
    }));
    main.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((b) => b.addEventListener('click', () => {
      void ask(`Delete the exhibition “${b.dataset.title!}”? This can't be undone.`, { ok: 'Delete', danger: true }).then((yes) => {
        if (yes) deleteExhibition(b.dataset.delete!).then(() => list(main, 'Deleted.')).catch((err: Error) => { msg.textContent = err.message; });
      });
    }));
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Exhibitions</h1><p class="flash error">${err.message}</p></section>`));
}

function browse(main: HTMLElement) {
  document.title = 'Shared exhibitions · Art History';
  getPublicExhibitions().then((xs) => {
    render(main, html`<section class="page boards-page"><h1>Shared exhibitions</h1>
      <p class="muted">Exhibition plans their makers made public. <a href="/exhibitions">Your exhibitions →</a></p>
      ${xs.length ? html`<ul class="boards-list">${xs.map((x) => html`<li class="boards-item xp-listed">
        <a class="xp-thumb-link" href="/exhibitions/s/${x.share_code}" tabindex="-1">${outlineSvg(x.outline)}</a><a class="boards-name" href="/exhibitions/s/${x.share_code}">${x.title}</a>
        <span class="muted small">${x.owner ? `by ${x.owner} · ` : ''}${plural(x.work_count, 'work')} · changed ${day(x.updated_at)}</span></li>`)}</ul>`
        : html`<p class="muted">None yet.</p>`}</section>`);
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Shared exhibitions</h1><p class="flash error">${err.message}</p></section>`));
}

// ---- the planner: shared between the editor and a shared plan's viewer ------------------------------------------------
interface Planner {
  plan: Plan; destroy(): void;
  /** someone else changed the plan (already applied to it): redraw, keep the undo steps in line */
  remote(ops: LiveOp[]): void;
  /** the whole plan was replaced (the server's, after connecting) */
  replaced(): void;
}
const fullIcon = html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>`;

const TOOLS: { t: Tool; label: string; key: string; hint: string }[] = [
  { t: 'select', label: 'Select', key: 'v', hint: 'Select and move: walls (drag their ends), doors, windows, objects, room names. Drag the floor to pan, wheel to zoom.' },
  { t: 'measure', label: 'Measure', key: 'm', hint: 'Drag from one point to another for the distance (Shift: in 45° steps). The line stays until the next one; Esc clears it.' },
  { t: 'erase', label: 'Erase', key: 'e', hint: 'Click or drag over anything to erase it: walls (with their doors, windows and what hangs on them), doors, windows, works, texts, labels, objects, visitors, room names. Ctrl+Z brings it back.' },
  { t: 'room', label: 'Room', key: 'r', hint: 'Drag a rectangle: four walls and a room name.' },
  { t: 'wall', label: 'Wall', key: 'w', hint: 'Click corner after corner (10 cm grid; Shift keeps to 45°); a corner that already has a wall ends it, Esc too.' },
  { t: 'free', label: 'Free wall', key: 'f', hint: 'A free-standing wall: click its two ends.' },
  { t: 'door', label: 'Door', key: 'd', hint: 'Click on a wall.' },
  { t: 'opening', label: 'Opening', key: 'o', hint: 'A passage without a door: click on a wall.' },
  { t: 'window', label: 'Window', key: 'i', hint: 'Click on a wall; daylight falls in through it.' },
  { t: 'name', label: 'Room name', key: 'n', hint: 'Click where the name goes.' },
  { t: 'plinth', label: 'Plinth', key: 'p', hint: 'Click on the floor; put a work on it from its panel.' },
  { t: 'vitrine', label: 'Vitrine', key: 'c', hint: 'A display case: click on the floor; add entries from its panel.' },
  { t: 'bench', label: 'Bench', key: 'b', hint: 'Click on the floor.' },
  { t: 'barrier', label: 'Barrier', key: 'x', hint: 'Posts with a rope: click on the floor, then set its length and turn it.' },
  { t: 'skylight', label: 'Skylight', key: 'k', hint: 'An opening in the ceiling: click where it goes; daylight falls in through it.' },
  { t: 'light', label: 'Ceiling light', key: 'l', hint: 'A light in the ceiling: click where it goes. A room with its own lights loses the lamp it had by itself.' },
  { t: 'visitor', label: 'Visitor', key: 'u', hint: 'A scale figure: click on the floor (again for more; Esc ends).' },
  { t: 'stair', label: 'Stair', key: 't', hint: 'A stair up to the floor above: click where it goes, then choose its kind and width in the panel. Its foot is at the arrow\'s start.' },
];

/** where works to hang come from: a study set or a board (connect.ts) */
type WorkSource = { set: SetRef } | { board: string };
type SrcItem = { type: StudyItem['type']; slug: string; name: string; subtitle?: string | null; image?: string | null };
interface PlannerOptions {
  plan: Plan; readOnly: boolean; onChange?(): void; status?: HTMLElement; title?(): string;
  /** a study set whose works wait to be hung (opened from the set's page) */
  /** opened from a study set's or a board's page: its works wait in the panel */
  from?: WorkSource | null;
  /** the plan's id (its own, being edited): for its floor plan image */
  id?: string;
  /** the address of a view (?view=…) to send: the shared link when there is one, and what to say about it */
  viewLink?(v: string): { url: string; note?: string };
}
/** the "?" overlay: every tool and key of the planner in one place (2026-12-13) */
function helpBody(ro: boolean) {
  const k = (...keys: string[]) => html`${keys.map((x, i) => html`${i ? ' ' : ''}<kbd>${x}</kbd>`)}`;
  const row = (keys: ReturnType<typeof html>, what: string) => html`<tr><th scope="row">${keys}</th><td>${what}</td></tr>`;
  return html`<div class="xp-help-head"><h2>Tools and keys</h2><button type="button" class="link-button xp-help-close">Close</button></div>
    <div class="xp-help-cols">
      ${ro ? '' : html`<div><h3>Floor plan</h3><table>${TOOLS.map((t) => row(k(t.key.toUpperCase()), `${t.label} — ${t.hint}`))}
        ${row(k('←', '↑', '→', '↓'), 'Move the selected object or room name 5 cm (with Shift 50 cm)')}
        ${row(k('Del'), 'Delete what is selected')}
        ${row(k('Esc'), 'End a wall, stop placing, back to Select')}
        ${row(k('Ctrl', 'Z'), 'Undo (with Shift: redo; also Ctrl+Y)')}
        ${row(html`wheel · two fingers`, 'Zoom; drag the empty floor to pan')}</table></div>`}
      <div><h3>3D</h3><table>
        ${row(html`drag · wheel`, 'Look around: turn and zoom')}
        ${row(k('W', 'A', 'S', 'D'), 'Walk (also the arrow keys); drag to look')}
        ${row(k('Shift'), 'Walk faster')}
        ${row(k('Space'), 'Jump; stand up from a bench')}
        ${row(html`double click`, 'Walk to that spot; on a bench: sit down')}
        ${row(html`a stair`, 'Walk onto its foot to go up; at the top you are on the floor above (and back down the same way)')}
        ${ro ? '' : html`${row(html`drag a work`, 'Move it along its wall (it snaps to its neighbours\' height and the wall\'s middle) or across the floor')}
        ${row(html`drag a search hit`, 'From the Works tab onto a wall or the floor: placed where you drop it')}`}
        ${row(k('?'), 'Show or hide this')}</table></div>
    </div>`;
}
function planner(main: HTMLElement, opts: PlannerOptions, cleanups: (() => void)[]): Planner {
  // floors (owner 2026-12-14): the whole plan, and the floor being worked on as a plan of its own (levelPlan) — the
  // panel and the floor plan change that one, merged back into the whole after every change (syncView)
  const full = opts.plan;
  fitStairs(full);   // stairs saved before a floor's height changed elsewhere: sized to the floors as they are
  let active = GROUND;
  const plan = levelPlan(full, active);
  const syncView = () => { mergeLevel(full, plan, active); fitStairs(full); };
  const refreshView = () => { if (!levels(full).some((l) => l.id === active)) active = GROUND; levelPlan(full, active, plan); };
  /** the 3D view drawn again from the whole plan (the floor's changes merged first) */
  const rebuild3d = () => { syncView(); scene?.rebuild(); };
  /** to another floor: its plan in the panel and the floor plan */
  const setFloor = (id: string) => {
    if (id === active || !levels(full).some((l) => l.id === id)) return;
    syncView(); active = id; refreshView();
    sel = null; ed.select(null); scene?.select(null); ed.redraw(); drawFloors(); drawPanel(); showEmpty();
    // every floor is built in 3D already: only the route, the cutaway and the lamps follow (no rebuild — no wait)
    scene?.levelChanged();
  };
  /** the floors as buttons (more than one), "+ Floor": an empty one or with the outer walls of the one below */
  function drawFloors() {
    const ls = levels(full); const floorsEl = stage.querySelector<HTMLElement>('.xp-floors')!;
    stage.dataset.level = active;
    if (ls.length < 2 && ro) { floorsEl.hidden = true; return; }
    floorsEl.hidden = false;
    render(floorsEl, html`${ls.length > 1 ? [...ls].reverse().map((l) => html`<button type="button" class="xp-floor-btn" data-floor="${l.id}" aria-pressed="${l.id === active ? 'true' : 'false'}" title="Work on the ${l.name.toLowerCase()}">${l.name}</button>`) : ''}
      ${ro ? '' : html`<details class="xp-floor-add"><summary class="xp-mode" title="A floor above the top one, reached by a stair">+ Floor</summary><div class="xp-more-menu">
        <button type="button" class="link-button" data-addfloor="walls">With the outer walls and windows of the ${ls[ls.length - 1].name.toLowerCase()}</button>
        <button type="button" class="link-button" data-addfloor="empty">An empty floor</button></div></details>`}`);
    floorsEl.querySelectorAll<HTMLButtonElement>('[data-floor]').forEach((b) => b.addEventListener('click', () => setFloor(b.dataset.floor!)));
    floorsEl.querySelectorAll<HTMLButtonElement>('[data-addfloor]').forEach((b) => b.addEventListener('click', () => {
      syncView();
      const f = addLevel(full, b.dataset.addfloor === 'walls');
      refreshView(); changed(true); setFloor(f.id);
      hint.textContent = `${f.name} added. Put a stair on the floor below (Stair) to reach it — its hole is cut into this floor.`;
    }));
  }
  const ro = opts.readOnly;
  const stage = main.querySelector<HTMLElement>('.xp-stage')!;
  render(stage, html`
    <div class="xp-tabs" role="tablist">
      <button type="button" role="tab" class="xp-tab" data-view="plan" aria-selected="true">Floor plan</button>
      <button type="button" role="tab" class="xp-tab" data-view="3d" aria-selected="false">3D</button>
      <span class="xp-floors" role="group" aria-label="Floors"></span>
      <span class="xp-tab-gap"></span>
      <span class="xp-3d-only xp-modes" hidden><button type="button" class="xp-mode" data-mode="orbit" aria-pressed="true">Look around</button>
        <button type="button" class="xp-mode" data-mode="walk" aria-pressed="false">Walk</button>
        <button type="button" class="xp-mode xp-tour" aria-pressed="false" title="Walk from room to room in the route's order; any key or click stops">Walk the route</button>
        <label class="xp-walker" title="Whose eyes: an adult's (1.6 m), a child's (about 1.1 m) or a wheelchair user's (about 1.2 m)"><span>as</span>
          <select class="xp-walk-as" aria-label="Walk as">${(Object.keys(WHO) as Who[]).map((k) => html`<option value="${k}">${WHO[k].name.toLowerCase()}</option>`)}</select></label>
        <label class="xp-walker" title="Placed visitors walk from work to work and look at them (in 3D only — the plan keeps where they stand)"><input type="checkbox" class="xp-stroll" checked> visitors move</label>
        <button type="button" class="xp-mode xp-measure3d" aria-pressed="false" title="Click two points — on walls, the floor, works — for the distance between them">Measure</button>
        <details class="xp-more"><summary class="xp-mode">View…</summary><div class="xp-more-menu">
          <label class="xp-check"><input type="checkbox" class="xp-cut" checked> Lower the walls in front (Look around)</label>
          <button type="button" class="link-button xp-view-link">Copy a link to this view</button>
          <button type="button" class="link-button xp-record">Record a video of the route</button></div></details></span>
      <button type="button" class="xp-help-btn secondary" title="Tools and keys (?)" aria-label="Tools and keys" aria-keyshortcuts="?" aria-expanded="false">?</button>
      ${ro ? '' : html`<button type="button" class="xp-undo secondary" title="Undo (Ctrl+Z)" aria-label="Undo">↶</button><button type="button" class="xp-redo secondary" title="Redo (Ctrl+Shift+Z)" aria-label="Redo">↷</button>`}
    </div>
    <div class="xp-body">
      ${ro ? '' : html`<nav class="xp-tools xp-plan-only" aria-label="Drawing tools">${TOOLS.map((x) => html`<button type="button" class="xp-tool" data-tool="${x.t}" title="${x.hint} (${x.key.toUpperCase()})" aria-keyshortcuts="${x.key}" aria-pressed="${x.t === 'select' ? 'true' : 'false'}">${x.label} <kbd class="xp-key" aria-hidden="true">${x.key.toUpperCase()}</kbd></button>`)}</nav>
        <nav class="xp-tools xp-3d-only" aria-label="Add" hidden>
          <button type="button" class="xp-add" data-add="work" title="Artworks, people, institutions, events … — search them in the panel on the right">+ From the database</button>
          <button type="button" class="xp-add" data-add="text">+ Room text</button>
          <button type="button" class="xp-add" data-add="label">+ Label</button>
          <button type="button" class="xp-add" data-add="plinth">+ Plinth</button>
          <button type="button" class="xp-add" data-add="vitrine">+ Vitrine</button>
          <button type="button" class="xp-add" data-add="bench">+ Bench</button>
          <button type="button" class="xp-add" data-add="barrier">+ Barrier</button>
          <button type="button" class="xp-add" data-add="skylight">+ Skylight</button>
          <button type="button" class="xp-add" data-add="light">+ Ceiling light</button>
          <button type="button" class="xp-add" data-add="visitor">+ Visitor</button>
          <button type="button" class="xp-add" data-add="stair" title="A stair up to the floor above (+ Floor at the top adds one)">+ Stair</button>
          <button type="button" class="xp-add" data-add="crowd">Add visitors…</button>
          <button type="button" class="xp-erase3d" aria-pressed="false">Erase</button>
        </nav>`}
      <div class="xp-view"><div class="xp-plan-host"></div><div class="xp-3d-host" hidden></div>
        <div class="xp-hint" role="status"></div>
        <div class="xp-empty" hidden></div>
        <div class="xp-search" hidden></div>
        <section class="xp-help" role="dialog" aria-label="Tools and keys" hidden>${helpBody(ro)}</section>
        <section class="xp-pick" role="dialog" aria-modal="true" aria-label="Entries of the set" hidden></section></div>
      <div class="xp-grip" role="separator" aria-orientation="vertical" aria-label="Panel width — drag, or arrow keys" title="Drag to widen the panel (double click: as it was)" tabindex="0"></div><aside class="xp-panel" aria-label="Details"><div class="xp-ptabs" role="tablist" aria-label="Parts of the plan"></div><div class="xp-find" hidden></div><div class="xp-pbody"></div></aside>
    </div>`);
  const planHost = stage.querySelector<HTMLElement>('.xp-plan-host')!;
  const host3d = stage.querySelector<HTMLElement>('.xp-3d-host')!;
  const panel = stage.querySelector<HTMLElement>('.xp-panel')!;
  const ptabs = panel.querySelector<HTMLElement>('.xp-ptabs')!;
  const pbody = panel.querySelector<HTMLElement>('.xp-pbody')!;
  const findBox = panel.querySelector<HTMLElement>('.xp-find')!;
  // the panel's width: dragged at its left edge (owner 2026-12-13), kept for the next visit
  const grip = stage.querySelector<HTMLElement>('.xp-grip')!;
  const PANEL_KEY = 'xp-panel-width';
  const setWidth = (px: number) => {
    const max = Math.max(320, stage.getBoundingClientRect().width * 0.6);
    const w = Math.round(Math.min(max, Math.max(260, px)));
    panel.style.width = `${String(w)}px`; try { localStorage.setItem(PANEL_KEY, String(w)); } catch { /* private mode */ }
  };
  { const w = Number(localStorage.getItem(PANEL_KEY)); if (w) panel.style.width = `${String(w)}px`; }
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const x0 = e.clientX; const w0 = panel.getBoundingClientRect().width; stage.dataset.resizing = '1';
    const move = (m: PointerEvent) => setWidth(w0 + x0 - m.clientX);
    const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); delete stage.dataset.resizing; };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('dblclick', () => { panel.style.width = ''; try { localStorage.removeItem(PANEL_KEY); } catch { /* */ } });
  grip.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0;
    if (d) { e.preventDefault(); setWidth(panel.getBoundingClientRect().width + (e.shiftKey ? d * 4 : d)); }
  });
  const hint = stage.querySelector<HTMLElement>('.xp-hint')!;
  const helpEl = stage.querySelector<HTMLElement>('.xp-help')!; const helpBtn = stage.querySelector<HTMLButtonElement>('.xp-help-btn')!;
  const toggleHelp = (on = helpEl.hidden) => { helpEl.hidden = !on; helpBtn.setAttribute('aria-expanded', String(on)); if (on) helpEl.querySelector<HTMLButtonElement>('.xp-help-close')!.focus(); };
  helpBtn.addEventListener('click', () => toggleHelp());
  helpEl.querySelector('.xp-help-close')!.addEventListener('click', () => { toggleHelp(false); helpBtn.focus(); });
  const empty = stage.querySelector<HTMLElement>('.xp-empty')!;
  // a set's or a board's entries to choose from: a lightbox over the view, not a list scrolling inside the panel (owner 2026-12-13)
  const pickEl = stage.querySelector<HTMLElement>('.xp-pick')!;
  let pickBack: HTMLElement | null = null;
  const closePick = () => { pickEl.hidden = true; pickEl.innerHTML = ''; pickBack?.focus(); pickBack = null; };
  pickEl.addEventListener('click', (e) => { if (e.target === pickEl) closePick(); });
  const searchBox = stage.querySelector<HTMLElement>('.xp-search')!;
  let view: 'plan' | '3d' = 'plan';
  let sel: Selection = null;
  /** back to the panel's tabs: nothing selected (Esc, or "← Back" at the panel's top — owner 2026-12-13) */
  const deselect = () => { sel = null; tab = homeTab; ed.select(null); scene?.select(null); drawPanel(); };
  /** the panel's tab while nothing is selected (owner 2026-12-12: rooms, the floor plan image, works, visitors and route) */
  type PanelTab = 'rooms' | 'image' | 'works' | 'visitors' | 'checks';
  let tab: PanelTab = 'works';
  /** the tab open before something was selected: where "← Back" and Esc lead */
  let homeTab: PanelTab = 'works';
  let scene: Scene3D | null = null;
  /** what waits for a click on a wall or the floor in 3D */
  let pending: null | { what: 'wall' | 'floor'; make(hit: Hit): Item | null; say: string } = null;

  // the checks: worked out after every finished step; their items outlined red in both views
  // every floor's (checksAll), each with its floor; the floor plan marks the floor's own
  let issues: (Issue & { level: string })[] = checksAll(full);
  const warned = () => new Set(issues.flatMap((x) => (x.also ? [x.id, x.also] : [x.id])));
  const recheck = () => { issues = checksAll(full); scene?.warn(warned()); };

  // undo: snapshots of the plan at each finished step
  const past: string[] = []; const future: string[] = [];
  let committed = JSON.stringify(full);
  const changed = (done: boolean) => {
    syncView();
    if (done) {
      const now = JSON.stringify(full);
      if (now !== committed) { past.push(committed); if (past.length > 100) past.shift(); future.length = 0; committed = now; }
      issues = checksAll(full);
      drawPanel();
    }
    else if (sel?.kind === 'item') {
      // while dragging a work: how far it is from what is beside it
      const it = plan.items.find((x) => x.id === sel!.id);
      if (it && isWallItem(it)) { const b = besides(plan, it); hint.textContent = `← ${b.left.toFixed(2)} m to ${b.leftOf}   ·   ${b.right.toFixed(2)} m to ${b.rightOf} →`; }
    }
    opts.onChange?.();
    if (done && scene && view === '3d') { scene.warn(warned()); rebuild3d(); }
    showEmpty();
  };
  const restore = (s: string) => {
    const p = JSON.parse(s) as Plan;
    Object.keys(full).forEach((k) => delete (full as unknown as Record<string, unknown>)[k]);
    Object.assign(full, p); refreshView();
    committed = s; sel = null; recheck(); loadUnderlay(); ed.select(null); ed.redraw(); scene?.select(null); if (scene && view === '3d') rebuild3d(); drawPanel(); opts.onChange?.(); showEmpty();
  };
  const undo = () => { patchHistory(); const s = past.pop(); if (s !== undefined) { future.push(committed); restore(s); } };
  const redo = () => { patchHistory(); const s = future.pop(); if (s !== undefined) { past.push(committed); restore(s); } };

  const ed: PlanEditor = mountPlanEditor(planHost, {
    plan: () => plan, readOnly: ro, onChange: changed, warned, notice: (t) => { hint.textContent = t; }, areas: () => issues.flatMap((x) => (x.area && x.level === active ? [x.area] : [])),
    below: () => { const b = levelBelow(full, active); return b ? levelPlan(full, b.id) : null; },
    onSelect: (s) => { sel = s; drawPanel(); },
    askName: (cur) => askText('Name of the room', { placeholder: cur, ok: 'Add' }).then((v) => (v === null ? null : v.trim() || cur)),
    underlay: () => (plan.underlay && underlayHref ? { href: underlayHref, x: plan.underlay.x, y: plan.underlay.y, w: plan.underlay.w, h: plan.underlay.h, opacity: plan.underlay.opacity ?? 0.5 } : null),
    onCalibrate: (a, b) => {
      const u = plan.underlay; if (!u) return;
      const seen = Math.hypot(b.x - a.x, b.y - a.y);
      void askText(`How far apart are these two points in reality? (now ${seen.toFixed(2)} m)`, { placeholder: 'in metres, e.g. 12.5', ok: 'Set the scale' }).then((v) => {
        const real = Number(String(v ?? '').replace(',', '.').replace(/m$/i, '').trim());
        if (!v || !Number.isFinite(real) || real <= 0) { ed.setTool('select'); return; }
        // scaled round the first point: it stays where it is
        const k = real / seen;
        u.x = snap(a.x - (a.x - u.x) * k, 0.001); u.y = snap(a.y - (a.y - u.y) * k, 0.001); u.w = snap(u.w * k, 0.001); u.h = snap(u.h * k, 0.001);
        changed(true); ed.setTool('select'); ed.fit();
        hint.textContent = `Scale set: the image is ${u.w.toFixed(1)} × ${u.h.toFixed(1)} m. Now draw the walls over it (Wall, Room).`;
      });
    },
    onUnderlayMove: (x, y, done) => { if (!plan.underlay) return; plan.underlay.x = x; plan.underlay.y = y; changed(done); },
  });
  // the floor plan image (backend 272): fetched once per upload (its `v`)
  let underlayHref: string | null = null; let underlayV = '';
  const loadUnderlay = () => {
    const u = plan.underlay;
    if (!u || !opts.id) { if (underlayHref) URL.revokeObjectURL(underlayHref); underlayHref = null; underlayV = ''; return; }
    if (u.v === underlayV) return;
    underlayV = u.v;
    void exhibitionUnderlayUrl(opts.id, u.v).then((url) => { if (underlayV !== u.v) return; if (underlayHref) URL.revokeObjectURL(underlayHref); underlayHref = url; ed.redraw(); if (!plan.walls.length) ed.fit(); });
  };
  loadUnderlay();
  cleanups.push(() => { if (underlayHref) URL.revokeObjectURL(underlayHref); });
  cleanups.push(() => ed.destroy());
  planHost.addEventListener('xp-tool', (e) => {
    const t = (e as CustomEvent<Tool>).detail;
    stage.querySelectorAll<HTMLButtonElement>('.xp-tool').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
    hint.textContent = t === 'select' ? '' : t === 'calibrate' ? 'Set the scale: click two points on the image whose distance you know — a wall with its length written on it, a scale bar. Esc ends.'
      : t === 'underlay' ? 'Drag the image to where it belongs under the walls. Esc ends.' : TOOLS.find((x) => x.t === t)?.hint ?? '';
  });

  // ---- an empty floor: where to start ---------------------------------------------------------------------------
  function showEmpty() {
    const show = !ro && !plan.walls.length && !plan.underlay && view === 'plan';
    empty.hidden = !show;
    if (!show) return;
    render(empty, html`<b>An empty floor</b><p>Start from a shape, or draw your own with Room and Wall on the left.</p>
      <p class="xp-presets"><button type="button" data-preset="room">One room 10 × 7 m</button>
        <button type="button" data-preset="l">L-shaped room</button><button type="button" data-preset="two">Two rooms with a passage</button></p>
      ${opts.id ? html`<p class="small">Or <button type="button" class="link-button xp-underlay-pick">trace over a floor plan image…</button> (a scan or a photo of the real building's plan)</p>` : ''}`);
    empty.querySelector('.xp-underlay-pick')?.addEventListener('click', pickUnderlay);
    empty.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      const p = preset(b.dataset.preset as 'room' | 'l' | 'two');
      Object.assign(plan, { walls: p.walls, openings: p.openings, rooms: p.rooms });
      changed(true); ed.fit();
    }));
  }

  // ---- views --------------------------------------------------------------------------------------------------
  async function show(v: 'plan' | '3d') {
    view = v; if (erasing3d) setErasing3d(false);
    stage.querySelectorAll<HTMLButtonElement>('.xp-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v)));
    planHost.hidden = v !== 'plan'; host3d.hidden = v !== '3d';
    stage.querySelectorAll<HTMLElement>('.xp-plan-only').forEach((x) => { x.hidden = v !== 'plan'; });
    stage.querySelectorAll<HTMLElement>('.xp-3d-only').forEach((x) => { x.hidden = v !== '3d'; });
    showEmpty();
    if (v === '3d') {
      hint.textContent = TOUCH ? 'Drag to look around, pinch to zoom; Walk: the stick bottom left, tap the floor to walk there, drag to look.'
        : ro ? 'Drag to look around; Walk: W A S D or the arrow keys, Space to jump, drag to look, double-click the floor to walk there or a bench to sit.' : 'Click a work, text or object to change it; drag it to move it. Walk: W A S D, Space to jump, drag to look, double-click the floor to walk there or a bench to sit.';
      if (!scene) {
        hint.textContent = 'Loading 3D…';
        const { mountScene } = await import('./scene');
        scene = mountScene(host3d, {
          plan: () => full, readOnly: ro, onChange: changed,
          level: () => active,
          // walking up or down a stair: the panel and the floor plan go along
          onLevel: (id) => { if (id !== active) setFloor(id); },
          // the viewer's own reference image of a work without a public picture: drawn for them only, never saved
          ownImage: (ref) => (ref.startsWith('artwork/') ? ownImageUrl(ref.slice(8)) : null),
          onSelect: (id) => {
            // something on another floor: that floor's panel
            const it = id ? full.items.find((x) => x.id === id) : null;
            if (it) { const f = floorOfItem(full, it); if (f !== active) setFloor(f); }
            sel = id ? { kind: 'item', id } : null; scene!.select(id); drawPanel();
          },
          onErase: (what) => {
            // anything on any floor (the 3D view shows them all)
            syncView();
            if (what.kind === 'wall') eraseWall(full, what.id);
            else if (what.kind === 'opening') full.openings = full.openings.filter((x) => x.id !== what.id);
            else full.items = full.items.filter((x) => x.id !== what.id);
            refreshView();
            sel = null; scene!.select(null); changed(true); rebuild3d(); drawPanel();
          },
          seed: opts.title?.() ?? 'cat', onCat: (what) => {
            const purr = ['Prrrr… — the museum cat likes that', 'Purr purr — it leans into your hand', 'Prrrrrr… — eyes shut, tail up'];
            hint.textContent = what === 'pet' ? purr[Math.floor(Math.random() * purr.length)]
              : what === 'come' ? 'Pspsps — the museum cat is coming over' : what === 'enough' ? 'That was enough — the museum cat walks off' : 'Mrrp. — the museum cat';
            hint.dataset.cat = what;
          },
          onMeasure: (d) => { hint.textContent = d === null ? 'Measure: now click the second point.' : `Measure: ${d.toFixed(2)} m — click two more points for another; the button again ends.`; hint.dataset.measured = d === null ? '' : d.toFixed(2); },
          onSeat: (bench) => { hint.textContent = bench ? 'Sitting on the bench — look around by dragging; W A S D or Space to stand up.' : ''; },
          onPlace: (hit) => {
            if (!pending) return;
            if (hit.level !== undefined && hit.level !== active) setFloor(hit.level);   // placed on another floor: that one's
            const it = pending.make(hit);
            pending = null; scene!.arm(null); hint.textContent = '';
            if (it) { plan.items.push(it); sel = { kind: 'item', id: it.id }; changed(true); scene!.select(it.id); drawPanel(); }
          },
        });
        cleanups.push(() => scene?.destroy());
        scene.warn(warned());
        scene.walkAs(stage.querySelector<HTMLSelectElement>('.xp-walk-as')!.value as Who);
        if (!stage.querySelector<HTMLInputElement>('.xp-stroll')!.checked) scene.stroll(false);
        if (!stage.querySelector<HTMLInputElement>('.xp-cut')!.checked) scene.cutaway(false);
        hint.textContent = '';
      } else rebuild3d();
    } else { ed.redraw(); hint.textContent = ''; }
  }
  stage.querySelectorAll<HTMLButtonElement>('.xp-tab').forEach((b) => b.addEventListener('click', () => { void show(b.dataset.view as 'plan' | '3d'); }));
  /** walk the route: from room to room through the doors, looking around in each */
  async function tour(onEnd?: () => void): Promise<boolean> {
    if (view !== '3d') await show('3d');
    if (!scene || !plan.rooms.length) { hint.textContent = 'Name the rooms first (Room name in the floor plan): the route goes from room to room.'; return false; }
    setMeasuring(false);
    const pts = routePath(plan); const rooms = routeRooms(plan);
    const stops = pts.map((q, i) => (rooms.some((r) => r.x === q.x && r.y === q.y) ? i : -1)).filter((i) => i >= 0);
    stage.querySelectorAll<HTMLButtonElement>('.xp-mode').forEach((x) => x.setAttribute('aria-pressed', String(x.classList.contains('xp-tour'))));
    hint.textContent = 'Walking the route — any key or a click stops.';
    scene.tour(pts, stops, () => {
      hint.textContent = '';
      stage.querySelectorAll<HTMLButtonElement>('.xp-mode').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.mode === 'walk')));
      onEnd?.();
    });
    host3d.querySelector('canvas')?.focus();
    return true;
  }
  // ---- measuring in 3D, the cutaway, a link to a view, a video of the route ------------------------------------------
  let measuring3d = false;
  const measureBtn = stage.querySelector<HTMLButtonElement>('.xp-measure3d')!;
  function setMeasuring(on: boolean) {
    measuring3d = on; measureBtn.setAttribute('aria-pressed', String(on)); scene?.measure(on);
    if (on) { if (erasing3d) setErasing3d(false); pending = null; scene?.arm(null); hint.textContent = 'Measure: click the first point — on a wall, the floor, a work.'; }
    else if (hint.textContent?.startsWith('Measure')) hint.textContent = '';
  }
  measureBtn.addEventListener('click', () => setMeasuring(!measuring3d));
  stage.querySelector<HTMLInputElement>('.xp-cut')!.addEventListener('change', (e) => { scene?.cutaway((e.target as HTMLInputElement).checked); });
  const more = stage.querySelector<HTMLDetailsElement>('.xp-more')!;
  stage.querySelector('.xp-view-link')!.addEventListener('click', () => {
    more.open = false;
    if (!scene) return;
    const v = scene.view();
    const { url, note } = opts.viewLink?.(v) ?? { url: `${location.origin}${location.pathname}?view=${v}` };
    hint.dataset.link = url;
    const say = (copied: boolean) => { hint.textContent = `${copied ? 'Link copied' : 'Link'}: ${url}${note ? ` — ${note}` : ''}`; };
    void (navigator.clipboard?.writeText(url).then(() => say(true), () => say(false)) ?? Promise.resolve(say(false)));
  });
  let recorder: MediaRecorder | null = null;
  stage.querySelector('.xp-record')!.addEventListener('click', () => {
    more.open = false;
    if (recorder) { recorder.stop(); return; }
    void (async () => {
      if (view !== '3d') await show('3d');
      const stream = scene?.stream(30);
      if (!stream || typeof MediaRecorder === 'undefined') { hint.textContent = 'This browser can\'t record the 3D view.'; return; }
      if (!plan.rooms.length) { hint.textContent = 'Name the rooms first (Room name in the floor plan): the route goes from room to room.'; return; }
      const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8_000_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); recorder = null;
        const mime = rec.mimeType || type || 'video/webm';
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(chunks, { type: mime }));
        a.download = `${(opts.title?.() ?? 'exhibition').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'exhibition'}-route.${mime.includes('mp4') ? 'mp4' : 'webm'}`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        hint.textContent = 'The video of the route is saved (your browser\'s downloads).';
        stage.querySelector('.xp-record')!.textContent = 'Record a video of the route';
      };
      recorder = rec; rec.start(1000);
      stage.querySelector('.xp-record')!.textContent = 'Stop recording';
      const ok = await tour(() => { if (rec.state !== 'inactive') rec.stop(); });
      if (!ok) { rec.stop(); return; }
      hint.textContent = 'Recording the route — any key or a click stops it early; the video is saved at the end.';
    })();
  });
  stage.querySelector('.xp-tour')?.addEventListener('click', () => { void tour(); });
  stage.querySelectorAll<HTMLButtonElement>('.xp-mode[data-mode]').forEach((b) => b.addEventListener('click', () => {
    scene?.tour(null); if (recorder) recorder.stop();
    scene?.setMode(b.dataset.mode as 'orbit' | 'walk');
    stage.querySelectorAll<HTMLButtonElement>('.xp-mode').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    host3d.querySelector('canvas')?.focus();
  }));
  stage.querySelectorAll<HTMLButtonElement>('.xp-tool').forEach((b) => b.addEventListener('click', () => ed.setTool(b.dataset.tool as Tool)));
  stage.querySelector('.xp-undo')?.addEventListener('click', undo);
  stage.querySelector('.xp-redo')?.addEventListener('click', redo);
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (e.key === 'Escape' && !pickEl.hidden) { closePick(); return; }
    if (t.closest('input, textarea, select, [contenteditable]')) {
      // Esc in a field of the panel: leaves the field and the selection (the find box keeps its own Esc: empties it)
      if (e.key === 'Escape' && sel && panel.contains(t) && !findBox.contains(t)) { t.blur(); deselect(); }
      return;
    }
    if (e.key === '?' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); toggleHelp(); return; }
    if (e.key === 'Escape' && !helpEl.hidden) { toggleHelp(false); return; }
    if (ro) { if (e.key === 'Escape' && sel) deselect(); return; }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); remove(); return; }
    if (e.key === 'Escape' && pending) { pending = null; scene?.arm(null); hint.textContent = ''; return; }
    if (e.key === 'Escape' && erasing3d) { setErasing3d(false); return; }
    if (e.key === 'Escape' && measuring3d) { setMeasuring(false); return; }
    if (e.key === 'Escape' && sel && !(view === 'plan' && ed.tool() !== 'select')) { deselect(); return; }
    // the tools' letters (V select, W wall, …): also when nothing has the focus — a click on the floor plan leaves it
    // on the page, and the keys used to go unheard then
    const here = stage.contains(t) || t === document.body || t === document.documentElement;
    if (view === 'plan' && here && !mod && !e.altKey && !(scene && scene.mode() === 'walk')) {
      // arrow keys nudge the selected object or room name: 5 cm, with Shift 50 cm
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key as 'ArrowLeft'];
      if (step && sel && (sel.kind === 'item' || sel.kind === 'room')) {
        const d = e.shiftKey ? 0.5 : 0.05;
        const o = sel.kind === 'room' ? plan.rooms.find((x) => x.id === sel!.id) : plan.items.find((x) => x.id === sel!.id && !isWallItem(x)) as { x: number; y: number } | undefined;
        if (o) { e.preventDefault(); o.x = snap(o.x + step[0] * d, 0.01); o.y = snap(o.y + step[1] * d, 0.01); changed(true); ed.redraw(); drawPanel(); }
        return;
      }
      const tool = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (tool) { e.preventDefault(); ed.setTool(tool.t); }
    }
  };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => document.removeEventListener('keydown', onKey));

  // ---- adding in 3D ------------------------------------------------------------------------------------------
  const arm = (what: 'wall' | 'floor', say: string, make: (hit: Hit) => Item | null) => {
    if (erasing3d) setErasing3d(false);
    pending = { what, say, make }; scene?.arm(what); hint.textContent = `${say} — Esc cancels.`;
  };
  const wallSpot = (hit: Hit, w: number, h: number) => {
    if (hit.kind !== 'wall') return null;
    const wall = plan.walls.find((x) => x.id === hit.wall)!;
    return { wall: hit.wall, side: hit.side, at: Math.min(Math.max(hit.at, w / 2), len(wall) - w / 2), y: Math.max(h / 2 + 0.05, hit.y) };
  };
  // the eraser in 3D: click what should go (a wall, a window, a work, an object); Esc or the button again ends it
  let erasing3d = false;
  const eraseBtn = stage.querySelector<HTMLButtonElement>('.xp-erase3d');
  function setErasing3d(on: boolean) {
    erasing3d = on; eraseBtn?.setAttribute('aria-pressed', String(on));
    if (on && measuring3d) setMeasuring(false);
    if (on) { pending = null; scene?.arm('erase'); hint.textContent = 'Erase: click a wall, a window, a work or an object — Esc ends. Ctrl+Z brings it back.'; }
    else { scene?.arm(null); hint.textContent = ''; }
  }
  eraseBtn?.addEventListener('click', () => setErasing3d(!erasing3d));
  stage.querySelectorAll<HTMLButtonElement>('.xp-add').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.add!;
    if (!plan.walls.length) { hint.textContent = 'Draw the walls in the floor plan first.'; return; }
    if (k === 'work') { openFind(); return; }
    if (k === 'text') {
      arm('wall', 'Click a wall for the room text', (hit) => {
        const s = wallSpot(hit, 1.2, 0.9); if (!s) return null;
        return { id: uid(), kind: 'text', ...s, y: Math.max(1.6, s.y), w: 1.2, h: 0.9, title: 'Room text', text: 'Write the text here (in the panel on the right).' } satisfies WallItem;
      });
    }
    if (k === 'label') {
      arm('wall', 'Click a wall for the label', (hit) => {
        const s = wallSpot(hit, 0.2, 0.12); if (!s) return null;
        return { id: uid(), kind: 'label', ...s, y: Math.min(s.y, 1.3), w: 0.2, h: 0.12, title: 'Title', text: 'Artist, date\nMaterial' } satisfies WallItem;
      });
    }
    if (k === 'crowd') {
      void askText('How many visitors? They stand in front of the works, looking at them.', { placeholder: '12', ok: 'Add' }).then((v) => {
        if (v === null) return;
        const n = Math.max(1, Math.min(200, Math.round(Number(v || 12)) || 12));
        plan.items.push(...scatterVisitors(plan, n)); changed(true); ed.redraw();
      });
      return;
    }
    if ((FLOOR_TOOLS as readonly string[]).includes(k)) {
      const kind = k as typeof FLOOR_TOOLS[number];
      arm('floor', kind === 'skylight' || kind === 'light' ? `Click the floor under where the ${kind === 'light' ? 'ceiling light' : 'skylight'} goes` : `Click the floor for the ${kind}`, (hit) => (hit.kind === 'floor' ? newFloorItem(kind, hit.x, hit.y) : null));
    }
  }));
  /** a panel about an entry that is no artwork (a person, an institution, an event …): onto the wall clicked */
  type Maker = { what: 'wall' | 'floor'; say: string; make(hit: Hit): Item | null };
  function panelMaker(x: ToHang): Maker {
    return { what: 'wall', say: `Click a wall for the panel about “${x.entry.title}”`, make: (hit) => {
      const s = wallSpot(hit, x.size.w, x.size.h); if (!s) return null;
      return { id: uid(), kind: 'text', ...s, y: Math.max(CENTRE_HEIGHT, x.size.h / 2 + 0.3), w: x.size.w, h: x.size.h, entry: x.entry, title: x.panel!.title, text: x.panel!.text } satisfies WallItem;
    } };
  }
  function placePanel(x: ToHang) { const m = panelMaker(x); arm(m.what, m.say, m.make); }
  /** a work from the database: on a wall at its real size — sculpture onto a new plinth */
  function placeSized(e: PlanEntry, size: ToHang['size'], standing: boolean) { const m = sizedMaker(e, size, standing); arm(m.what, m.say, m.make); }
  function sizedMaker(e: PlanEntry, size: ToHang['size'], standing: boolean): Maker {
    if (standing) {
      return { what: 'floor', say: `Click the floor where “${e.title}” stands`, make: (hit) => {
        const at = hit.kind === 'floor' ? hit : null; if (!at) return null;
        const w = Math.max(0.4, Math.min(2, size.w + 0.2)); const d = Math.max(0.4, Math.min(2, size.d + 0.2));
        return { id: uid(), kind: 'plinth', x: at.x, y: at.y, w, d, h: size.h > 1.4 ? 0.3 : 0.9, entry: e, work: { w: size.w, h: size.h, d: size.d, guessed: size.guessed }, spot: true, sens: e.sens } as Item;
      } };
    }
    return { what: 'wall', say: `Click a wall to hang “${e.title}” (${Math.round(size.w * 100)} × ${Math.round(size.h * 100)} cm${size.guessed ? ', size not recorded' : ''})`, make: (hit) => {
      const s = wallSpot(hit, size.w, size.h); if (!s) return null;
      const sens = e.sens ?? 'medium'; const fr = defaultFrame(sens);
      const it: WallItem = { id: uid(), kind: 'work', ...s, y: 0, w: size.w, h: size.h, entry: e, spot: true, frame: fr, sens, ...(size.guessed ? { guessed: true } : {}) };
      const o = outerOf(it);
      // centred at 1.55 m, higher when it is so tall it would touch the floor; kept within the wall
      it.y = Math.max(CENTRE_HEIGHT, o.h / 2 + 0.3);
      const wall = plan.walls.find((x) => x.id === s.wall)!;
      it.at = Math.min(Math.max(s.at, o.w / 2 + 0.1), len(wall) - o.w / 2 - 0.1);
      return it;
    } };
  }

  // ---- the database's search ----------------------------------------------------------------------------------
  function openSearch(type: EntityType | null, pick: (e: PlanEntry, a: Artwork | null) => void) {
    searchBox.hidden = false;
    render(searchBox, html`<div class="xp-search-head"><input type="search" placeholder="${type === 'artwork' ? 'Search artworks — title, artist, museum…' : 'Search the database…'}" aria-label="Search">
      <button type="button" class="link-button xp-search-close">Close</button></div><ul class="xp-hits"></ul>`);
    const input = searchBox.querySelector<HTMLInputElement>('input')!;
    const hits = searchBox.querySelector<HTMLUListElement>('.xp-hits')!;
    const close = () => { searchBox.hidden = true; searchBox.innerHTML = ''; };
    searchBox.querySelector('.xp-search-close')!.addEventListener('click', close);
    let n = 0; let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
      const q = input.value.trim(); const mine = ++n;
      if (q.length < 2) { hits.innerHTML = ''; return; }
      searchText(q, type, 12, 0).then((r) => {
        if (mine !== n) return;
        render(hits, html`${r.data.length ? r.data.map((h, i) => html`<li><button type="button" class="xp-hit" data-i="${i}">
          ${h.image_url ? html`<img src="${thumb(h.image_url, 120)}" alt="" loading="lazy" crossorigin="anonymous">` : html`<span class="xp-noimg"></span>`}
          <span><b>${h.name}</b><span class="muted small">${h.subtitle ?? h.kind ?? ''}${h.institution ? ` · ${h.institution}` : ''}</span></span></button></li>`) : html`<li class="muted">Nothing found.</li>`}`);
        hits.querySelectorAll<HTMLButtonElement>('.xp-hit').forEach((b) => b.addEventListener('click', () => {
          const h = r.data[Number(b.dataset.i)];
          void entryOf(h).then(({ entry, artwork }) => { close(); pick(entry, artwork); });
        }));
      }).catch(() => { hits.innerHTML = '<li class="muted">The search failed — try again.</li>'; });
    };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(go, 220); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter') hits.querySelector<HTMLButtonElement>('.xp-hit')?.click(); });
    input.focus();
  }
  async function entryOf(h: TextHit): Promise<{ entry: PlanEntry; artwork: Artwork | null }> {
    let artwork: Artwork | null = null;
    if (h.type === 'artwork') artwork = await getEntity('artworks', h.slug).catch(() => null) as Artwork | null;
    const img = artwork?.images?.[0]?.url ?? artwork?.image_url ?? h.image_url ?? null;
    const entry: PlanEntry = { ref: `${h.type}/${h.slug}`, title: h.name, subtitle: h.subtitle ?? null, image: img ? thumb(img, 960) : null, url: h.path || (PLURAL[h.type] ? `/${PLURAL[h.type]}/${h.slug}` : null) };
    // what the label, the vitrine, the light and the checklist need, kept with it
    if (artwork) { entry.meta = metaOf(artwork); entry.size = sizeOf(artwork); entry.sens = sensOf(artwork); }
    return { artwork, entry };
  }
  /** the checklist's details of a work placed before they were kept */
  async function metaFor(e: PlanEntry): Promise<EntryMeta | null> {
    if (!e.ref.startsWith('artwork/')) return null;
    const a = await getEntity('artworks', e.ref.slice(8)).catch(() => null) as Artwork | null;
    return a ? metaOf(a) : null;
  }

  // ---- the panel on the right: the selection, or the whole plan ---------------------------------------------------------
  /** whether a label's or a text panel's text fits, and the way to make it fit (owner 2026-12-15: text cut off) */
  const fitLine = (it: WallItem): Html | string => {
    if (!it.title && !it.text) return '';
    const f = textFit(it);
    const grow = (why: string) => {
      const h = heightToFit(it);
      return h && !ro ? html` <button type="button" class="link-button" data-fit-h="${String(h)}">${why} (${Math.round(h * 100)} cm high)</button>` : '';
    };
    if (f.cut) return html`<span class="xp-warn">The text doesn't fit${it.size ? '' : ', even at the smallest size'} — the end is cut off.</span>${grow('Make it fit')}${it.size && !ro ? html` <button type="button" class="link-button" data-tsize="">Fit the text instead</button>` : ''}`;
    if (!it.size && f.k < 1) return html`<span class="muted">Lettering at ${Math.round(f.k * 100)} % so that the whole text fits.</span>${grow('Taller for the usual size')}`;
    return '';
  };
  const num = (label: string, key: string, v: number | undefined, step = 0.05, unit = 'm', min = 0, placeholder = '') =>
    html`<label class="xp-field"><span>${label}</span><input type="number" step="${step}" min="${min}" data-num="${key}" value="${v === undefined ? '' : String(Math.round(v * 1000) / 1000)}"${placeholder ? html` placeholder="${placeholder}"` : ''}${ro ? ' disabled' : ''}><span class="muted">${unit}</span></label>`;
  /** a length shown and typed in centimetres, kept in metres */
  const numCm = (label: string, key: string, v: number | undefined, placeholder = '') =>
    html`<label class="xp-field"><span>${label}</span><input type="number" step="0.5" min="0" data-cm="${key}" value="${v === undefined ? '' : String(Math.round(v * 1000) / 10)}"${placeholder ? html` placeholder="${placeholder}"` : ''}${ro ? ' disabled' : ''}><span class="muted">cm</span></label>`;
  const colour = (label: string, key: string, v: string, swatches = SWATCHES) => html`<div class="xp-field xp-colour"><span>${label}</span>
    <input type="color" data-col="${key}" value="${v}"${ro ? ' disabled' : ''}>
    ${ro ? '' : html`<span class="xp-swatches">${swatches.map((c) => html`<button type="button" class="xp-swatch" data-col="${key}" data-val="${c}" style="background:${c}" title="${c}" aria-label="${c}"></button>`)}</span>`}</div>`;
  const slider = (label: string, key: string, v: number, min: number, max: number, step: number, shown: string) =>
    html`<label class="xp-field xp-slider"><span>${label}</span><input type="range" data-light="${key}" min="${min}" max="${max}" step="${step}" value="${v}"${ro ? ' disabled' : ''}><span class="xp-val">${shown}</span></label>`;
  const check = (label: string, key: string, on: boolean | undefined) => html`<label class="xp-check"><input type="checkbox" data-flag="${key}"${on ? ' checked' : ''}${ro ? ' disabled' : ''}> ${label}</label>`;
  const select = <T extends string>(label: string, key: string, v: T, opts: Record<T, string>) =>
    html`<label class="xp-field xp-block"><span>${label}</span><select data-sel="${key}"${ro ? ' disabled' : ''}>${(Object.keys(opts) as T[]).map((k) => html`<option value="${k}"${k === v ? ' selected' : ''}>${opts[k]}</option>`)}</select></label>`;
  const hour = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  // ---- works from a study set ------------------------------------------------------------------------------------
  let setList: { id: string; name: string; count: number; kind: 'set' | 'board' }[] | null = null;
  let fromSet: { kind: 'set' | 'board'; name: string; items: SrcItem[] } | null = null;
  let setMsg = '';
  const hungRefs = () => new Set(plan.items.flatMap((x) => [x.entry?.ref, ...('entries' in x && x.entries ? x.entries.map((e) => e.ref) : [])]).filter(Boolean));
  async function loadSet(src: WorkSource) {
    const what = 'board' in src ? 'board' : 'set';
    tab = 'works'; setMsg = `Loading the ${what}…`; drawPanel();
    try {
      if ('board' in src) {
        const b = await getBoard(src.board);
        if (!b) { setMsg = 'Log in to use your boards.'; drawPanel(); return; }
        fromSet = { kind: 'board', name: b.title, items: boardEntries(b.doc) };
      } else {
        const r = await getSet(src.set);
        if (!r) { setMsg = 'Log in to use your sets.'; drawPanel(); return; }
        // a private reference image (184) never goes into a plan — plans can be shared
        fromSet = { kind: 'set', name: r.set.name, items: r.items.map((i: StudyItem) => ({ ...i, image: i.own ? null : i.image })) };
      }
      setMsg = '';
    } catch { setMsg = `The ${what} could not be opened.`; }
    drawPanel();
  }
  const asHit = (i: SrcItem) => ({ type: i.type, slug: i.slug, name: i.name, subtitle: i.subtitle, image_url: i.image, path: '' }) as unknown as TextHit;
  const KIND: Record<EntityType, string> = { artwork: 'Artwork', artist: 'Artist', person: 'Person', institution: 'Institution', event: 'Event', place: 'Place',
    movement: 'Movement', literature: 'Literary work', term: 'Glossary', polity: 'State', source: 'Source' };
  // ---- an entry into the plan: an artwork at its real size; anything else as a panel about it (owner 2026-12-12) --------
  /** what an entry needs to be hung: an artwork's size, or a panel's picture, name and lines from its record */
  async function toHang(h: TextHit): Promise<ToHang> {
    if (h.type === 'artwork') {
      const { entry, artwork } = await entryOf(h);
      return { entry, size: artwork ? sizeOf(artwork) : { w: 0.6, h: 0.75, d: 0.04, guessed: true }, standing: artwork ? standsFree(artwork) : false };
    }
    const ref = `${h.type}/${h.slug}`;
    const p = (await getPreviews([ref]).catch(() => ({} as Record<string, undefined>)))[ref];
    const img = p?.image_url ?? h.image_url ?? null;
    const subtitle = p?.subtitle ?? h.subtitle ?? null;
    const entry: PlanEntry = { ref, title: h.name, subtitle, image: img ? thumb(img, 960) : null, url: h.path || (PLURAL[h.type] ? `/${PLURAL[h.type]}/${h.slug}` : null) };
    return { entry, size: { ...PANEL_SIZE, h: img ? PANEL_SIZE.h : 0.75 }, standing: false, panel: { title: h.name, text: panelText(subtitle ?? KIND[h.type], p?.excerpt) } };
  }
  /** a click on an entry: placed by clicking a wall (or the floor, for sculpture) in 3D */
  async function placeEntry(h: TextHit) {
    if (!plan.walls.length) { say('Draw the walls in the floor plan first — or start from one of the shapes.'); return; }
    say(`Looking up “${h.name}”…`);
    const x = await toHang(h); say('');
    if (view !== '3d') await show('3d');
    if (x.panel) placePanel(x); else placeSized(x.entry, x.size, x.standing);
  }
  /** a search hit dragged from the Works tab and dropped on a wall (or, sculpture, the floor) — in 3D or the floor plan */
  async function dropEntry(h: TextHit, hit: Hit | null) {
    if (!plan.walls.length) { say('Draw the walls in the floor plan first — or start from one of the shapes.'); return; }
    if (!hit) { say(`Drop “${h.name}” on a wall.`); return; }
    say(`Looking up “${h.name}”…`);
    const x = await toHang(h);
    const m = x.panel ? panelMaker(x) : sizedMaker(x.entry, x.size, x.standing);
    if (m.what === 'wall' && hit.kind !== 'wall') { say(`“${h.name}” hangs on a wall — drop it on one.`); return; }
    const it = m.make(hit);
    if (!it) { say(`No room for “${h.name}” there.`); return; }
    say('');
    plan.items.push(it); sel = { kind: 'item', id: it.id };
    changed(true); ed.select(sel); ed.redraw(); scene?.select(it.id); drawPanel(); drawFindHits();
    hint.textContent = `Placed “${h.name}” — drag it where it should go.`;
  }
  const DRAG_TYPE = 'application/x-xp-hit';
  let dragged: TextHit | null = null; let dropped = false;
  for (const target of [host3d, planHost]) {
    target.addEventListener('dragover', (e) => { if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; target.dataset.drop = '1'; });
    target.addEventListener('dragleave', () => { delete target.dataset.drop; });
    target.addEventListener('drop', (e) => {
      delete target.dataset.drop;
      const i = e.dataTransfer?.getData(DRAG_TYPE); if (!i) return;
      e.preventDefault();
      const h = i === 'set' ? dragged : findHits[Number(i)]; if (!h) return;
      dropped = true;
      const hit = target === host3d ? scene?.hitAt(e.clientX, e.clientY) ?? null : ed.hitAt(e.clientX, e.clientY);
      void dropEntry(h, hit);
    });
  }
  /** "Hang": at the next free place along the walls, in the route's order — in the floor plan as well as in 3D */
  async function hangEntry(h: TextHit) {
    if (!plan.walls.length) { say('Draw the walls in the floor plan first — or start from one of the shapes.'); return; }
    say(`Looking up “${h.name}”…`);
    const r = hangAll(plan, [await toHang(h)]);
    if (!r.items.length) { say(`Not hung: “${h.name}” — ${r.left[0]?.why ?? 'no place for it'}.`); return; }
    plan.items.push(...r.items);
    changed(true); ed.redraw(); if (scene && view === '3d') rebuild3d();
    const it = r.items[0]; const w = plan.walls.find((x) => x.id === it.wall);
    say(`Hung “${h.name}” on wall ${w ? plan.walls.indexOf(w) + 1 : '?'}${w ? ` (${sideRoom(plan, w, it.side)?.name ?? 'outside'})` : ''} — drag it where it should go.`);
    drawFindHits();
  }
  /** a row's small picture: the public one, else the viewer's own reference image (marked), else an empty square */
  const rowImg = (url: string | null | undefined, type: EntityType, slug: string) => {
    if (url) return html`<img src="${thumb(url, 120)}" alt="" loading="lazy" crossorigin="anonymous">`;
    const own = type === 'artwork' ? ownThumb(slug) : null;
    return own ? html`<img class="own-image" src="${own}" alt="" loading="lazy" title="your reference image (private)">` : html`<span class="xp-noimg"></span>`;
  };
  // the viewer's reference images arrive after the page: draw again with them
  void ownThumbsReady.then(() => { if (scene && view === '3d') scene.rebuild(true); drawPanel(); drawFindHits(); });
  /** the messages of the search and the sets, under the search box */
  function say(t: string) { const m = findBox.querySelector<HTMLElement>('.xp-find-msg'); if (m) m.textContent = t; }

  // ---- the search in the panel (Works tab): built once, so typing survives the panel being drawn again ------------------
  const FIND_TYPES: [EntityType | '', string][] = [['', 'All'], ['artwork', 'Artworks'], ['artist', 'Artists'], ['person', 'People'], ['institution', 'Institutions'], ['event', 'Events'], ['place', 'Places']];
  let findType: EntityType | '' = ''; let findHits: TextHit[] = []; let findN = 0;
  if (!ro) {
    render(findBox, html`<p class="xp-find-title"><b>Add from the database</b> <span class="muted small">— artworks at their real size; people, institutions, events … as a panel with picture and text</span></p>
      <input type="search" class="xp-find-q" placeholder="Search by name, title, artist, museum…" aria-label="Search the database">
      <div class="xp-chips" role="group" aria-label="Only">${FIND_TYPES.map(([k, l]) => html`<button type="button" class="xp-chip" data-ft="${k}" aria-pressed="${k === '' ? 'true' : 'false'}">${l}</button>`)}</div>
      <ul class="xp-hits xp-find-hits"></ul>
      <p class="small xp-find-msg" role="status"></p>`);
    const q = findBox.querySelector<HTMLInputElement>('.xp-find-q')!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runFind, 220); });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findBox.querySelector<HTMLButtonElement>('.xp-hit')?.click(); } if (e.key === 'Escape') { q.value = ''; runFind(); } });
    findBox.querySelectorAll<HTMLButtonElement>('[data-ft]').forEach((b) => b.addEventListener('click', () => {
      findType = (b.dataset.ft ?? '') as EntityType | '';
      findBox.querySelectorAll<HTMLButtonElement>('[data-ft]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      runFind(); q.focus();
    }));
  }
  function runFind() {
    const q = findBox.querySelector<HTMLInputElement>('.xp-find-q')!.value.trim(); const mine = ++findN;
    if (q.length < 2) { findHits = []; drawFindHits(); return; }
    searchText(q, findType || null, 12, 0).then((r) => { if (mine !== findN) return; findHits = r.data; drawFindHits(true); })
      .catch(() => { if (mine === findN) say('The search failed — try again.'); });
  }
  function drawFindHits(searched = false) {
    const ul = findBox.querySelector<HTMLUListElement>('.xp-find-hits'); if (!ul) return;
    const hung = hungRefs();
    render(ul, html`${findHits.length ? findHits.map((h, i) => html`<li class="xp-find-hit" draggable="true" data-i="${String(i)}"><button type="button" class="xp-hit" data-i="${String(i)}" title="Place it: click a wall in 3D — or drag it onto a wall">
        ${rowImg(h.image_url, h.type, h.slug)}
        <span><b>${h.name}</b><span class="muted small">${KIND[h.type] ?? h.type}${h.subtitle ? ` · ${h.subtitle}` : ''}${h.institution ? ` · ${h.institution}` : ''}${hung.has(`${h.type}/${h.slug}`) ? ' · in the exhibition' : ''}</span></span></button>
        <button type="button" class="secondary xp-hang1" data-i="${String(i)}" title="Hang it at the next free place on the walls">Hang</button></li>`)
      : searched ? html`<li class="muted small">Nothing found.</li>` : ''}`);
    ul.querySelectorAll<HTMLButtonElement>('.xp-hit').forEach((b) => b.addEventListener('click', () => { const h = findHits[Number(b.dataset.i)]; if (h) void placeEntry(h); }));
    ul.querySelectorAll<HTMLButtonElement>('.xp-hang1').forEach((b) => b.addEventListener('click', () => { const h = findHits[Number(b.dataset.i)]; if (h) void hangEntry(h); }));
    ul.querySelectorAll<HTMLElement>('.xp-find-hit[draggable]').forEach((li) => li.addEventListener('dragstart', (e) => {
      e.dataTransfer?.setData(DRAG_TYPE, li.dataset.i!); e.dataTransfer?.setData('text/plain', findHits[Number(li.dataset.i)]?.name ?? '');
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
    }));
  }
  /** "+ From the database" (3D) and the empty plan's hint: the Works tab with the search focused */
  function openFind() {
    tab = 'works';
    if (sel) { sel = null; ed.select(null); scene?.select(null); }
    drawPanel();
    const q = findBox.querySelector<HTMLInputElement>('.xp-find-q'); q?.focus(); q?.scrollIntoView({ block: 'nearest' });
  }

  function setSection(): Html {
    if (!fromSet) {
      if (setList === null) {
        setList = [];
        void Promise.all([getSets().catch(() => null), getBoards().catch(() => null)]).then(([r, bs]) => {
          setList = [...(r?.sets ?? []).filter((x) => x.id).map((x) => ({ id: x.id!, name: x.name, count: x.count, kind: 'set' as const })),
            ...(bs ?? []).map((x) => ({ id: x.id, name: x.title, count: x.node_count, kind: 'board' as const }))];
          drawPanel();
        });
      }
      const sets = setList.filter((x) => x.kind === 'set'); const boards = setList.filter((x) => x.kind === 'board');
      return html`<h3>From a study set or board</h3>
        ${setList.length ? html`<label class="xp-field xp-block"><span class="muted small">Everything in it — works, people, institutions, events …</span><select data-fromset><option value="">Choose a set or board…</option>
          ${sets.length ? html`<optgroup label="Study sets">${sets.map((x) => html`<option value="set:${x.id}">${x.name} (${String(x.count)})</option>`)}</optgroup>` : ''}
          ${boards.length ? html`<optgroup label="Boards">${boards.map((x) => html`<option value="board:${x.id}">${x.name}</option>`)}</optgroup>` : ''}</select></label>`
          : html`<p class="muted small">The entries of your study sets and boards can be hung from here — make a set first (“+ Set” on an entry's page) or put them on a board.</p>`}
        ${setMsg ? html`<p class="muted small">${setMsg}</p>` : ''}`;
    }
    const items = fromSet.items;
    const works = items.filter((i) => i.type === 'artwork').length;
    const hung = hungRefs();
    const waiting = items.filter((i) => !hung.has(`${i.type}/${i.slug}`)).length;
    return html`<h3>From “${fromSet.name}”</h3>
      <p class="muted small">${plural(works, 'work')}${items.length > works ? `, ${plural(items.length - works, 'other entry', 'other entries')} (as panels)` : ''}${items.length ? ` — ${waiting} still to hang` : ''}. Click one to place it in 3D, or hang them all at once.</p>
      ${items.length ? html`<p class="xp-set-strip">${items.slice(0, 8).map((i) => rowImg(i.image, i.type, i.slug))}${items.length > 8 ? html`<span class="muted small">+${String(items.length - 8)}</span>` : ''}</p>
        <p><button type="button" class="secondary xp-pick-open">Choose from the ${fromSet.kind}…</button></p>
        <p>${waiting ? html`<button type="button" class="secondary xp-hang-all">Hang the ${plural(waiting, 'entry', 'entries')} along the walls</button>` : ''}
        <button type="button" class="link-button xp-other-set">Another set or board</button></p>` : html`<p><button type="button" class="link-button xp-other-set">Another set or board</button></p>`}
      ${setMsg ? html`<p class="small xp-set-msg" role="status">${setMsg}</p>` : ''}`;
  }
  function openPick(back: HTMLElement | null) {
    if (!fromSet) return;
    pickBack = back; pickEl.hidden = false;
    render(pickEl, html`<div class="xp-pick-box"><div class="xp-pick-head"><h3>${fromSet.name}</h3>
        <input type="search" class="xp-pick-q" placeholder="Filter…" aria-label="Filter the entries">
        <button type="button" class="link-button xp-pick-close">Close</button></div>
      <p class="muted small xp-pick-note">Click one, then the wall (or the floor, for sculpture) where it goes — or drag it straight onto a wall.</p>
      <ul class="xp-pick-grid"></ul>
      <div class="xp-pick-foot"></div></div>`);
    pickEl.querySelector('.xp-pick-close')!.addEventListener('click', closePick);
    const q = pickEl.querySelector<HTMLInputElement>('.xp-pick-q')!;
    q.addEventListener('input', drawPick);
    drawPick();
    q.focus();
  }
  function drawPick() {
    if (!fromSet || pickEl.hidden) return;
    const grid = pickEl.querySelector<HTMLElement>('.xp-pick-grid')!; const foot = pickEl.querySelector<HTMLElement>('.xp-pick-foot')!;
    const words = fold(pickEl.querySelector<HTMLInputElement>('.xp-pick-q')!.value).split(/\s+/).filter(Boolean);
    const hung = hungRefs();
    const shownItems = fromSet.items.map((i, n) => ({ i, n })).filter(({ i }) => { const t = fold(`${i.name} ${i.subtitle ?? ''} ${KIND[i.type] ?? ''}`); return words.every((w) => t.includes(w)); });
    render(grid, html`${shownItems.map(({ i, n }) => { const isHung = hung.has(`${i.type}/${i.slug}`); return html`<li><button type="button" class="xp-set-work${isHung ? ' xp-hung' : ''}" data-setwork="${String(n)}" draggable="${ro ? 'false' : 'true'}">
        ${rowImg(i.image, i.type, i.slug)}
        <span class="xp-set-text"><b>${i.name}</b><span class="muted small">${KIND[i.type] ?? i.type}${i.subtitle ? ` · ${i.subtitle}` : ''}</span></span>${isHung ? html`<span class="xp-hung-tag small">hung</span>` : ''}</button></li>`; })}
      ${shownItems.length ? '' : html`<li class="muted small">Nothing matches.</li>`}`);
    const waiting = fromSet.items.filter((i) => !hung.has(`${i.type}/${i.slug}`)).length;
    render(foot, html`<span class="muted small">${plural(fromSet.items.length, 'entry', 'entries')}, ${String(waiting)} still to hang</span>
      ${waiting ? html`<button type="button" class="secondary xp-pick-all">Hang the ${plural(waiting, 'entry', 'entries')} along the walls</button>` : ''}`);
    foot.querySelector('.xp-pick-all')?.addEventListener('click', () => { closePick(); void hangSet(); });
    grid.querySelectorAll<HTMLButtonElement>('[data-setwork]').forEach((b) => {
      const i = fromSet!.items[Number(b.dataset.setwork)];
      b.addEventListener('click', () => { closePick(); void placeEntry(asHit(i)); });
      b.addEventListener('dragstart', (e) => {
        dragged = asHit(i); e.dataTransfer?.setData(DRAG_TYPE, 'set'); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
        // out of the way once the drag has started, so the wall under it can be reached
        requestAnimationFrame(() => { pickEl.dataset.dragging = '1'; });
      });
      b.addEventListener('dragend', () => { delete pickEl.dataset.dragging; if (!pickEl.hidden && dropped) closePick(); dropped = false; });
    });
  }
  async function hangSet() {
    if (!fromSet) return;
    if (!plan.walls.length) { setMsg = 'Draw the walls first — or start from one of the shapes.'; drawPanel(); return; }
    const hung = hungRefs();
    const todo = fromSet.items.filter((i) => !hung.has(`${i.type}/${i.slug}`));
    setMsg = `Looking up ${plural(todo.length, 'entry', 'entries')} — sizes, pictures, texts…`; drawPanel();
    const got: ToHang[] = [];
    for (let k = 0; k < todo.length; k += 6) got.push(...await Promise.all(todo.slice(k, k + 6).map((i) => toHang(asHit(i)))));
    // the works first, in the set's order, then the panels about the other entries
    const r = hangAll(plan, [...got.filter((x) => !x.panel), ...got.filter((x) => x.panel)]);
    plan.items.push(...r.items);
    setMsg = `Hung ${plural(r.items.length, 'entry', 'entries')}.${r.left.length ? ` Not hung: ${r.left.map((x) => `“${x.entry.title}” (${x.why})`).join('; ')}.` : ''}`;
    changed(true); ed.redraw(); if (scene && view === '3d') rebuild3d(); drawPanel();
  }
  if (opts.from) { const ref = opts.from; queueMicrotask(() => { void loadSet(ref); }); }   // once the planner is set up

  const PASSAGE_CHOICES = [
    { key: 'sia', label: '1.8 m — SIA 500, wheelchairs pass each other', v: 1.8 },
    { key: 'busy', label: '3 m — busy, with groups', v: 3 },
    { key: 'own', label: 'Own width…', v: null },
  ] as const;
  let ownPassage = false;
  const passageChoice = () => {
    const v = plan.passage ?? PASSAGE;
    return ownPassage ? 'own' : PASSAGE_CHOICES.find((c) => c.v === v)?.key ?? 'own';
  };
  const issueList = (list: Issue[]) => (list.length ? html`<ul class="xp-issues">${list.map((x) => html`<li><button type="button" class="link-button" data-goto="${x.id}">${x.text}</button></li>`)}</ul>` : '');
  const MAT_SWATCHES = ['#ffffff', '#f7f4ec', '#efe8d8', '#d9d4ca', '#8c8a86', '#1f1d1b'];
  const OUTSIDE: Record<Outside, string> = { park: 'A park with trees', city: 'A city', court: 'A courtyard', sky: 'Only the sky' };
  const SENS: Record<Sensitivity, string> = SENS_NAME;
  const FRAMES = FRAME_NAME as Record<FrameStyle, string>;

  function lightLine(it: Item): Html {
    const lx = luxOf(plan, it);
    const over = lx.total > lx.limit * 1.15;
    const sun = ({ ...LIGHT, ...plan.light }).daylight > 0 ? sunHours(plan, it) : [];
    const ex = exposure(plan, it); const [o0, o1] = plan.open ?? OPEN;
    const exOver = ex.limit !== null && ex.luxHours > ex.limit * 1.05;
    return html`<p class="small${over ? ' flash' : ''}">≈ <b>${Math.round(lx.total)} lux</b> on it (room ${Math.round(lx.room)}${lx.spot ? `, spotlight ${Math.round(lx.spot)}` : ''}) — at most ${lx.limit} lux for it.${over ? ' Too much.' : ''}</p>
      <p class="small${exOver ? ' flash' : ''}">In a year ≈ <b>${lxh(ex.luxHours)}</b> (${hour(o0)}–${hour(o1)}, ${plan.days ?? DAYS} days)${ex.limit !== null ? ` — at most ${lxh(ex.limit)} for it${exOver ? ': too much — less light, shorter hours, or show it for part of the year' : ''}` : ' — no yearly limit for it'}.${ex.sunHours ? html` <b>Plus ${ex.sunHours} h of direct sun a day while open.</b>` : ''}</p>
      ${sun.length ? html`<p class="small flash">Direct sunlight ${sun.join(', ')}.</p>` : ''}`;
  }

  function drawPanel() {
    let body: Html;
    const item = sel?.kind === 'item' ? plan.items.find((x) => x.id === sel!.id) : undefined;
    const wall = sel?.kind === 'wall' ? plan.walls.find((x) => x.id === sel!.id) : undefined;
    const op = sel?.kind === 'opening' ? plan.openings.find((x) => x.id === sel!.id) : undefined;
    const room = sel?.kind === 'room' ? plan.rooms.find((x) => x.id === sel!.id) : undefined;
    const del = ro ? '' : html`<p><button type="button" class="link-button danger xp-del">Delete</button></p>`;
    if (wall) {
      const mine = issues.filter((x) => x.id === wall.id || x.also === wall.id || plan.items.some((it) => it.id === x.id && isWallItem(it) && it.wall === wall.id));
      body = html`<h3>${wall.free ? 'Free-standing wall' : 'Wall'} ${plan.walls.indexOf(wall) + 1}</h3>
        <p class="muted small">${(Math.round(len(wall) * 100) / 100).toFixed(2)} m long — drag its ends in the floor plan.</p>
        ${num('Thickness', 't', wall.t, 0.01)}${num('Height', 'h', wall.h, 0.1, 'm', 0, `${wallHeight(plan, { ...wall, h: undefined }).toFixed(2)} (rooms)`)}
        ${colour('Colour, one side', 'color', wallColour(plan, wall, 1))}${colour('Colour, other side', 'color2', wallColour(plan, wall, -1))}
        ${!ro && (wall.color || wall.color2) ? html`<p class="small"><button type="button" class="link-button xp-wall-default">Back to the walls' colour</button> <span class="muted">(set for the whole plan)</span></p>` : ''}
        ${ro ? '' : html`<p><button type="button" class="secondary xp-paint-room">Paint the whole room this colour</button></p>`}
        ${check('A picture rail (works hang on wires)', 'rail', wall.rail)}
        ${issueList(mine)}${del}`;
    } else if (op) {
      body = html`<h3>${op.kind === 'window' ? 'Window' : op.kind === 'door' ? 'Door' : 'Opening'}</h3>
        <label class="xp-field"><span>Kind</span><select data-kind${ro ? ' disabled' : ''}>${(['door', 'opening', 'window'] as const).map((k) => html`<option value="${k}"${op.kind === k ? ' selected' : ''}>${k}</option>`)}</select></label>
        ${num('Width', 'w', op.w)}${num('Height', 'h', op.h)}${op.kind === 'window' ? num('Sill height', 'sill', op.sill ?? 0.9) : ''}${del}`;
    } else if (room) {
      body = html`<h3>Room</h3><label class="xp-field xp-block"><span>Name</span><input type="text" data-txt="name" value="${room.name}" maxlength="120"${ro ? ' disabled' : ''}></label>
        ${num('Ceiling height', 'h', room.h, 0.1, 'm', 0, `${plan.wallHeight} (all rooms)`)}
        <p class="muted small">Leave it empty for the height of all rooms. Walls between rooms of different heights take the higher one.</p>${del}`;
    } else if (item) {
      body = itemPanel(item, del);
    } else {
      body = tabBody(tab);
    }
    // the tabs: always there; with something selected the tab it belongs to is marked, and a click on a tab leaves it
    const tabs: [PanelTab, string][] = [['rooms', 'Rooms'], ...(!ro && opts.id ? [['image', 'Plan image'] as [PanelTab, string]] : []), ['works', 'Works'], ['visitors', 'Visitors & route'], ['checks', `Checks${issues.length ? ` (${issues.length})` : ''}`]];
    const shownTab: PanelTab = item ? (item.kind === 'visitor' || item.kind === 'bench' || item.kind === 'barrier' ? 'visitors' : item.kind === 'skylight' || item.kind === 'light' || item.kind === 'stair' ? 'rooms' : 'works') : sel ? 'rooms' : tab;
    tab = shownTab;   // a click beside it then opens the tab the selection belonged to
    render(ptabs, html`${tabs.map(([k, l]) => html`<button type="button" role="tab" class="xp-ptab${k === 'checks' && issues.length ? ' xp-ptab-warn' : ''}" data-ptab="${k}" aria-selected="${k === shownTab ? 'true' : 'false'}"${sel ? ' data-left="1"' : ''}>${l}</button>`)}`);
    ptabs.querySelectorAll<HTMLButtonElement>('[data-ptab]').forEach((b) => b.addEventListener('click', () => {
      tab = b.dataset.ptab as PanelTab;
      if (sel) { sel = null; ed.select(null); scene?.select(null); }
      drawPanel();
    }));
    if (!sel) homeTab = tab;
    findBox.hidden = ro || !!sel || tab !== 'works';
    if (sel) body = html`<p class="xp-back"><button type="button" class="link-button xp-back-btn" title="Esc">← Back</button></p>${body}`;
    render(pbody, body);
    pbody.querySelector('.xp-back-btn')?.addEventListener('click', deselect);
    pbody.querySelector<HTMLInputElement>('.xp-floor-name')?.addEventListener('change', (e) => {
      const f = full.floors?.find((x) => x.id === active); const v = (e.target as HTMLInputElement).value.trim().slice(0, 60);
      if (f && v) { f.name = v; changed(true); drawFloors(); }
    });
    pbody.querySelector('.xp-floor-del')?.addEventListener('click', () => {
      const name = levelName(full, active);
      void ask(`Delete the ${name.toLowerCase()} with everything on it — its walls, rooms, works and objects? Ctrl+Z brings it back.`, { ok: 'Delete the floor', danger: true }).then((yes) => {
        if (!yes) return;
        syncView(); const gone = active; active = GROUND; removeLevel(full, gone); refreshView();
        sel = null; ed.select(null); scene?.select(null); changed(true); ed.redraw(); drawFloors(); drawPanel(); if (scene && view === '3d') rebuild3d();
      });
    });
    drawPick();
    wirePanel(item, wall, op, room);
  }
  function tabBody(t: PanelTab): Html {
    const L = { ...LIGHT, ...plan.light };
    if (t === 'rooms') {
      const ls = levels(full);
      return html`${ls.length > 1 ? html`<h3>${levelName(full, active)}</h3>
        ${active === GROUND ? html`<p class="muted small">The ground floor. Floors above it are reached by stairs placed on the floor below them.</p>`
          : html`<label class="xp-field xp-block"><span>Name</span><input type="text" class="xp-floor-name" value="${levelName(full, active)}" maxlength="60"${ro ? ' disabled' : ''}></label>
            ${ro ? '' : html`<p><button type="button" class="link-button danger xp-floor-del">Delete this floor…</button></p>`}`}` : ''}
        <h3>Rooms</h3>
        ${num(ls.length > 1 ? 'Room height on this floor' : 'Room height', 'wallHeight', plan.wallHeight, 0.1)}${num('Roof thickness', 'roof', plan.roof ?? ROOF, 0.05, 'm', 0)}
        ${colour('Walls', 'wallColor', plan.wallColor ?? WALL_COLOR)}
        ${!ro && plan.walls.some((w) => w.color || w.color2) ? html`<p class="small muted">Walls painted on their own keep their colour (a wall's panel: “Back to the walls' colour”). <button type="button" class="link-button xp-walls-all">Give every wall this colour</button></p>` : ''}
        ${colour('Floor', 'floorColor', plan.floorColor ?? FLOOR_COLOR)}${colour('Ceiling', 'ceilingColor', plan.ceilingColor ?? CEILING_COLOR)}
        ${select('Outside the windows', 'outside', plan.outside ?? 'park', OUTSIDE)}
        <p class="muted small">Click a wall, a door or a room's name in the floor plan for its own settings.</p>
        <h3>Light</h3>
        ${slider('Brightness', 'ambient', L.ambient, 0, 2.5, 0.05, `${Math.round(L.ambient * 100)} %`)}
        ${slider('Warmth', 'kelvin', L.kelvin, 2200, 6500, 100, `${L.kelvin} K`)}
        ${slider('Daylight', 'daylight', L.daylight, 0, 2.5, 0.05, L.daylight ? `${Math.round(L.daylight * 100)} %` : 'off')}
        ${slider('Time of day', 'hour', L.hour, 5, 21, 0.25, hour(L.hour))}
        <p class="xp-buttons"><button type="button" class="secondary xp-day" aria-pressed="false">▶ Play the day</button> <span class="xp-day-now small"></span></p>
        ${slider('Spotlights', 'spots', L.spots, 0, 2.5, 0.05, L.spots ? `${Math.round(L.spots * 100)} %` : 'off')}
        <p class="muted small">Spotlights give each work as much light as it may have (50 lux for works on paper, 200 for paintings, 300 for stone and metal) beside the room's light; 100 % = exactly that. Daylight comes in through the windows and skylights only; the sun rises on the plan's right (east) and stands below it (south) at noon.</p>
        <h4>Opening hours</h4>
        <div class="xp-field"><span>Open</span><input type="number" class="xp-open" data-open="0" min="0" max="24" step="0.5" value="${(plan.open ?? OPEN)[0]}"${ro ? ' disabled' : ''} aria-label="Opens at (hour)">–<input type="number" class="xp-open" data-open="1" min="0" max="24" step="0.5" value="${(plan.open ?? OPEN)[1]}"${ro ? ' disabled' : ''} aria-label="Closes at (hour)"><span class="muted">h</span></div>
        <label class="xp-field"><span>Days a year</span><input type="number" class="xp-days" min="1" max="366" step="1" value="${plan.days ?? DAYS}"${ro ? ' disabled' : ''}></label>
        <p class="muted small">For the light each work gets in a year (lux hours, in its panel and the checks): works on paper, textiles and photographs at most 150,000 lx·h — the most fugitive only 15,000 —, paintings 600,000 (CIE 157:2004).</p>`;
    }
    if (t === 'image') {
      return html`<h3>Floor plan image</h3>
        ${plan.underlay ? html`<label class="xp-field xp-slider"><span>Faintness</span><input type="range" class="xp-uop" min="0.05" max="1" step="0.05" value="${plan.underlay.opacity ?? 0.5}"><span class="xp-val">${Math.round((plan.underlay.opacity ?? 0.5) * 100)} %</span></label>
          <p class="small muted">${plan.underlay.w.toFixed(1)} × ${plan.underlay.h.toFixed(1)} m as it lies now.</p>
          <p class="xp-buttons"><button type="button" class="secondary xp-ucal">Set the scale…</button> <button type="button" class="secondary xp-umove">Move it</button>
            <button type="button" class="link-button xp-upick">Another image…</button> <button type="button" class="link-button danger xp-uoff">Remove</button></p>`
          : html`<p class="small muted">A scan or a photo of a real building's plan, faint under the drawing: set its scale with two points whose distance you know, then draw the walls over it.</p>
            <p><button type="button" class="secondary xp-upick">Trace over a floor plan image…</button></p>`}`;
    }
    if (t === 'visitors') {
      const order = routeRooms(plan);
      const visitors = plan.items.filter((x) => x.kind === 'visitor').length;
      return html`<h3>Space for visitors</h3>
        <label class="xp-field xp-block"><span>Passages at least</span><select data-passage${ro ? ' disabled' : ''}>${PASSAGE_CHOICES.map((c) => html`<option value="${c.key}"${c.key === passageChoice() ? ' selected' : ''}>${c.label}</option>`)}</select></label>
        ${passageChoice() === 'own' ? num('Own width', 'passage', plan.passage ?? PASSAGE, 0.1) : ''}
        ${num('Narrower only for', 'narrow', plan.narrow ?? NARROW, 0.1)}
        <p class="muted small">Where walls, plinths, vitrines, benches or barriers leave less space than that for longer than a passage — a corridor, a free wall too near another, a vitrine too near a wall —, the checks warn. SIA 500: 1.8 m lets wheelchairs pass each other; a busy exhibition with groups needs about 3 m.</p>
        <h3>Route</h3>
        ${plan.rooms.length ? html`<ol class="xp-route-list">${order.map((r, i) => html`<li><span>${r.name}</span>${ro ? '' : html`<span><button type="button" class="link-button" data-up="${r.id}"${i === 0 ? ' disabled' : ''} aria-label="Earlier">↑</button><button type="button" class="link-button" data-down="${r.id}"${i === order.length - 1 ? ' disabled' : ''} aria-label="Later">↓</button></span>`}</li>`)}</ol>
          ${check('Show the route', 'showRoute', plan.showRoute)}
          <p><button type="button" class="secondary xp-tour-start">Walk the route in 3D</button></p>` : html`<p class="muted small">Name the rooms in the floor plan (the Room tool) — the route leads through them in an order you set here.</p>`}
        <h3>Visitors <span class="muted">(${visitors})</span></h3>
        <p class="muted small">Scale figures — adults, children, wheelchair users — to judge the rooms by; in 3D they stroll from work to work.</p>
        ${ro ? '' : html`<p><button type="button" class="secondary xp-crowd">Add visitors…</button>${visitors ? html` <button type="button" class="link-button danger xp-crowd-off">Remove all</button>` : ''}</p>`}`;
    }
    if (t === 'checks') {
      return html`<h3>Checks <span class="muted">(${issues.length})</span></h3>
        ${issues.length ? issueList(issues) : html`<p class="muted small">Nothing to point out: spacing, walls, doors, light and sun are fine.</p>`}`;
    }
    const works = worksAll(full);
    const panels = panelsAll(full);
    const whereOf = (it: WallItem) => {
      const w = full.walls.find((x) => x.id === it.wall); if (!w) return '';
      const q = levelPlan(full, w.floor ?? GROUND); const fl = levels(full).length > 1 ? `${levelName(full, w.floor ?? GROUND)} · ` : '';
      return `${fl}${sideRoom(q, w, it.side, it.at)?.name ?? 'Outside'} · wall ${q.walls.indexOf(w) + 1}`;
    };
    return html`${ro ? '' : setSection()}
      <h3>Works <span class="muted">(${works.length})</span></h3>
      ${works.length ? html`<ol class="xp-works">${works.map((w) => html`<li><button type="button" class="link-button" data-goto="${w.item.id}">${w.entry.title}</button><span class="muted small">${w.entry.meta?.artist ?? w.entry.subtitle ?? ''} · ${w.where}</span></li>`)}</ol>`
        : html`<p class="muted small">None yet — search above, or pick a study set or board.</p>`}
      ${panels.length ? html`<h3>Panels about entries <span class="muted">(${panels.length})</span></h3>
        <ol class="xp-works">${panels.map((p) => html`<li><button type="button" class="link-button" data-goto="${p.id}">${p.entry!.title}</button><span class="muted small">${KIND[p.entry!.ref.split('/')[0] as EntityType] ?? ''} · ${whereOf(p)}</span></li>`)}</ol>` : ''}
      ${num('Space between works', 'gap', plan.gap ?? GAP, 0.05)}
      ${works.length ? html`<p><button type="button" class="secondary xp-csv">Download the checklist (CSV)</button></p>` : ''}
      <p><button type="button" class="secondary xp-print">Print or save as PDF</button></p>
      <p class="muted small">Floor plan, an elevation of every wall with measurements for hanging, and the checklist with lenders.</p>`;
  }
  function itemPanel(it: Item, del: Html | string): Html {
    const NAME: Record<Item['kind'], string> = { work: 'Work', text: 'Room text', label: 'Label', plinth: 'Plinth', vitrine: 'Vitrine', bench: 'Bench', barrier: 'Barrier', skylight: 'Skylight', light: 'Ceiling light', visitor: 'Visitor', stair: 'Stair' };
    const own = it.entry && !it.entry.image && it.entry.ref.startsWith('artwork/') ? ownThumb(it.entry.ref.slice(8)) : null;
    const entryLine = it.entry ? html`<p class="xp-entry">${it.entry.image ? html`<img src="${it.entry.image}" alt="" crossorigin="anonymous">` : own ? html`<img class="own-image" src="${own}" alt="" title="your reference image (private)">` : ''}<a href="${it.entry.url ?? '#'}" target="_blank" rel="noopener">${it.entry.title}</a><span class="muted small">${it.entry.meta?.artist ?? it.entry.subtitle ?? ''}</span></p>` : '';
    const mine = issueList(issues.filter((x) => x.id === it.id));
    const ownNote = own ? html`<p class="muted small xp-own-note">Shown with your reference image — only you see it; anyone else sees this work without a picture.</p>` : '';
    const spot = check('A spotlight on it', 'spot', it.spot);
    if (isWallItem(it)) {
      if (it.kind === 'work') {
        const f = frameOf(it);
        return html`<h3>${NAME[it.kind]}</h3>${entryLine}${ownNote}${mine}
          ${it.guessed ? html`<p class="small flash">Its size isn't recorded: shown at a guess — set it here.</p>` : ''}
          ${numCm('Width', 'w', it.w)}${numCm('Height', 'h', it.h)}${num('Centre above the floor', 'y', it.y, 0.01)}
          <h4>Frame</h4>
          ${select('Frame', 'frame.style', f.style, FRAMES)}
          ${f.style !== 'none' ? numCm('Frame width', 'frame.w', f.w) : ''}
          ${numCm('Mount (passe-partout)', 'frame.mat', f.mat ?? 0)}
          ${f.mat ? colour('Mount colour', 'frame.matColor', f.matColor ?? '#f7f4ec', MAT_SWATCHES) : ''}
          <p class="muted small">Outside: ${Math.round(outerOf(it).w * 100)} × ${Math.round(outerOf(it).h * 100)} cm.</p>
          <h4>Light</h4>
          ${select('Sensitivity to light', 'sens', sensOfItem(it), SENS)}
          ${spot}${it.spot ? num('Spotlight', 'lux', it.lux, 10, 'lux', 0, 'as allowed') : ''}
          ${lightLine(it)}
          ${!ro ? html`<p><button type="button" class="secondary xp-label-for">Add its label beside it</button>
            <button type="button" class="secondary xp-centre">Centre at ${CENTRE_HEIGHT.toFixed(2)} m</button></p>` : ''}${del}`;
      }
      let draftBox: Html | string = it.kind !== 'text' ? '' : it.draft
        ? html`<div class="xp-draft"><b>Draft</b> — written from the records of the works in this room. Read it, change what it needs, then: ${ro ? '' : html`<button type="button" class="secondary xp-draft-ok">Checked — not a draft any more</button>`}</div>`
        : ro ? '' : html`<p><button type="button" class="secondary xp-draft-make">Draft it from the works in this room</button></p>`;
      if (it.kind === 'text' && it.entry) draftBox = html`${entryLine}<p class="muted small">A panel about this entry: its picture, name and a few lines from its record — change the text as it should read.</p>`;
      return html`<h3>${it.kind === 'text' && it.entry ? 'Panel' : NAME[it.kind]}</h3>${mine}${draftBox}
        ${numCm('Width', 'w', it.w)}${numCm('Height', 'h', it.h)}${num('Centre above the floor', 'y', it.y, 0.01)}
        <label class="xp-field xp-block"><span>Heading</span><textarea data-txt="title" rows="2" maxlength="300"${ro ? ' disabled' : ''}>${it.title ?? ''}</textarea></label>
        <label class="xp-field xp-block"><span>Text</span><textarea data-txt="text" rows="6" maxlength="8000"${ro ? ' disabled' : ''}>${it.text ?? ''}</textarea></label>
        <p class="xp-fit small" aria-live="polite">${fitLine(it)}</p>
        <div class="xp-field xp-seg"><span>Text size</span><span class="seg" role="group" aria-label="Text size">
          <button type="button" data-tsize="" aria-pressed="${String(!it.size)}" title="As large as fits on the ${it.kind === 'label' ? 'label' : 'panel'}"${ro ? ' disabled' : ''}>Fit</button>
          ${TEXT_SIZES.map((z) => html`<button type="button" data-tsize="${String(z.k)}" aria-pressed="${String(it.size === z.k)}"${ro ? ' disabled' : ''}>${z.label}</button>`)}</span></div>
        <div class="xp-field xp-seg"><span>Align</span><span class="seg" role="group" aria-label="Align">
          <button type="button" data-align="left" aria-pressed="${String(it.align !== 'center')}"${ro ? ' disabled' : ''}>Left</button>
          <button type="button" data-align="center" aria-pressed="${String(it.align === 'center')}"${ro ? ' disabled' : ''}>Centred</button></span></div>
        ${colour('Panel', 'color', it.color ?? '#ffffff')}
        ${colour('Text colour', 'ink', it.ink ?? inkOn(it.color), INKS)}
        ${ro ? '' : html`<p class="small muted xp-ink-auto">${it.ink ? html`<button type="button" class="link-button" data-ink-auto>Automatic</button> (dark on light panels, white on dark ones)` : 'Automatic: dark on light panels, white on dark ones — or pick a colour.'}</p>`}
        ${spot}${del}`;
    }
    const turned = num('Turned', 'rot', turnOf(it.rot ?? 0), 15, '°', -360);
    if (it.kind === 'visitor') {
      const who = whoOf(it);
      return html`<h3>Visitor</h3>
        <label class="xp-field xp-block"><span>Who</span><select data-who${ro ? ' disabled' : ''}>${(Object.keys(WHO) as Who[]).map((k) => html`<option value="${k}"${k === who ? ' selected' : ''}>${WHO[k].name}</option>`)}</select></label>
        ${num(who === 'wheelchair' ? 'Height, seated' : 'Height', 'h', it.h, 0.01)}${turned}${colour('Clothes', 'color', it.color ?? VISITOR_COLORS[0], VISITOR_COLORS)}
        <p class="muted small">A scale figure to judge the rooms by; drag it, or turn it to face a work.${who !== 'adult' ? ` With ${who === 'child' ? 'a child' : 'a wheelchair user'} in the plan, the checks look at the heights of vitrines${who === 'wheelchair' ? ' and of texts and labels' : ''} for them; “Walk as” in 3D shows the rooms from their eye height.` : ''}</p>${del}`;
    }
    if (it.kind === 'bench' || it.kind === 'barrier') {
      return html`<h3>${NAME[it.kind]}</h3>${num(it.kind === 'barrier' ? 'Length' : 'Width', 'w', it.w)}${it.kind === 'bench' ? num('Depth', 'd', it.d) : ''}${num('Height', 'h', it.h)}${turned}
        ${colour(it.kind === 'barrier' ? 'Rope' : 'Seat', 'color', it.color ?? (it.kind === 'barrier' ? '#7a1f1f' : '#8a6a4a'), it.kind === 'barrier' ? ['#7a1f1f', '#23395b', '#1f1d1b', '#2f4a3a', '#c9a96e'] : ['#8a6a4a', '#c9a96e', '#3d3d3f', '#f4f2ee', '#5d7a64'])}${del}`;
    }
    if (it.kind === 'light') {
      const H = roomHeight(plan, roomAt(plan, it)); const z = Math.max(0.5, H - it.h);
      const below = (LAMP * ({ ...LIGHT, ...plan.light }).ambient * H * (it.power ?? 1)) / z ** LAMP_DECAY / LUX_K;
      const rank = lamps(plan).findIndex((l) => l.id === it.id);
      return html`<h3>Ceiling light</h3>
        ${num('Brightness', 'power', it.power ?? 1, 0.1, '× a room lamp', 0.1)}${num('Hangs below the ceiling', 'h', it.h, 0.05)}${num('Size', 'w', it.w, 0.05)}
        <p class="muted small">≈ ${Math.round(below)} lux straight below it on the floor, beside the room's soft light (Brightness under Rooms scales every light).${rank < 0 ? html` <b class="flash">Not lit: at most ${String(MAX_LAMPS)} lights in all light the rooms.</b>` : ''}</p>
        <p class="muted small">A room with its own lights loses the lamp it had by itself; set as many as it needs. Hanging lower makes it a pendant.</p>${del}`;
    }
    if (it.kind === 'stair') return stairPanel(it, turned, mine, del);
    if (it.kind === 'skylight') {
      return html`<h3>Skylight</h3>${num('Width', 'w', it.w)}${num('Depth', 'd', it.d)}${turned}
        <p class="muted small">An opening in the ceiling above: daylight falls in through it (Daylight and Time of day under Rooms).</p>${del}`;
    }
    const v = it.kind === 'vitrine' ? layoutVitrine(it) : null;
    return html`<h3>${NAME[it.kind]}</h3>${entryLine}${ownNote}${mine}
      ${num('Width', 'w', it.w, 0.05)}${num('Depth', 'd', it.d, 0.05)}${num('Height', 'h', it.h, 0.05)}${turned}
      ${it.kind === 'plinth' && it.work ? html`${numCm('Work: width', 'work.w', it.work.w)}${numCm('Work: height', 'work.h', it.work.h)}${numCm('Work: depth', 'work.d', it.work.d)}` : ''}
      ${it.kind === 'plinth' && !ro ? html`<p><button type="button" class="secondary xp-put">${it.entry ? 'Put another work on it' : 'Put a work on it'}</button></p>` : ''}
      ${it.kind === 'vitrine' ? html`<p class="small">In it, at their real size${v && !v.fits ? html` — <b class="flash">they don't fit</b>` : ''}:</p>
        <ul class="xp-in">${(it.entries ?? []).map((e, i) => html`<li>${e.title} <span class="muted small">${e.size ? `${Math.round(e.size.w * 100)} × ${Math.round(e.size.h * 100)} cm${e.size.guessed ? ' (guessed)' : ''}` : 'size unknown'}</span>${ro ? '' : html` <button type="button" class="link-button" data-out="${i}">remove</button>`}</li>`)}</ul>
        ${ro ? '' : html`<p><button type="button" class="secondary xp-put">+ Add an entry</button>${v && !v.fits ? html` <button type="button" class="secondary xp-fit">Make it fit</button>` : ''}</p>`}` : ''}
      ${it.entry || it.entries?.length ? html`${select('Sensitivity to light', 'sens', sensOfItem(it), SENS)}` : ''}
      ${spot}${it.spot ? num('Spotlight', 'lux', it.lux, 10, 'lux', 0, 'as allowed') : ''}
      ${it.entry || it.entries?.length ? lightLine(it) : ''}${del}`;
  }
  /** a stair (owner 2026-12-14: "wide, several options"): its kind from six, drawn small; its width; how it climbs */
  function stairPanel(it: FloorItem, turned: Html, mine: Html | string, del: Html | string): Html {
    const style = it.stair ?? 'straight'; const s = stairOf(it);
    const up = levelAbove(full, floorOfItem(full, it));
    const icon = (k: StairStyle) => {
      const sh = stairShape(k, 2.4, it.h, false); const sc = 40 / Math.max(sh.w, sh.d);
      const pts = (poly: { x: number; y: number }[]) => poly.map((q) => `${(24 + q.x * sc).toFixed(1)},${(24 + q.y * sc).toFixed(1)}`).join(' ');
      return html`<svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true">${sh.treads.map((t) => html`<polygon points="${pts(t.poly)}"${t.landing ? ' class="landing"' : ''}/>`)}</svg>`;
    };
    return html`<h3>Stair</h3>${mine}
      <div class="xp-stair-styles" role="radiogroup" aria-label="Kind of stair">${STAIR_STYLES.map((k) => html`<button type="button" role="radio" class="xp-stair-style" data-stair="${k}" aria-checked="${k === style ? 'true' : 'false'}" title="${STAIR_HINT[k]}"${ro ? ' disabled' : ''}>${icon(k)}<span>${STAIR_NAME[k]}</span></button>`)}</div>
      <p class="muted small">${STAIR_HINT[style]}</p>
      ${num('Width of the flight', 'flight', it.flight ?? STAIR_WIDTH, 0.1)}${turned}
      ${style === 'straight' ? '' : check('Mirrored (turns the other way)', 'flip', it.flip)}
      <p class="small">${up ? html`Up to the <b>${up.name.toLowerCase()}</b>: ${String(s.n)} steps of ${(s.riser * 100).toFixed(1)} cm, ${it.h.toFixed(2)} m in all.`
        : html`<b class="flash">No floor above yet</b> — it climbs ${it.h.toFixed(2)} m into nothing.`} Takes ${s.w.toFixed(2)} × ${s.d.toFixed(2)} m of floor; the hole it needs is cut into the floor above.</p>
      ${!up && !ro ? html`<p><button type="button" class="secondary xp-floor-up">+ Add a floor above (with the outer walls)</button></p>` : ''}
      <p class="muted small">At least 1.2 m wide for a museum's visitors; 2.4 m lets two groups pass. Steps at most 17 cm high, 31 cm deep.</p>${del}`;
  }
  function wirePanel(item: Item | undefined, wall: Plan['walls'][number] | undefined, op: Plan['openings'][number] | undefined, room: Plan['rooms'][number] | undefined) {
    panel.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) => b.addEventListener('click', () => {
      // on another floor (the works and the checks list every floor's): that floor first
      const id = b.dataset.goto!;
      const onFull = full.items.find((x) => x.id === id); const wallFull = full.walls.find((x) => x.id === id);
      const f = onFull ? floorOfItem(full, onFull) : wallFull ? (wallFull.floor ?? GROUND) : active;
      if (f !== active) setFloor(f);
      const w = plan.walls.find((x) => x.id === b.dataset.goto);
      if (w) { sel = { kind: 'wall', id: w.id }; ed.select(sel); drawPanel(); return; }
      const it = plan.items.find((x) => x.id === b.dataset.goto); if (!it) return;
      sel = { kind: 'item', id: it.id }; ed.select(sel); scene?.select(it.id); drawPanel();
    }));
    panel.querySelector('.xp-tour-start')?.addEventListener('click', () => { void tour(); });
    panel.querySelector<HTMLSelectElement>('[data-fromset]')?.addEventListener('change', (e) => { const v = (e.target as HTMLSelectElement).value; if (v) void loadSet(v.startsWith('board:') ? { board: v.slice(6) } : { set: { own: v.slice(4) } }); });
    panel.querySelector('.xp-other-set')?.addEventListener('click', () => { fromSet = null; setMsg = ''; drawPanel(); });
    panel.querySelector('.xp-hang-all')?.addEventListener('click', () => { void hangSet(); });
    panel.querySelector<HTMLButtonElement>('.xp-pick-open')?.addEventListener('click', (e) => openPick(e.currentTarget as HTMLElement));
    panel.querySelector('.xp-print')?.addEventListener('click', (e) => {
      const b = e.target as HTMLButtonElement; b.disabled = true; b.textContent = 'Preparing…';
      void import('./print').then(({ printPlan }) => printPlan(full, opts.title?.() ?? 'Exhibition', metaFor))
        .finally(() => { b.disabled = false; b.textContent = 'Print or save as PDF'; });
    });
    panel.querySelector('.xp-csv')?.addEventListener('click', () => {
      void Promise.all(worksAll(full).map(async (w) => { if (!w.entry.meta) w.entry.meta = (await metaFor(w.entry)) ?? undefined; return w; })).then((ws) => {
        const rows = [['No.', 'Artist', 'Title', 'Date', 'Medium', 'Size', 'Lender', 'Inv. no.', 'Where', 'Light (lux, at most)', 'Address'],
          ...ws.map((w, i) => { const m = w.entry.meta ?? {}; return [String(i + 1), m.artist ?? '', w.entry.title, m.date ?? '', m.medium ?? '', m.dims ?? '', m.lender ?? '', m.inv ?? '', w.where, String(LUX[sensOfItem(w.item)]), w.entry.url ? location.origin + w.entry.url : '']; })];
        const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n');
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv' })); a.download = 'checklist.csv'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
    });
    panel.querySelector('.xp-day')?.addEventListener('click', () => playDay());
    if (ro) return;
    // the floor plan image
    panel.querySelectorAll('.xp-upick').forEach((b) => b.addEventListener('click', pickUnderlay));
    panel.querySelector('.xp-ucal')?.addEventListener('click', () => { if (view !== 'plan') void show('plan'); ed.setTool('calibrate'); });
    panel.querySelector('.xp-umove')?.addEventListener('click', () => { if (view !== 'plan') void show('plan'); ed.setTool('underlay'); });
    panel.querySelector('.xp-uoff')?.addEventListener('click', () => {
      void ask('Remove the floor plan image? The walls drawn over it stay.', { ok: 'Remove', danger: true }).then((yes) => {
        if (!yes || !opts.id) return;
        void removeExhibitionUnderlay(opts.id).then(() => { delete plan.underlay; loadUnderlay(); changed(true); ed.redraw(); });
      });
    });
    const uop = panel.querySelector<HTMLInputElement>('.xp-uop');
    uop?.addEventListener('input', () => { if (!plan.underlay) return; plan.underlay.opacity = Number(uop.value); uop.nextElementSibling!.textContent = `${Math.round(Number(uop.value) * 100)} %`; ed.redraw(); });
    uop?.addEventListener('change', () => changed(true));
    // opening hours and days
    panel.querySelectorAll<HTMLInputElement>('.xp-open').forEach((inp) => inp.addEventListener('change', () => {
      const o = [...(plan.open ?? OPEN)] as [number, number]; const v = Math.max(0, Math.min(24, Number(inp.value)));
      if (!Number.isFinite(v)) return;
      o[Number(inp.dataset.open)] = v;
      if (o[0] < o[1]) plan.open = o; else { inp.value = String((plan.open ?? OPEN)[Number(inp.dataset.open)]); return; }
      changed(true);
    }));
    panel.querySelector<HTMLInputElement>('.xp-days')?.addEventListener('change', (e) => {
      const v = Math.round(Number((e.target as HTMLInputElement).value));
      if (v >= 1 && v <= 366) { plan.days = v; changed(true); }
    });
    // a room text from the records
    panel.querySelector('.xp-draft-make')?.addEventListener('click', (e) => {
      if (!item || item.kind !== 'text') return;
      const b = e.target as HTMLButtonElement; b.disabled = true; b.textContent = 'Reading the records…';
      void draftFor(item as WallItem).then((t) => {
        const it = item as WallItem;
        if (it.text && !it.text.startsWith('Write the text here')) {
          return ask('Replace the heading and text with the draft?', { ok: 'Replace' }).then((yes) => { if (yes) { Object.assign(it, t, { draft: true }); changed(true); } else drawPanel(); });
        }
        Object.assign(it, t, { draft: true }); changed(true);
        return undefined;
      }).catch((err: Error) => { b.disabled = false; b.textContent = err.message; });
    });
    panel.querySelector('.xp-draft-ok')?.addEventListener('click', () => { if (item && isWallItem(item)) { delete item.draft; changed(true); } });
    const target = (item ?? wall ?? op ?? room ?? plan) as unknown as Record<string, unknown>;
    /** frame.w → the work's frame (made from the default first) */
    const setKey = (key: string, v: unknown) => {
      if (key.startsWith('frame.') && item && item.kind === 'work') { item.frame = { ...frameOf(item), [key.slice(6)]: v }; return; }
      if (key.startsWith('work.') && item && item.kind === 'plinth' && item.work) { item.work[key.slice(5) as 'w' | 'h' | 'd'] = Math.max(0.02, Number(v)); return; }
      target[key] = v;
    };
    panel.querySelector<HTMLSelectElement>('[data-passage]')?.addEventListener('change', (e) => {
      const c = PASSAGE_CHOICES.find((x) => x.key === (e.target as HTMLSelectElement).value)!;
      ownPassage = c.key === 'own';
      if (c.v !== null) plan.passage = c.v;
      changed(true); ed.redraw(); drawPanel();
    });
    panel.querySelectorAll<HTMLInputElement>('[data-num]').forEach((inp) => inp.addEventListener('change', () => {
      const key = inp.dataset.num!;
      // an emptied optional field (a wall's or room's own height, a spotlight's lux) goes back to the default
      if (inp.value === '' && ['h', 'lux'].includes(key) && (wall || room || key === 'lux')) { delete target[key]; changed(true); ed.redraw(); return; }
      const v = Number(inp.value); if (!Number.isFinite(v)) return;
      if (key === 'rot') { setKey(key, turnOf(v)); inp.value = String(turnOf(v)); }
      else if (key === 'lux') setKey(key, Math.max(0, v));
      else if (item?.kind === 'stair' && key === 'flight') { setKey(key, Math.min(6, Math.max(1.2, v))); changed(true); ed.redraw(); drawPanel(); return; }
      else if (item?.kind === 'light' && key === 'power') setKey(key, Math.min(5, Math.max(0.1, v)));
      else if (item?.kind === 'light' && key === 'h') setKey(key, Math.min(4, Math.max(0.05, v)));
      else if (item?.kind === 'light' && key === 'w') { setKey('w', Math.min(2, Math.max(0.1, v))); setKey('d', Math.min(2, Math.max(0.1, v))); }
      else setKey(key, key === 'roof' ? Math.min(3, Math.max(0, v)) : Math.max(key === 'y' ? 0 : 0.02, v));
      changed(true); ed.redraw();
    }));
    panel.querySelectorAll<HTMLInputElement>('[data-cm]').forEach((inp) => inp.addEventListener('change', () => {
      const v = Number(inp.value) / 100; if (!Number.isFinite(v)) return;
      const key = inp.dataset.cm!;
      setKey(key, key === 'frame.mat' ? Math.max(0, v) : Math.max(key === 'frame.w' ? 0.005 : 0.02, v));
      if (item && item.kind === 'work' && (key === 'w' || key === 'h')) item.guessed = undefined;
      changed(true); ed.redraw();
    }));
    panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-txt]').forEach((inp) => inp.addEventListener('change', () => {
      target[inp.dataset.txt!] = inp.value; changed(true); ed.redraw();
      const fit = panel.querySelector<HTMLElement>('.xp-fit');
      if (fit && item && isWallItem(item)) render(fit, html`${fitLine(item)}`);
    }));
    panel.querySelectorAll<HTMLSelectElement>('[data-sel]').forEach((s) => s.addEventListener('change', () => {
      const key = s.dataset.sel!;
      if (key === 'frame.style' && item && item.kind === 'work') {
        const style = s.value as FrameStyle; const f = frameOf(item);
        item.frame = { ...f, style, w: style !== 'none' && f.style === 'none' ? 0.05 : f.w };
      } else setKey(key, s.value);
      changed(true); drawPanel(); ed.redraw();
    }));
    panel.querySelectorAll<HTMLInputElement>('[data-flag]').forEach((c) => c.addEventListener('change', () => {
      const key = c.dataset.flag!;
      if (c.checked) setKey(key, true); else delete target[key];
      changed(true); drawPanel(); ed.redraw();
    }));
    const setCol = (key: string, val: string) => { setKey(key, val); changed(true); drawPanel(); };
    // a label's or a text panel's lettering: size, alignment, automatic colour, a height that fits the text
    panel.querySelectorAll<HTMLButtonElement>('.xp-seg [data-tsize]').forEach((b) => b.addEventListener('click', () => {
      if (!item || !isWallItem(item)) return;
      if (b.dataset.tsize) item.size = Number(b.dataset.tsize); else delete item.size;
      changed(true); drawPanel(); ed.redraw();
    }));
    panel.querySelectorAll<HTMLButtonElement>('[data-align]').forEach((b) => b.addEventListener('click', () => {
      if (!item || !isWallItem(item)) return;
      if (b.dataset.align === 'center') item.align = 'center'; else delete item.align;
      changed(true); drawPanel();
    }));
    panel.querySelector('[data-ink-auto]')?.addEventListener('click', () => { if (item && isWallItem(item)) { delete item.ink; changed(true); drawPanel(); } });
    // the fit line's buttons (it is drawn again as the text changes): a height that fits, or back to "Fit"
    panel.querySelector('.xp-fit')?.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('button');
      if (!b || !item || !isWallItem(item)) return;
      if (b.dataset.fitH) item.h = Number(b.dataset.fitH); else if (b.dataset.tsize !== undefined) delete item.size; else return;
      changed(true); drawPanel(); ed.redraw();
    });
    panel.querySelectorAll<HTMLInputElement>('input[data-col]').forEach((inp) => inp.addEventListener('change', () => setCol(inp.dataset.col!, inp.value)));
    panel.querySelectorAll<HTMLButtonElement>('button[data-col]').forEach((b) => b.addEventListener('click', () => setCol(b.dataset.col!, b.dataset.val!)));
    panel.querySelectorAll<HTMLInputElement>('[data-light]').forEach((inp) => {
      inp.addEventListener('input', () => {
        plan.light = { ...LIGHT, ...plan.light, [inp.dataset.light!]: Number(inp.value) };
        const v = Number(inp.value); const k = inp.dataset.light!;
        inp.nextElementSibling!.textContent = k === 'kelvin' ? `${v} K` : k === 'hour' ? hour(v) : v ? `${Math.round(v * 100)} %` : 'off';
        rebuild3d();
      });
      inp.addEventListener('change', () => changed(true));
    });
    panel.querySelector<HTMLSelectElement>('[data-kind]')?.addEventListener('change', (e) => {
      if (!op) return;
      op.kind = (e.target as HTMLSelectElement).value as typeof op.kind;
      if (op.kind === 'window' && op.sill === undefined) op.sill = 0.9;
      changed(true); ed.redraw();
    });
    panel.querySelector('.xp-del')?.addEventListener('click', remove);
    panel.querySelectorAll<HTMLButtonElement>('[data-stair]').forEach((b) => b.addEventListener('click', () => {
      if (!item || item.kind !== 'stair' || isWallItem(item)) return;
      item.stair = b.dataset.stair as StairStyle; if (item.stair === 'straight') delete item.flip;
      changed(true); ed.redraw(); drawPanel();
    }));
    panel.querySelector('.xp-floor-up')?.addEventListener('click', () => {
      syncView(); const f = addLevel(full, true); refreshView(); changed(true); drawFloors(); drawPanel(); if (scene && view === '3d') rebuild3d();
      hint.textContent = `${f.name} added above, with the outer walls and windows; the stair's hole is cut into it. Switch to it at the top.`;
    });
    panel.querySelector<HTMLSelectElement>('[data-who]')?.addEventListener('change', (e) => {
      if (!item || item.kind !== 'visitor') return;
      const w = (e.target as HTMLSelectElement).value as Who; const d = WHO[w];
      if (w === 'adult') delete item.who; else item.who = w;
      item.w = d.w; item.d = d.d; item.h = snap((d.h[0] + d.h[1]) / 2, 0.01);
      changed(true); ed.redraw(); drawPanel();
    });
    panel.querySelector('.xp-walls-all')?.addEventListener('click', () => {
      for (const w of plan.walls) { delete w.color; delete w.color2; }
      changed(true); drawPanel();
    });
    panel.querySelector('.xp-wall-default')?.addEventListener('click', () => {
      if (!wall) return;
      delete wall.color; delete wall.color2;
      changed(true); drawPanel();
    });
    panel.querySelector('.xp-paint-room')?.addEventListener('click', () => {
      if (!wall) return;
      // every wall joined to this one (the room's ring), the same side
      const c = wallColour(plan, wall, 1);
      for (const w of connected(wall)) w.color = c;
      changed(true);
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-up],[data-down]').forEach((b) => b.addEventListener('click', () => {
      const ids = routeRooms(plan).map((r) => r.id); const id = b.dataset.up ?? b.dataset.down!;
      const i = ids.indexOf(id); const j = b.dataset.up ? i - 1 : i + 1;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]]; plan.route = ids;
      changed(true); ed.redraw();
    }));
    panel.querySelector('.xp-crowd')?.addEventListener('click', () => {
      void askText('How many visitors? They stand in front of the works, looking at them.', { placeholder: '12', ok: 'Add' }).then((v) => {
        if (v === null) return;
        const n = Math.max(1, Math.min(200, Math.round(Number(v || 12)) || 12));
        plan.items.push(...scatterVisitors(plan, n)); changed(true); ed.redraw();
      });
    });
    panel.querySelector('.xp-crowd-off')?.addEventListener('click', () => { plan.items = plan.items.filter((x) => x.kind !== 'visitor'); changed(true); ed.redraw(); });
    panel.querySelector('.xp-label-for')?.addEventListener('click', () => {
      if (!item || item.kind !== 'work' || !item.entry) return;
      const add = (t: { title: string; text: string }) => {
        const w = plan.walls.find((x) => x.id === item.wall)!;
        const o = outerOf(item);
        // beside it on the right as one faces it, its lower edge level with the work's centre
        const dir = item.side === 1 ? 1 : -1;
        const at = Math.min(Math.max(item.at + dir * (o.w / 2 + 0.2), 0.11), len(w) - 0.11);
        const lab: WallItem = { id: uid(), kind: 'label', wall: item.wall, side: item.side, at, y: Math.min(1.3, item.y), w: 0.2, h: 0.12, ...t };
        plan.items.push(lab); sel = { kind: 'item', id: lab.id }; changed(true); scene?.select(lab.id); ed.select(sel);
      };
      const slug = item.entry.ref.split('/')[1];
      getEntity('artworks', slug).then((a) => add(labelText(a as Artwork))).catch(() => add({ title: item.entry!.title, text: item.entry!.subtitle ?? '' }));
    });
    panel.querySelector('.xp-centre')?.addEventListener('click', () => { if (item && isWallItem(item)) { item.y = CENTRE_HEIGHT; changed(true); } });
    panel.querySelector('.xp-put')?.addEventListener('click', () => {
      if (!item || isWallItem(item)) return;
      openSearch(item.kind === 'plinth' ? 'artwork' : null, (e, a) => {
        if (item.kind === 'plinth') {
          const s = a ? sizeOf(a) : null; item.entry = e;
          item.work = s ? { w: s.w, h: s.h, d: s.d, guessed: s.guessed } : { w: 0.4, h: 0.5, d: 0.3, guessed: true };
          if (item.work.w + 0.1 > item.w) item.w = snap(item.work.w + 0.2, 0.05);
          if (item.work.d + 0.1 > item.d) item.d = snap(item.work.d + 0.2, 0.05);
        } else item.entries = [...(item.entries ?? []), e].slice(0, 40);
        changed(true);
      });
    });
    panel.querySelector('.xp-fit')?.addEventListener('click', () => {
      if (!item || item.kind !== 'vitrine') return;
      // wider first (up to 3 m), then deeper, until the contents fit
      for (let i = 0; i < 60 && !layoutVitrine(item).fits; i++) {
        const v = layoutVitrine(item);
        if (v.placed.some((q) => q.w > item.w - 0.1)) item.w = snap(item.w + 0.1, 0.05);
        else if (item.w < 3) item.w = snap(item.w + 0.1, 0.05);
        else item.d = snap(Math.max(item.d + 0.1, v.need), 0.05);
      }
      changed(true); ed.redraw();
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-out]').forEach((b) => b.addEventListener('click', () => {
      if (item && item.kind === 'vitrine') { item.entries = (item.entries ?? []).filter((_, i) => i !== Number(b.dataset.out)); changed(true); }
    }));
  }
  /** a floor plan image chosen: made smaller here (at most 2400 px), sent, laid where the walls are (or 20 m wide) */
  function pickUnderlay() {
    if (!opts.id) return;
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp,image/gif'; inp.className = 'xp-underlay-file'; inp.hidden = true;
    stage.appendChild(inp);
    inp.addEventListener('change', () => {
      const file = inp.files?.[0]; inp.remove(); if (!file) return;
      hint.textContent = 'Loading the image…';
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const g = c.getContext('2d')!; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        void uploadExhibitionUnderlay(opts.id!, c.toDataURL('image/jpeg', 0.9)).then((r) => {
          if (!r) return;
          const b = bounds(plan); const has = plan.walls.length > 0;
          const w = has ? Math.max(4, b.x1 - b.x0) : 20; const h = w * (r.height / r.width);
          plan.underlay = { x: has ? b.x0 : 0, y: has ? b.y0 : 0, w, h, opacity: plan.underlay?.opacity ?? 0.5, v: r.v };
          loadUnderlay(); changed(true); showEmpty(); if (view !== 'plan') void show('plan');
          ed.setTool('calibrate');
          hint.textContent = 'Set the scale: click two points on the image whose distance you know — a wall with its length written on it, a scale bar.';
        }).catch((e: Error) => { hint.textContent = `The image could not be saved: ${e.message}`; });
      };
      img.onerror = () => { URL.revokeObjectURL(url); hint.textContent = 'This file is not an image the browser can read.'; };
      img.src = url;
    });
    inp.click();
  }
  /** what the records say of the works in the text's room (the room on the text's side of its wall) */
  async function draftFor(it: WallItem): Promise<{ title: string; text: string }> {
    const w = plan.walls.find((x) => x.id === it.wall);
    const room = w ? sideRoom(plan, w, it.side, it.at) : null;
    const works = worksOf(plan).filter((x) => (room ? x.room?.id === room.id : true));
    const seen = new Set<string>();
    const rows: DraftWork[] = await Promise.all(works.filter((x) => !seen.has(x.entry.ref) && !!seen.add(x.entry.ref)).map(async (x): Promise<DraftWork> => {
      const a = x.entry.ref.startsWith('artwork/') ? await getEntity('artworks', x.entry.ref.slice(8)).catch(() => null) as (Artwork & { relationships?: { entity: { type: string; name: string } }[] }) | null : null;
      return {
        title: x.entry.title, meta: a ? metaOf(a) : x.entry.meta,
        kind: a?.kind_term?.name ?? a?.kind ?? null,
        movements: (a?.relationships ?? []).filter((r) => r.entity.type === 'movement').map((r) => r.entity.name),
      };
    }));
    return roomTextDraft(room?.name ?? null, rows);
  }
  /** the day played through the opening hours (a preview: the hour goes back after), the works in the sun named */
  let dayTimer: ReturnType<typeof setInterval> | undefined; let dayWas = 14;
  function stopDay() {
    clearInterval(dayTimer); dayTimer = undefined;
    plan.light = { ...LIGHT, ...plan.light, hour: dayWas }; rebuild3d();
    const b = panel.querySelector<HTMLButtonElement>('.xp-day'); b?.setAttribute('aria-pressed', 'false'); if (b) b.textContent = '▶ Play the day';
    const sl = panel.querySelector<HTMLInputElement>('[data-light="hour"]'); if (sl) { sl.value = String(dayWas); sl.nextElementSibling!.textContent = hour(dayWas); }
  }
  function playDay() {
    const btn = panel.querySelector<HTMLButtonElement>('.xp-day');
    if (dayTimer) { stopDay(); return; }
    dayWas = { ...LIGHT, ...plan.light }.hour; const [from, to] = plan.open ?? OPEN; let h = from;
    if (view !== '3d') void show('3d');
    btn?.setAttribute('aria-pressed', 'true'); if (btn) btn.textContent = '■ Stop';
    const step = () => {
      plan.light = { ...LIGHT, ...plan.light, hour: h };
      const sl = panel.querySelector<HTMLInputElement>('[data-light="hour"]'); if (sl) { sl.value = String(h); sl.nextElementSibling!.textContent = hour(h); }
      const sun = inSunAt(plan, h);
      const now = panel.querySelector<HTMLElement>('.xp-day-now');
      if (now) { now.textContent = `${hour(h)} — ${sun.length ? `in the sun: ${sun.map((x) => x.entry?.title ?? KIND_LABEL[x.kind]).slice(0, 4).join(', ')}${sun.length > 4 ? ` and ${sun.length - 4} more` : ''}` : 'no work in direct sun'}`; now.classList.toggle('flash', sun.length > 0); }
      rebuild3d();
      h += 0.25;
      if (h > to + 1e-6) stopDay();
    };
    step(); dayTimer = setInterval(step, 300);
  }
  cleanups.push(() => clearInterval(dayTimer));
  /** the walls joined end to end with this one */
  function connected(w0: Plan['walls'][number]) {
    const key = (p: { x: number; y: number }) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
    const seen = new Set([w0.id]); const out = [w0]; const todo = [w0];
    while (todo.length) {
      const w = todo.pop()!;
      for (const x of plan.walls) {
        if (seen.has(x.id) || x.free) continue;
        if ([key(x.a), key(x.b)].some((k) => k === key(w.a) || k === key(w.b))) { seen.add(x.id); out.push(x); todo.push(x); }
      }
    }
    return out;
  }
  function remove() {
    if (!sel || ro) return;
    const s = sel;
    if (s.kind === 'wall') eraseWall(plan, s.id);
    if (s.kind === 'opening') plan.openings = plan.openings.filter((x) => x.id !== s.id);
    if (s.kind === 'room') plan.rooms = plan.rooms.filter((x) => x.id !== s.id);
    if (s.kind === 'item') plan.items = plan.items.filter((x) => x.id !== s.id);
    sel = null; ed.select(null); scene?.select(null); changed(true); ed.redraw();
  }

  // ---- changes from others (editing together) -------------------------------------------------------------------
  let queued: LiveOp[] = []; let patchTimer: ReturnType<typeof setTimeout> | undefined; let redrawTimer: ReturnType<typeof setTimeout> | undefined;
  /** the undo steps see others' changes too: undoing one's own step never takes back theirs */
  const patchHistory = () => {
    clearTimeout(patchTimer);
    if (!queued.length) return;
    const ops = queued; queued = [];
    const patch = (x: string) => { const q = JSON.parse(x) as Plan; applyOps(q, ops); return JSON.stringify(q); };
    if (past.length > 50) past.splice(0, past.length - 50);
    for (let i = 0; i < past.length; i++) past[i] = patch(past[i]);
    for (let i = 0; i < future.length; i++) future[i] = patch(future[i]);
    committed = patch(committed);
  };
  const redrawAll = () => {
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(() => {
      if (sel && !(sel.kind === 'item' ? plan.items : sel.kind === 'wall' ? plan.walls : sel.kind === 'opening' ? plan.openings : plan.rooms).some((x) => x.id === sel!.id)) { sel = null; ed.select(null); scene?.select(null); }
      recheck(); loadUnderlay(); ed.redraw();
      if (scene && view === '3d') rebuild3d();
      // not while someone types in the panel
      if (!panel.contains(document.activeElement) || document.activeElement === document.body) drawPanel();
      showEmpty();
    }, 50);
  };
  cleanups.push(() => { clearTimeout(patchTimer); clearTimeout(redrawTimer); });

  drawFloors(); drawPanel(); showEmpty();
  // opened with ?view=…: the 3D view from there (a link sent to someone, owner 2026-12-12)
  const startView = new URLSearchParams(location.search).get('view');
  if (startView) {
    void show('3d').then(() => {
      if (!scene?.setView(startView)) return;
      const m = startView.startsWith('w') ? 'walk' : 'orbit';
      stage.querySelectorAll<HTMLButtonElement>('.xp-mode[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.mode === m)));
    });
  }
  stage.querySelector<HTMLInputElement>('.xp-stroll')?.addEventListener('change', (e) => { scene?.stroll((e.target as HTMLInputElement).checked); });
  stage.querySelector<HTMLSelectElement>('.xp-walk-as')?.addEventListener('change', (e) => {
    const w = (e.target as HTMLSelectElement).value as Who;
    scene?.walkAs(w);
    if (scene?.mode() === 'walk') hint.textContent = w === 'adult' ? '' : `Walking as ${w === 'child' ? 'a child — eyes at about 1.1 m' : 'a wheelchair user — eyes at about 1.2 m; no jumping, no benches'}.`;
    host3d.querySelector('canvas')?.focus();
  });
  return {
    plan: full, destroy: () => undefined,
    remote(ops) { refreshView(); queued.push(...ops); clearTimeout(patchTimer); patchTimer = setTimeout(patchHistory, 400); redrawAll(); },
    replaced() { refreshView(); queued = []; past.length = 0; future.length = 0; committed = JSON.stringify(full); redrawAll(); },
  };
}

// ---- the stage on the page ------------------------------------------------------------------------------------
function stageOn(main: HTMLElement, cleanups: (() => void)[]) {
  main.classList.add('main-wide'); document.body.classList.add('board-open');
  cleanups.push(() => { main.classList.remove('main-wide'); document.body.classList.remove('board-open'); });
  const stage = main.querySelector<HTMLElement>('.xp-stage')!;
  const fit = () => {
    if (document.fullscreenElement === stage) { stage.style.height = ''; return; }
    stage.style.height = `${String(Math.max(480, window.innerHeight - stage.getBoundingClientRect().top - window.scrollY - 12))}px`;
  };
  fit();
  window.addEventListener('resize', fit); document.addEventListener('fullscreenchange', fit);
  cleanups.push(() => { window.removeEventListener('resize', fit); document.removeEventListener('fullscreenchange', fit); });
  main.querySelector<HTMLButtonElement>('.board-full')?.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen(); else void stage.requestFullscreen().catch(() => undefined);
  });
}
const readPlan = (raw: unknown): Plan => {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<Plan>;
  return { ...structuredClone(EMPTY), ...p, walls: p.walls ?? [], openings: p.openings ?? [], rooms: p.rooms ?? [], items: p.items ?? [] } as Plan;
};

// ---- one's own plan, or one others invited one to edit ------------------------------------------------------------------
function editor(main: HTMLElement, id: string, cleanups: (() => void)[]) {
  Promise.all([getExhibition(id).catch((e: unknown) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))), getAccount().catch(() => null)]).then(([x, me]) => {
    if (!x) {
      if (!me) return loggedOut(main);
      return render(main, html`<section class="page"><h1>Not found</h1><p>No such exhibition among yours. <a href="/exhibitions">Your exhibitions</a></p></section>`);
    }
    const owner = (x.role ?? 'owner') === 'owner';
    document.title = `${x.title} · Exhibitions · Art History`;
    render(main, html`<section class="board-page xp-page">
      <div class="board-bar">
        <a class="board-back" href="/exhibitions">← Exhibitions</a>
        <input class="board-title" value="${x.title}" aria-label="Name of the exhibition" maxlength="120">
        <span class="board-status muted small" role="status">Saved</span>
        <span class="xp-peers" aria-label="Who is here"></span>
        <span class="board-bar-end">
          <details class="board-use"><summary class="secondary">Use it…</summary><div class="board-use-menu">
            <button type="button" class="link-button xp-to-board">Put its works and entries on a board</button>
            <button type="button" class="link-button xp-to-set">Make a study set of its works and entries</button></div></details>
          ${owner ? html`<button type="button" class="secondary board-share-toggle" aria-expanded="false">Share${x.visibility !== 'private' ? html` <span class="tag">${x.visibility === 'public' ? 'public' : 'link'}</span>` : ''}</button>`
            : html`<button type="button" class="secondary board-share-toggle" aria-expanded="false">People</button>`}
          <button type="button" class="secondary board-full" title="Full screen" aria-label="Full screen">${fullIcon}</button>
        </span>
      </div>
      <div class="board-share" hidden></div>
      <div class="xp-stage board-stage"></div>
    </section>`);
    const status = main.querySelector<HTMLElement>('.board-status')!;
    const peersEl = main.querySelector<HTMLElement>('.xp-peers')!;
    stageOn(main, cleanups);
    const plan = readPlan(x.plan);
    // saving over HTTP: a moment after each change, with the version it was based on — until the live link is up
    let version = x.version; let pending: string | null = null; let saving = false; let timer: ReturnType<typeof setTimeout> | undefined;
    let wasLive = false;
    const schedule = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => void flush(), ms); };
    const flush = async () => {
      if (!pending || saving || wasLive) return;
      const body = pending; pending = null; saving = true; status.textContent = 'Saving…';
      try {
        const r = await saveExhibition(id, { plan: body, version });
        if (r) { version = r.version; status.textContent = 'Saved'; }
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          saving = false;
          const load = await ask('This exhibition was saved in another window or tab meanwhile. Load that version (your changes here since then are dropped), or keep yours (it replaces the other)?',
            { ok: 'Load the other version', cancel: 'Keep mine' });
          if (load) { location.reload(); return; }
          version = (err.body as { exhibition?: { version?: number } } | null)?.exhibition?.version ?? version;
          pending = body; void flush(); return;
        }
        pending ??= body; status.textContent = `Not saved (${(err as Error).message}) — trying again…`; schedule(5000);
      } finally { saving = false; }
      if (pending) schedule(1200);
    };

    // editing together: every change goes out as small steps; others' come in
    let synced: Snap = snapOf(plan);
    let sendTimer: ReturnType<typeof setTimeout> | undefined;
    const sendNow = () => {
      if (!link?.live()) return;
      const ops = diff(synced, plan);
      if (ops.length) { link.send(ops); advance(synced, ops); }
    };
    const liveUrl = exhibitionLiveUrl(`plan=${id}`);
    let pl: Planner | null = null;
    const link = liveUrl ? openLive(liveUrl, {
      init(server) {
        // what was changed here and not yet sent goes on top of the server's plan
        const mine = diff(synced, plan);
        Object.keys(plan).forEach((k) => delete (plan as unknown as Record<string, unknown>)[k]);
        Object.assign(plan, readPlan(server));
        synced = snapOf(plan);
        applyOps(plan, mine);
        wasLive = true; pending = null; clearTimeout(timer);
        pl?.replaced();
        sendNow();
      },
      ops(ops) { applyOps(plan, ops); advance(synced, ops); pl?.remote(ops); },
      peers(ps, you) { drawPeers(ps.filter((p) => p.id !== you?.id)); },
      status(st) {
        if (st === 'live') status.textContent = 'Live · saved as you go';
        else if (st === 'offline' && wasLive) status.textContent = 'Offline — your changes go out when it is back';
      },
    }) : null;
    cleanups.push(() => { clearTimeout(sendTimer); link?.close(); });
    const drawPeers = (ps: Peer[]) => {
      render(peersEl, ps.length ? html`${ps.slice(0, 6).map((p) => html`<span class="xp-peer" style="background:${p.color}" title="${p.name}">${p.name.slice(0, 1).toUpperCase()}</span>`)}
        <span class="muted small">${ps.length === 1 ? `${ps[0].name} is here` : `${ps.length} others here`}</span>` : html``);
    };

    // opened from a study set's or a board's page: its works wait in the panel (?set=<id> own, ?setcode=<code> shared,
    // ?board=<id>)
    const q = new URLSearchParams(location.search);
    const from: WorkSource | null = q.get('set') ? { set: { own: q.get('set')! } } : q.get('setcode') ? { set: { code: q.get('setcode')! } }
      : q.get('board') ? { board: q.get('board')! } : null;
    if (from) { ['set', 'setcode', 'board'].forEach((k) => q.delete(k)); history.replaceState(history.state, '', `${location.pathname}${q.size ? `?${q}` : ''}`); }
    pl = planner(main, {
      plan, readOnly: false, title: () => x.title, from, id,
      viewLink: (v) => (vis !== 'private' && code ? { url: `${shareUrl(code)}?view=${v}` }
        : { url: `${location.origin}/exhibitions/${id}?view=${v}`, note: 'only you and those editing it can open it; share the exhibition (Share) for a link anyone can open' }),
      onChange: () => {
        if (wasLive) { clearTimeout(sendTimer); sendTimer = setTimeout(sendNow, 60); return; }
        pending = JSON.stringify(plan); status.textContent = 'Unsaved changes'; schedule(1200);
      },
    }, cleanups);
    const away = () => { if (pending && !wasLive) { saveExhibitionBeacon(id, pending, version); pending = null; } };
    const hidden = () => { if (document.visibilityState === 'hidden') away(); };
    window.addEventListener('pagehide', away); document.addEventListener('visibilitychange', hidden);
    cleanups.push(() => { away(); clearTimeout(timer); window.removeEventListener('pagehide', away); document.removeEventListener('visibilitychange', hidden); });

    // its works into a board (one frame per room, in the route's order) or a study set (connect.ts) — copies
    const use = main.querySelector<HTMLDetailsElement>('.board-use')!;
    // the works, then the panels about people, institutions, events … (owner 2026-12-12: a set's entries go round in full)
    const placed = () => {
      const seen = new Set<string>();
      const roomOf = (it: WallItem) => { const w = plan.walls.find((v) => v.id === it.wall); return (w && sideRoom(levelPlan(plan, w.floor ?? GROUND), w, it.side, it.at)?.name) || 'Not in a room'; };
      const all = [...worksAll(plan).map((w) => ({ entry: w.entry, room: w.room?.name ?? 'Not in a room' })), ...panelsAll(plan).map((p) => ({ entry: p.entry!, room: roomOf(p) }))];
      return all.flatMap(({ entry, room }) => {
        const [type, ...rest] = entry.ref.split('/'); const slug = rest.join('/');
        if (!(type in PLURAL) || !slug || seen.has(entry.ref)) return [];
        seen.add(entry.ref);
        return [{ room, e: { type: type as EntityType, slug, name: entry.title, subtitle: entry.subtitle ?? null, image: entry.image ?? null } as Held }];
      });
    };
    main.querySelector('.xp-to-board')!.addEventListener('click', () => {
      use.open = false;
      const ws = placed();
      if (!ws.length) { status.textContent = 'Nothing in this exhibition yet.'; return; }
      const groups = new Map<string, Held[]>();
      for (const w of ws) groups.set(w.room, [...(groups.get(w.room) ?? []), w.e]);
      status.textContent = 'Making the board…';
      toBoard(x.title, [...groups].map(([title, entries]) => ({ title: groups.size > 1 || title !== 'Not in a room' ? title : undefined, entries })))
        .then((bid) => { if (bid) location.assign(`/boards/${bid}`); }).catch((e: Error) => { status.textContent = e.message; });
    });
    main.querySelector('.xp-to-set')!.addEventListener('click', () => {
      use.open = false;
      const ws = placed();
      if (!ws.length) { status.textContent = 'Nothing in this exhibition yet.'; return; }
      status.textContent = 'Making the set…';
      toSet(x.title, ws.map((w) => w.e)).then((sid) => { if (sid) location.assign(`/sets/${sid}`); }).catch((e: Error) => { status.textContent = e.message; });
    });

    const titleInput = main.querySelector<HTMLInputElement>('.board-title')!;
    autoWidth(titleInput);
    titleInput.addEventListener('change', () => {
      const t = titleInput.value.trim();
      if (!t) { titleInput.value = x.title; return; }
      saveExhibition(id, { title: t }).then((r) => { if (r) { x.title = r.title; document.title = `${r.title} · Exhibitions · Art History`; } }).catch((e: Error) => { status.textContent = e.message; });
    });
    titleInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') titleInput.blur(); });

    const toggle = main.querySelector<HTMLButtonElement>('.board-share-toggle')!;
    const panel = main.querySelector<HTMLElement>('.board-share')!;
    let vis = x.visibility; let code = x.share_code; let editCode = x.edit_code ?? null;
    const joinUrl = (c: string) => `${location.origin}/exhibitions/join/${c}`;
    const drawShare = () => {
      void getExhibitionEditors(id).catch(() => null).then((eds) => {
        if (!owner) {
          render(panel, html`<fieldset><legend>People</legend>
            <p>${x.owner ?? 'Its owner'} invited you to edit this exhibition with them${eds?.editors.length ? html` and ${eds.editors.map((e) => e.name).join(', ')}` : ''}. You change and rename it; sharing it stays theirs.</p>
            <p><button type="button" class="link-button danger xp-leave">Leave this exhibition</button></p></fieldset>`);
          panel.querySelector('.xp-leave')?.addEventListener('click', () => {
            void ask('Leave this exhibition? You can come back only with a new invitation.', { ok: 'Leave', danger: true }).then((yes) => {
              if (yes) void leaveExhibition(id).then(() => location.assign('/exhibitions'));
            });
          });
          return;
        }
        render(panel, html`<fieldset><legend>Who may look at this exhibition</legend>
          ${(['private', 'link', 'public'] as const).map((v) => html`<label class="board-vis"><input type="radio" name="xp-vis" value="${v}"${vis === v ? html` checked` : ''}>
            <b>${VIS_LABEL[v]}</b> — <span class="muted">${VIS_HELP[v]}</span></label>`)}
          ${vis !== 'private' && code ? html`<p class="board-link"><input readonly value="${shareUrl(code)}" aria-label="Link to the exhibition">
            <button type="button" class="secondary board-copy-link" data-url="${shareUrl(code)}">Copy link</button></p>` : ''}
        </fieldset>
        <fieldset><legend>Edit it together</legend>
          <p class="muted small">Whoever opens this link logged in and accepts can change the plan with you — live, you see each other's changes as they happen. Sharing, the link and deleting stay yours.</p>
          ${editCode ? html`<p class="board-link"><input readonly value="${joinUrl(editCode)}" aria-label="Invitation to edit">
            <button type="button" class="secondary board-copy-link" data-url="${joinUrl(editCode)}">Copy link</button></p>
            <p><button type="button" class="link-button xp-invite-new">Make a new link</button> · <button type="button" class="link-button danger xp-invite-end">End the link</button> <span class="muted small">(those who joined stay)</span></p>`
            : html`<p><button type="button" class="secondary xp-invite-new">Make an invitation link</button></p>`}
          ${eds?.editors.length ? html`<ul class="xp-editors">${eds.editors.map((e) => html`<li>${e.name} <button type="button" class="link-button danger" data-remove="${e.id}" data-name="${e.name}">Remove</button></li>`)}</ul>` : html`<p class="muted small">Nobody else edits it yet.</p>`}
        </fieldset>`);
        panel.querySelectorAll<HTMLInputElement>('input[name=xp-vis]').forEach((r) => r.addEventListener('change', () => {
          shareExhibition(id, r.value as ExhibitionMeta['visibility']).then((s) => {
            if (!s) return;
            vis = s.visibility; code = s.share_code;
            render(toggle, html`Share${vis !== 'private' ? html` <span class="tag">${vis === 'public' ? 'public' : 'link'}</span>` : ''}`);
            drawShare();
          }).catch((e: Error) => { status.textContent = e.message; });
        }));
        panel.querySelectorAll<HTMLButtonElement>('.board-copy-link').forEach((b) => b.addEventListener('click', () => {
          void navigator.clipboard?.writeText(b.dataset.url!).then(() => { b.textContent = 'Copied'; });
        }));
        panel.querySelector('.xp-invite-new')?.addEventListener('click', () => { void inviteExhibition(id, true).then((r) => { editCode = r?.edit_code ?? null; drawShare(); }); });
        panel.querySelector('.xp-invite-end')?.addEventListener('click', () => { void inviteExhibition(id, false).then(() => { editCode = null; drawShare(); }); });
        panel.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((b) => b.addEventListener('click', () => {
          void ask(`Remove ${b.dataset.name!}? They can no longer open or change this exhibition.`, { ok: 'Remove', danger: true }).then((yes) => {
            if (yes) void removeExhibitionEditor(id, b.dataset.remove!).then(drawShare);
          });
        }));
      });
    };
    toggle.addEventListener('click', () => {
      panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) drawShare();
      window.dispatchEvent(new Event('resize'));
    });
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Exhibitions</h1><p class="flash error">${err.message}</p></section>`));
}

// ---- an invitation to edit ---------------------------------------------------------------------------------------
function joinPage(main: HTMLElement, code: string) {
  document.title = 'Invitation · Exhibitions · Art History';
  getAccount().catch(() => null).then((me) => {
    if (!me) {
      const login = loginUrl(location.href);
      return render(main, html`<section class="page"><h1>An invitation to plan an exhibition together</h1>
        <p>Log in (or make an account) to accept it.</p>${login ? html`<p><a class="button-link" href="${login}" rel="nofollow">Log in</a></p>` : ''}</section>`);
    }
    return getExhibitionInvite(code).then((r) => {
      if (!r) return;
      const { exhibition: x, role } = r;
      if (role && x.id) { location.replace(`/exhibitions/${x.id}`); return; }
      render(main, html`<section class="page"><h1>Plan “${x.title}” together</h1>
        <p>${x.owner ?? 'Its owner'} invites you to edit this exhibition with them (${plural(x.work_count, 'work')} so far). You'll see each other's changes as they happen; sharing it stays theirs.</p>
        <p><button type="button" class="xp-join">Accept and open it</button> <a href="/exhibitions">Not now</a></p></section>`);
      main.querySelector('.xp-join')!.addEventListener('click', () => { void joinExhibition(code).then((j) => { if (j) location.assign(`/exhibitions/${j.id}`); }); });
    });
  }).catch((err: unknown) => render(main, html`<section class="page"><h1>Invitation</h1><p class="flash error">${err instanceof ApiError && err.status === 404 ? 'This invitation has ended — ask for a new link.' : (err as Error).message}</p></section>`));
}

// ---- a shared plan, to look at and walk through --------------------------------------------------------------------
function shared(main: HTMLElement, code: string, cleanups: (() => void)[]) {
  Promise.all([getSharedExhibition(code).catch((e: unknown) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))), getAccount().catch(() => null)]).then(([x, me]) => {
    if (!x) return render(main, html`<section class="page"><h1>Not found</h1><p>This exhibition isn't shared (any more). <a href="/exhibitions/shared">Shared exhibitions</a></p></section>`);
    document.title = `${x.title} · Exhibitions · Art History`;
    const login = loginUrl(location.href);
    render(main, html`<section class="board-page xp-page">
      <div class="board-bar">
        <a class="board-back" href="/exhibitions/shared">← Shared exhibitions</a>
        <h1 class="board-title-shown">${x.title}</h1>
        <span class="muted small">${x.owner ? `by ${x.owner} · ` : ''}${plural(x.work_count, 'work')} · changed ${day(x.updated_at)}</span>
        <span class="board-bar-end">
          ${x.mine && x.id ? html`<a class="button-link" href="/exhibitions/${x.id}">Edit</a>`
            : me ? html`<button type="button" class="secondary xp-copy">Save a copy</button>`
              : login ? html`<a class="button-link" href="${login}" rel="nofollow">Log in to save a copy</a>` : ''}
          <button type="button" class="secondary board-full" title="Full screen" aria-label="Full screen">${fullIcon}</button>
        </span>
      </div>
      <p class="board-msg small" role="status"></p>
      <div class="xp-stage board-stage"></div>
    </section>`);
    stageOn(main, cleanups);
    const plan = readPlan(x.plan);
    const pl = planner(main, { plan, readOnly: true, title: () => x.title, viewLink: (v) => ({ url: `${shareUrl(code)}?view=${v}` }) }, cleanups);
    // changes made meanwhile arrive as they happen
    const url = exhibitionLiveUrl(`code=${code}`);
    if (url) {
      const link = openLive(url, {
        init(server) { Object.keys(plan).forEach((k) => delete (plan as unknown as Record<string, unknown>)[k]); Object.assign(plan, readPlan(server)); pl.replaced(); },
        ops(ops) { applyOps(plan, ops); pl.remote(ops); },
        peers() { /* viewers don't list who is here */ },
        status() { /* nothing to say */ },
      });
      cleanups.push(() => link.close());
    }
    main.querySelector<HTMLButtonElement>('.xp-copy')?.addEventListener('click', () => {
      copySharedExhibition(code).then((c) => { if (c) location.assign(`/exhibitions/${c.id}`); })
        .catch((e: Error) => { main.querySelector<HTMLElement>('.board-msg')!.textContent = e.message; });
    });
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Exhibitions</h1><p class="flash error">${err.message}</p></section>`));
}
