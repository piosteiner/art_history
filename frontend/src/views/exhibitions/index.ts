// Exhibition plans (backend 270, owner 2026-12-12): draw a floor of one or several rooms in metres, then hang the
// database's artworks at their real size in 3D, put sculpture on plinths and objects in vitrines, write room texts and
// labels, set windows, the light and the walls' colours. Logged-in accounts; shared like boards (private · link · public).
//   /exhibitions            the account's plans, a new one
//   /exhibitions/<id>       the editor: Plan (2D) | 3D, saved as it changes (with the version it started from)
//   /exhibitions/s/<code>   a shared plan, to look at and walk through
//   /exhibitions/shared     public plans
// A plan never changes the database's entries.
import {
  ApiError, copyExhibition, copySharedExhibition, createExhibition, deleteExhibition, getAccount, getEntity, getExhibition, getExhibitions,
  getPublicExhibitions, getSharedExhibition, loginUrl, saveExhibition, saveExhibitionBeacon, searchText, shareExhibition, type ExhibitionMeta,
} from '../../api';
import { ask, askText } from '../../dialog';
import { day, plural } from '../../format';
import { html, render, thumb, type Html } from '../../html';
import type { Artwork, EntityType, TextHit } from '../../types';
import { loggedOutPage } from '../account';
import { mountPlanEditor, type PlanEditor, type Selection, type Tool } from './plan-editor';
import {
  CENTRE_HEIGHT, CEILING_COLOR, EMPTY, FLOOR_COLOR, isWallItem, labelText, len, LIGHT, preset, sizeOf, standsFree, uid, WALL_COLOR,
  worksOf, type FloorItem, type Item, type Plan, type PlanEntry, type WallItem,
} from './plan';
import type { Hit, Scene3D } from './scene';

export interface ExhibitionsRoute { id: string | null; code: string | null; browse: boolean }

const VIS_LABEL: Record<ExhibitionMeta['visibility'], string> = { private: 'Private', link: 'Anyone with the link', public: 'Public' };
const VIS_HELP: Record<ExhibitionMeta['visibility'], string> = {
  private: 'only you see it.',
  link: 'anyone with the link can look at it and walk through it (no account needed); it isn\'t listed anywhere. Only you change it.',
  public: 'anyone can look at it, and it is listed under Shared exhibitions. Only you change it.',
};
/** wall colours museums use: whites, greys, the classic reds, greens and blues */
const SWATCHES = ['#f4f2ee', '#ffffff', '#e4e0d8', '#c9c5bd', '#8c8a86', '#3d3d3f', '#7a2e2a', '#a33b2b', '#2f4a3a', '#5d7a64', '#23395b', '#4f6d8f', '#c9a96e', '#d8c3a5'];
const shareUrl = (code: string) => `${location.origin}/exhibitions/s/${code}`;
const PLURAL: Partial<Record<EntityType, string>> = { artwork: 'artworks' };

export function exhibitionsPage(main: HTMLElement, route: ExhibitionsRoute): () => void {
  const cleanups: (() => void)[] = [];
  if (route.code) shared(main, route.code, cleanups);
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

// ---- the account's plans ----------------------------------------------------------------------------------------
function list(main: HTMLElement, note = '') {
  document.title = 'Your exhibitions · Art History';
  getExhibitions().then((xs) => {
    if (!xs) return loggedOut(main);
    render(main, html`<section class="page boards-page"><h1>Your exhibitions</h1>
      <p class="muted">Floor plans of your own: rooms drawn in metres, then the database's works hung at their real size
        in 3D, with room texts, labels, plinths and vitrines. Only you see a plan unless you share it.
        <a href="/exhibitions/shared">Shared exhibitions →</a></p>
      <form class="boards-new"><input name="title" placeholder="Name of a new exhibition — e.g. Hodler and Geneva" aria-label="Name of a new exhibition" maxlength="120" required>
        <button type="submit">Create</button></form>
      <p class="boards-msg small" role="status">${note}</p>
      ${xs.length ? html`<ul class="boards-list">${xs.map((x) => html`<li class="boards-item">
        <a class="boards-name" href="/exhibitions/${x.id}">${x.title}</a>${x.visibility !== 'private' ? html` <span class="tag">${x.visibility === 'public' ? 'public' : 'link'}</span>` : ''}
        <span class="muted small">${plural(x.work_count, 'work')} · changed ${day(x.updated_at)}</span>
        <span class="boards-actions"><button type="button" class="link-button" data-copy="${x.id}">Copy</button>
          <button type="button" class="link-button" data-delete="${x.id}" data-title="${x.title}">Delete</button></span></li>`)}</ul>`
        : html`<p class="muted">No exhibitions yet.</p>`}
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
      ${xs.length ? html`<ul class="boards-list">${xs.map((x) => html`<li class="boards-item">
        <a class="boards-name" href="/exhibitions/s/${x.share_code}">${x.title}</a>
        <span class="muted small">${x.owner ? `by ${x.owner} · ` : ''}${plural(x.work_count, 'work')} · changed ${day(x.updated_at)}</span></li>`)}</ul>`
        : html`<p class="muted">None yet.</p>`}</section>`);
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Shared exhibitions</h1><p class="flash error">${err.message}</p></section>`));
}

// ---- the planner: shared between the editor and a shared plan's viewer ------------------------------------------------
interface Planner { plan: Plan; destroy(): void }
const fullIcon = html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>`;

const TOOLS: { t: Tool; label: string; key: string; hint: string }[] = [
  { t: 'select', label: 'Select', key: 'v', hint: 'Select and move: walls (drag their ends), doors, windows, objects, room names. Drag the floor to pan, wheel to zoom.' },
  { t: 'room', label: 'Room', key: 'r', hint: 'Drag a rectangle: four walls and a room name.' },
  { t: 'wall', label: 'Wall', key: 'w', hint: 'Click corner after corner (10 cm grid; Shift keeps to 45°); a corner that already has a wall ends it, Esc too.' },
  { t: 'free', label: 'Free wall', key: 'f', hint: 'A free-standing wall: click its two ends.' },
  { t: 'door', label: 'Door', key: 'd', hint: 'Click on a wall.' },
  { t: 'opening', label: 'Opening', key: 'o', hint: 'A passage without a door: click on a wall.' },
  { t: 'window', label: 'Window', key: 'i', hint: 'Click on a wall; daylight falls in through it.' },
  { t: 'name', label: 'Room name', key: 'n', hint: 'Click where the name goes.' },
  { t: 'plinth', label: 'Plinth', key: 'p', hint: 'Click on the floor; put a work on it from its panel.' },
  { t: 'vitrine', label: 'Vitrine', key: 'c', hint: 'A display case: click on the floor; add entries from its panel.' },
];

function planner(main: HTMLElement, opts: { plan: Plan; readOnly: boolean; onChange?(): void; status?: HTMLElement }, cleanups: (() => void)[]): Planner {
  const plan = opts.plan;
  const ro = opts.readOnly;
  const stage = main.querySelector<HTMLElement>('.xp-stage')!;
  render(stage, html`
    <div class="xp-tabs" role="tablist">
      <button type="button" role="tab" class="xp-tab" data-view="plan" aria-selected="true">Floor plan</button>
      <button type="button" role="tab" class="xp-tab" data-view="3d" aria-selected="false">3D</button>
      <span class="xp-tab-gap"></span>
      <span class="xp-3d-only xp-modes" hidden><button type="button" class="xp-mode" data-mode="orbit" aria-pressed="true">Look around</button>
        <button type="button" class="xp-mode" data-mode="walk" aria-pressed="false">Walk</button></span>
      ${ro ? '' : html`<button type="button" class="xp-undo secondary" title="Undo (Ctrl+Z)" aria-label="Undo">↶</button><button type="button" class="xp-redo secondary" title="Redo (Ctrl+Shift+Z)" aria-label="Redo">↷</button>`}
    </div>
    <div class="xp-body">
      ${ro ? '' : html`<nav class="xp-tools xp-plan-only" aria-label="Drawing tools">${TOOLS.map((x) => html`<button type="button" class="xp-tool" data-tool="${x.t}" title="${x.hint} (${x.key.toUpperCase()})" aria-pressed="${x.t === 'select' ? 'true' : 'false'}">${x.label}</button>`)}</nav>
        <nav class="xp-tools xp-3d-only" aria-label="Add" hidden>
          <button type="button" class="xp-add" data-add="work">+ Artwork</button>
          <button type="button" class="xp-add" data-add="text">+ Room text</button>
          <button type="button" class="xp-add" data-add="label">+ Label</button>
          <button type="button" class="xp-add" data-add="plinth">+ Plinth</button>
          <button type="button" class="xp-add" data-add="vitrine">+ Vitrine</button>
        </nav>`}
      <div class="xp-view"><div class="xp-plan-host"></div><div class="xp-3d-host" hidden></div>
        <div class="xp-hint" role="status"></div>
        <div class="xp-empty" hidden></div>
        <div class="xp-search" hidden></div></div>
      <aside class="xp-panel" aria-label="Details"></aside>
    </div>`);
  const planHost = stage.querySelector<HTMLElement>('.xp-plan-host')!;
  const host3d = stage.querySelector<HTMLElement>('.xp-3d-host')!;
  const panel = stage.querySelector<HTMLElement>('.xp-panel')!;
  const hint = stage.querySelector<HTMLElement>('.xp-hint')!;
  const empty = stage.querySelector<HTMLElement>('.xp-empty')!;
  const searchBox = stage.querySelector<HTMLElement>('.xp-search')!;
  let view: 'plan' | '3d' = 'plan';
  let sel: Selection = null;
  let scene: Scene3D | null = null;
  /** what waits for a click on a wall or the floor in 3D */
  let pending: null | { what: 'wall' | 'floor'; make(hit: Hit): Item | null; say: string } = null;

  // undo: snapshots of the plan at each finished step
  const past: string[] = []; const future: string[] = [];
  let committed = JSON.stringify(plan);
  const changed = (done: boolean) => {
    if (done) {
      const now = JSON.stringify(plan);
      if (now !== committed) { past.push(committed); if (past.length > 100) past.shift(); future.length = 0; committed = now; }
      drawPanel();
    }
    opts.onChange?.();
    if (done && scene && view === '3d') scene.rebuild();
    showEmpty();
  };
  const restore = (s: string) => {
    const p = JSON.parse(s) as Plan;
    Object.keys(plan).forEach((k) => delete (plan as unknown as Record<string, unknown>)[k]);
    Object.assign(plan, p);
    committed = s; sel = null; ed.select(null); ed.redraw(); scene?.select(null); drawPanel(); opts.onChange?.(); showEmpty();
  };
  const undo = () => { const s = past.pop(); if (s !== undefined) { future.push(committed); restore(s); } };
  const redo = () => { const s = future.pop(); if (s !== undefined) { past.push(committed); restore(s); } };

  const ed: PlanEditor = mountPlanEditor(planHost, {
    plan: () => plan, readOnly: ro, onChange: changed,
    onSelect: (s) => { sel = s; drawPanel(); },
    askName: (cur) => askText('Name of the room', { placeholder: cur, ok: 'Add' }).then((v) => (v === null ? null : v.trim() || cur)),
  });
  cleanups.push(() => ed.destroy());
  planHost.addEventListener('xp-tool', (e) => {
    const t = (e as CustomEvent<Tool>).detail;
    stage.querySelectorAll<HTMLButtonElement>('.xp-tool').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
    hint.textContent = t === 'select' ? '' : TOOLS.find((x) => x.t === t)?.hint ?? '';
  });

  // ---- an empty floor: where to start ---------------------------------------------------------------------------
  function showEmpty() {
    const show = !ro && !plan.walls.length && view === 'plan';
    empty.hidden = !show;
    if (!show) return;
    render(empty, html`<b>An empty floor</b><p>Start from a shape, or draw your own with Room and Wall on the left.</p>
      <p class="xp-presets"><button type="button" data-preset="room">One room 10 × 7 m</button>
        <button type="button" data-preset="l">L-shaped room</button><button type="button" data-preset="two">Two rooms with a passage</button></p>`);
    empty.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      const p = preset(b.dataset.preset as 'room' | 'l' | 'two');
      Object.assign(plan, { walls: p.walls, openings: p.openings, rooms: p.rooms });
      changed(true); ed.fit();
    }));
  }

  // ---- views --------------------------------------------------------------------------------------------------
  async function show(v: 'plan' | '3d') {
    view = v;
    stage.querySelectorAll<HTMLButtonElement>('.xp-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v)));
    planHost.hidden = v !== 'plan'; host3d.hidden = v !== '3d';
    stage.querySelectorAll<HTMLElement>('.xp-plan-only').forEach((x) => { x.hidden = v !== 'plan'; });
    stage.querySelectorAll<HTMLElement>('.xp-3d-only').forEach((x) => { x.hidden = v !== '3d'; });
    showEmpty();
    if (v === '3d') {
      hint.textContent = ro ? 'Drag to look around; Walk: W A S D or the arrow keys, drag to look.' : 'Click a work, text or object to change it; drag it to move it. Walk: W A S D, drag to look.';
      if (!scene) {
        hint.textContent = 'Loading 3D…';
        const { mountScene } = await import('./scene');
        scene = mountScene(host3d, {
          plan: () => plan, readOnly: ro, onChange: changed,
          onSelect: (id) => { sel = id ? { kind: 'item', id } : null; scene!.select(id); drawPanel(); },
          onPlace: (hit) => {
            if (!pending) return;
            const it = pending.make(hit);
            pending = null; scene!.arm(null); hint.textContent = '';
            if (it) { plan.items.push(it); sel = { kind: 'item', id: it.id }; changed(true); scene!.select(it.id); drawPanel(); }
          },
        });
        cleanups.push(() => scene?.destroy());
        hint.textContent = '';
      } else scene.rebuild();
    } else { ed.redraw(); hint.textContent = ''; }
  }
  stage.querySelectorAll<HTMLButtonElement>('.xp-tab').forEach((b) => b.addEventListener('click', () => { void show(b.dataset.view as 'plan' | '3d'); }));
  stage.querySelectorAll<HTMLButtonElement>('.xp-mode').forEach((b) => b.addEventListener('click', () => {
    scene?.setMode(b.dataset.mode as 'orbit' | 'walk');
    stage.querySelectorAll<HTMLButtonElement>('.xp-mode').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    host3d.querySelector('canvas')?.focus();
  }));
  stage.querySelectorAll<HTMLButtonElement>('.xp-tool').forEach((b) => b.addEventListener('click', () => ed.setTool(b.dataset.tool as Tool)));
  stage.querySelector('.xp-undo')?.addEventListener('click', undo);
  stage.querySelector('.xp-redo')?.addEventListener('click', redo);
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, [contenteditable]') || ro) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); remove(); return; }
    if (e.key === 'Escape' && pending) { pending = null; scene?.arm(null); hint.textContent = ''; return; }
    if (view === 'plan' && !mod && !e.altKey && !(scene && scene.mode() === 'walk')) {
      const tool = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (tool && stage.contains(t)) ed.setTool(tool.t);
    }
  };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => document.removeEventListener('keydown', onKey));

  // ---- adding in 3D ------------------------------------------------------------------------------------------
  const arm = (what: 'wall' | 'floor', say: string, make: (hit: Hit) => Item | null) => {
    pending = { what, say, make }; scene?.arm(what); hint.textContent = `${say} — Esc cancels.`;
  };
  const wallSpot = (hit: Hit, w: number, h: number) => {
    if (hit.kind !== 'wall') return null;
    const wall = plan.walls.find((x) => x.id === hit.wall)!;
    return { wall: hit.wall, side: hit.side, at: Math.min(Math.max(hit.at, w / 2), len(wall) - w / 2), y: Math.max(h / 2 + 0.05, hit.y) };
  };
  stage.querySelectorAll<HTMLButtonElement>('.xp-add').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.add!;
    if (!plan.walls.length) { hint.textContent = 'Draw the walls in the floor plan first.'; return; }
    if (k === 'work') { openSearch('artwork', (e, a) => placeWork(e, a)); return; }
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
    if (k === 'plinth' || k === 'vitrine') {
      arm('floor', `Click the floor for the ${k}`, (hit) => {
        if (hit.kind !== 'floor') return null;
        return k === 'plinth' ? { id: uid(), kind: 'plinth', x: hit.x, y: hit.y, w: 0.6, d: 0.6, h: 0.9 } satisfies FloorItem
          : { id: uid(), kind: 'vitrine', x: hit.x, y: hit.y, w: 1.6, d: 0.8, h: 0.9, entries: [] } satisfies FloorItem;
      });
    }
  }));
  /** a work from the database: on a wall at its real size — sculpture onto a new plinth */
  function placeWork(e: PlanEntry, a: Artwork | null) {
    const size = a ? sizeOf(a) : { w: 0.6, h: 0.75, d: 0.04, guessed: true };
    if (a && standsFree(a)) {
      arm('floor', `Click the floor where “${e.title}” stands`, (hit) => {
        const at = hit.kind === 'floor' ? hit : null; if (!at) return null;
        const w = Math.max(0.4, Math.min(2, size.w + 0.2)); const d = Math.max(0.4, Math.min(2, size.d + 0.2));
        return { id: uid(), kind: 'plinth', x: at.x, y: at.y, w, d, h: size.h > 1.4 ? 0.3 : 0.9, entry: e, work: { w: size.w, h: size.h, d: size.d, guessed: size.guessed }, spot: true } satisfies FloorItem;
      });
      return;
    }
    arm('wall', `Click a wall to hang “${e.title}” (${Math.round(size.w * 100)} × ${Math.round(size.h * 100)} cm${size.guessed ? ', size not recorded' : ''})`, (hit) => {
      const s = wallSpot(hit, size.w, size.h); if (!s) return null;
      return { id: uid(), kind: 'work', ...s, y: Math.max(CENTRE_HEIGHT, size.h / 2 + 0.3), w: size.w, h: size.h, entry: e, spot: true, ...(size.guessed ? { guessed: true } : {}) } satisfies WallItem;
    });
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
    return {
      artwork,
      entry: { ref: `${h.type}/${h.slug}`, title: h.name, subtitle: h.subtitle ?? null, image: img ? thumb(img, 960) : null, url: h.path || (PLURAL[h.type] ? `/${PLURAL[h.type]}/${h.slug}` : null) },
    };
  }

  // ---- the panel on the right: the selection, or the whole plan ---------------------------------------------------------
  const num = (label: string, key: string, v: number | undefined, step = 0.05, unit = 'm', min = 0) =>
    html`<label class="xp-field"><span>${label}</span><input type="number" step="${step}" min="${min}" data-num="${key}" value="${v === undefined ? '' : String(Math.round(v * 1000) / 1000)}"${ro ? ' disabled' : ''}><span class="muted">${unit}</span></label>`;
  const colour = (label: string, key: string, v: string) => html`<div class="xp-field xp-colour"><span>${label}</span>
    <input type="color" data-col="${key}" value="${v}"${ro ? ' disabled' : ''}>
    ${ro ? '' : html`<span class="xp-swatches">${SWATCHES.map((c) => html`<button type="button" class="xp-swatch" data-col="${key}" data-val="${c}" style="background:${c}" title="${c}" aria-label="${c}"></button>`)}</span>`}</div>`;
  const slider = (label: string, key: string, v: number, min: number, max: number, step: number, shown: string) =>
    html`<label class="xp-field xp-slider"><span>${label}</span><input type="range" data-light="${key}" min="${min}" max="${max}" step="${step}" value="${v}"${ro ? ' disabled' : ''}><span class="xp-val">${shown}</span></label>`;
  const hour = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

  function drawPanel() {
    let body: Html;
    const item = sel?.kind === 'item' ? plan.items.find((x) => x.id === sel!.id) : undefined;
    const wall = sel?.kind === 'wall' ? plan.walls.find((x) => x.id === sel!.id) : undefined;
    const op = sel?.kind === 'opening' ? plan.openings.find((x) => x.id === sel!.id) : undefined;
    const room = sel?.kind === 'room' ? plan.rooms.find((x) => x.id === sel!.id) : undefined;
    const del = ro ? '' : html`<p><button type="button" class="link-button danger xp-del">Delete</button></p>`;
    if (wall) {
      body = html`<h3>${wall.free ? 'Free-standing wall' : 'Wall'}</h3>
        <p class="muted small">${(Math.round(len(wall) * 100) / 100).toFixed(2)} m long — drag its ends in the floor plan.</p>
        ${num('Thickness', 't', wall.t, 0.01)}${num('Height', 'h', wall.h ?? plan.wallHeight, 0.1)}
        ${colour('Colour, one side', 'color', wall.color ?? WALL_COLOR)}${colour('Colour, other side', 'color2', wall.color2 ?? WALL_COLOR)}
        ${ro ? '' : html`<p><button type="button" class="secondary xp-paint-room">Paint the whole room this colour</button></p>`}${del}`;
    } else if (op) {
      body = html`<h3>${op.kind === 'window' ? 'Window' : op.kind === 'door' ? 'Door' : 'Opening'}</h3>
        <label class="xp-field"><span>Kind</span><select data-kind${ro ? ' disabled' : ''}>${(['door', 'opening', 'window'] as const).map((k) => html`<option value="${k}"${op.kind === k ? ' selected' : ''}>${k}</option>`)}</select></label>
        ${num('Width', 'w', op.w)}${num('Height', 'h', op.h)}${op.kind === 'window' ? num('Sill height', 'sill', op.sill ?? 0.9) : ''}${del}`;
    } else if (room) {
      body = html`<h3>Room name</h3><label class="xp-field"><span>Name</span><input type="text" data-txt="name" value="${room.name}" maxlength="120"${ro ? ' disabled' : ''}></label>${del}`;
    } else if (item) {
      body = itemPanel(item, del);
    } else {
      const L = { ...LIGHT, ...plan.light };
      const works = worksOf(plan);
      body = html`<h3>Rooms</h3>
        ${num('Room height', 'wallHeight', plan.wallHeight, 0.1)}
        ${colour('Floor', 'floorColor', plan.floorColor ?? FLOOR_COLOR)}${colour('Ceiling', 'ceilingColor', plan.ceilingColor ?? CEILING_COLOR)}
        <h3>Light</h3>
        ${slider('Brightness', 'ambient', L.ambient, 0, 2.5, 0.05, `${Math.round(L.ambient * 100)} %`)}
        ${slider('Warmth', 'kelvin', L.kelvin, 2200, 6500, 100, `${L.kelvin} K`)}
        ${slider('Daylight', 'daylight', L.daylight, 0, 2.5, 0.05, L.daylight ? `${Math.round(L.daylight * 100)} %` : 'off')}
        ${slider('Time of day', 'hour', L.hour, 5, 21, 0.25, hour(L.hour))}
        ${slider('Spotlights', 'spots', L.spots, 0, 2.5, 0.05, L.spots ? `${Math.round(L.spots * 100)} %` : 'off')}
        <p class="muted small">Daylight comes in through the windows only; the sun rises on the plan's right (east) and stands below it (south) at noon.</p>
        <h3>Works <span class="muted">(${works.length})</span></h3>
        ${works.length ? html`<ol class="xp-works">${works.map((w) => html`<li><a href="${w.entry.url ?? '#'}" target="_blank" rel="noopener">${w.entry.title}</a><span class="muted small">${w.entry.subtitle ?? ''} · ${w.where}</span></li>`)}</ol>
          <p><button type="button" class="secondary xp-csv">Download the list (CSV)</button></p>` : html`<p class="muted small">None yet — in 3D: “+ Artwork”.</p>`}`;
    }
    render(panel, body);
    wirePanel(item, wall, op, room);
  }
  function itemPanel(it: Item, del: Html | string): Html {
    const name = it.kind === 'work' ? 'Work' : it.kind === 'text' ? 'Room text' : it.kind === 'label' ? 'Label' : it.kind === 'plinth' ? 'Plinth' : 'Vitrine';
    const entryLine = it.entry ? html`<p class="xp-entry">${it.entry.image ? html`<img src="${it.entry.image}" alt="" crossorigin="anonymous">` : ''}<a href="${it.entry.url ?? '#'}" target="_blank" rel="noopener">${it.entry.title}</a><span class="muted small">${it.entry.subtitle ?? ''}</span></p>` : '';
    if (isWallItem(it)) {
      return html`<h3>${name}</h3>${entryLine}
        ${it.kind === 'work' && it.guessed ? html`<p class="small flash">Its size isn't recorded: shown at a guess — set it here.</p>` : ''}
        ${num('Width', 'w', it.w, 0.01)}${num('Height', 'h', it.h, 0.01)}${num('Centre above the floor', 'y', it.y, 0.01)}
        ${it.kind !== 'work' ? html`<label class="xp-field xp-block"><span>Heading</span><input type="text" data-txt="title" value="${it.title ?? ''}" maxlength="300"${ro ? ' disabled' : ''}></label>
          <label class="xp-field xp-block"><span>Text</span><textarea data-txt="text" rows="6" maxlength="8000"${ro ? ' disabled' : ''}>${it.text ?? ''}</textarea></label>
          ${colour('Panel', 'color', it.color ?? '#ffffff')}` : ''}
        <label class="xp-check"><input type="checkbox" data-spot${it.spot ? ' checked' : ''}${ro ? ' disabled' : ''}> A spotlight on it</label>
        ${!ro && it.kind === 'work' ? html`<p><button type="button" class="secondary xp-label-for">Add its label beside it</button>
          <button type="button" class="secondary xp-centre">Centre at ${CENTRE_HEIGHT.toFixed(2)} m</button></p>` : ''}${del}`;
    }
    return html`<h3>${name}</h3>${entryLine}
      ${num('Width', 'w', it.w, 0.05)}${num('Depth', 'd', it.d, 0.05)}${num('Height', 'h', it.h, 0.05)}${num('Turned', 'rot', it.rot ?? 0, 15, '°', -360)}
      ${it.kind === 'plinth' && it.work ? html`${num('Work: width', 'work.w', it.work.w, 0.01)}${num('Work: height', 'work.h', it.work.h, 0.01)}${num('Work: depth', 'work.d', it.work.d, 0.01)}` : ''}
      ${it.kind === 'plinth' && !ro ? html`<p><button type="button" class="secondary xp-put">${it.entry ? 'Put another work on it' : 'Put a work on it'}</button></p>` : ''}
      ${it.kind === 'vitrine' ? html`<p class="small">In it:</p><ul class="xp-in">${(it.entries ?? []).map((e, i) => html`<li>${e.title}${ro ? '' : html` <button type="button" class="link-button" data-out="${i}">remove</button>`}</li>`)}</ul>
        ${ro ? '' : html`<p><button type="button" class="secondary xp-put">+ Add an entry</button></p>`}` : ''}
      <label class="xp-check"><input type="checkbox" data-spot${it.spot ? ' checked' : ''}${ro ? ' disabled' : ''}> A spotlight on it</label>${del}`;
  }
  function wirePanel(item: Item | undefined, wall: Plan['walls'][number] | undefined, op: Plan['openings'][number] | undefined, room: Plan['rooms'][number] | undefined) {
    if (ro) return;
    const target = (item ?? wall ?? op ?? room ?? plan) as unknown as Record<string, unknown>;
    panel.querySelectorAll<HTMLInputElement>('[data-num]').forEach((inp) => inp.addEventListener('change', () => {
      const v = Number(inp.value); if (!Number.isFinite(v)) return;
      const key = inp.dataset.num!;
      if (key.startsWith('work.') && item && item.kind === 'plinth' && item.work) { const k = key.slice(5) as 'w' | 'h' | 'd'; item.work[k] = Math.max(0.02, v); }
      else if (key === 'rot') target.rot = v;
      else target[key] = Math.max(key === 'y' ? 0 : 0.02, v);
      changed(true); ed.redraw();
    }));
    panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-txt]').forEach((inp) => inp.addEventListener('change', () => { target[inp.dataset.txt!] = inp.value; changed(true); ed.redraw(); }));
    const setCol = (key: string, val: string) => { target[key] = val; changed(true); drawPanel(); };
    panel.querySelectorAll<HTMLInputElement>('input[data-col]').forEach((inp) => inp.addEventListener('change', () => setCol(inp.dataset.col!, inp.value)));
    panel.querySelectorAll<HTMLButtonElement>('button[data-col]').forEach((b) => b.addEventListener('click', () => setCol(b.dataset.col!, b.dataset.val!)));
    panel.querySelectorAll<HTMLInputElement>('[data-light]').forEach((inp) => {
      inp.addEventListener('input', () => {
        plan.light = { ...LIGHT, ...plan.light, [inp.dataset.light!]: Number(inp.value) };
        const v = Number(inp.value); const k = inp.dataset.light!;
        inp.nextElementSibling!.textContent = k === 'kelvin' ? `${v} K` : k === 'hour' ? hour(v) : v ? `${Math.round(v * 100)} %` : 'off';
        scene?.rebuild();
      });
      inp.addEventListener('change', () => changed(true));
    });
    panel.querySelector<HTMLSelectElement>('[data-kind]')?.addEventListener('change', (e) => {
      if (!op) return;
      op.kind = (e.target as HTMLSelectElement).value as typeof op.kind;
      if (op.kind === 'window' && op.sill === undefined) op.sill = 0.9;
      changed(true); ed.redraw();
    });
    panel.querySelector<HTMLInputElement>('[data-spot]')?.addEventListener('change', (e) => { if (item) { item.spot = (e.target as HTMLInputElement).checked; changed(true); } });
    panel.querySelector('.xp-del')?.addEventListener('click', remove);
    panel.querySelector('.xp-paint-room')?.addEventListener('click', () => {
      if (!wall) return;
      // every wall joined to this one (the room's ring), the same side
      const c = wall.color ?? WALL_COLOR;
      for (const w of connected(wall)) w.color = c;
      changed(true);
    });
    panel.querySelector('.xp-label-for')?.addEventListener('click', () => {
      if (!item || item.kind !== 'work' || !item.entry) return;
      const add = (t: { title: string; text: string }) => {
        const w = plan.walls.find((x) => x.id === item.wall)!;
        const at = Math.min(item.at + item.w / 2 + 0.25, len(w) - 0.11);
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
        if (item.kind === 'plinth') { const s = a ? sizeOf(a) : null; item.entry = e; item.work = s ? { w: s.w, h: s.h, d: s.d, guessed: s.guessed } : { w: 0.4, h: 0.5, d: 0.3, guessed: true }; }
        else item.entries = [...(item.entries ?? []), e].slice(0, 40);
        changed(true);
      });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-out]').forEach((b) => b.addEventListener('click', () => {
      if (item && item.kind === 'vitrine') { item.entries = (item.entries ?? []).filter((_, i) => i !== Number(b.dataset.out)); changed(true); }
    }));
    panel.querySelector('.xp-csv')?.addEventListener('click', () => {
      const rows = [['No.', 'Work', 'Artist, date', 'Where', 'Address'], ...worksOf(plan).map((w, i) => [String(i + 1), w.entry.title, w.entry.subtitle ?? '', w.where, w.entry.url ? location.origin + w.entry.url : ''])];
      const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv' })); a.download = 'works.csv'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }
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
    if (s.kind === 'wall') {
      plan.walls = plan.walls.filter((x) => x.id !== s.id);
      plan.openings = plan.openings.filter((x) => x.wall !== s.id);
      plan.items = plan.items.filter((x) => !isWallItem(x) || x.wall !== s.id);
    }
    if (s.kind === 'opening') plan.openings = plan.openings.filter((x) => x.id !== s.id);
    if (s.kind === 'room') plan.rooms = plan.rooms.filter((x) => x.id !== s.id);
    if (s.kind === 'item') plan.items = plan.items.filter((x) => x.id !== s.id);
    sel = null; ed.select(null); scene?.select(null); changed(true); ed.redraw();
  }

  drawPanel(); showEmpty();
  return { plan, destroy: () => undefined };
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

// ---- one's own plan ---------------------------------------------------------------------------------------------------
function editor(main: HTMLElement, id: string, cleanups: (() => void)[]) {
  Promise.all([getExhibition(id).catch((e: unknown) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))), getAccount().catch(() => null)]).then(([x, me]) => {
    if (!x) {
      if (!me) return loggedOut(main);
      return render(main, html`<section class="page"><h1>Not found</h1><p>No such exhibition among yours. <a href="/exhibitions">Your exhibitions</a></p></section>`);
    }
    document.title = `${x.title} · Exhibitions · Art History`;
    render(main, html`<section class="board-page xp-page">
      <div class="board-bar">
        <a class="board-back" href="/exhibitions">← Exhibitions</a>
        <input class="board-title" value="${x.title}" aria-label="Name of the exhibition" maxlength="120">
        <span class="board-status muted small" role="status">Saved</span>
        <span class="board-bar-end">
          <button type="button" class="secondary board-share-toggle" aria-expanded="false">Share${x.visibility !== 'private' ? html` <span class="tag">${x.visibility === 'public' ? 'public' : 'link'}</span>` : ''}</button>
          <button type="button" class="secondary board-full" title="Full screen" aria-label="Full screen">${fullIcon}</button>
        </span>
      </div>
      <div class="board-share" hidden></div>
      <div class="xp-stage board-stage"></div>
    </section>`);
    const status = main.querySelector<HTMLElement>('.board-status')!;
    stageOn(main, cleanups);
    const plan = readPlan(x.plan);
    // saving: a moment after each change, with the version it was based on
    let version = x.version; let pending: string | null = null; let saving = false; let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => void flush(), ms); };
    const flush = async () => {
      if (!pending || saving) return;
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
    planner(main, { plan, readOnly: false, onChange: () => { pending = JSON.stringify(plan); status.textContent = 'Unsaved changes'; schedule(1200); } }, cleanups);
    const away = () => { if (pending) { saveExhibitionBeacon(id, pending, version); pending = null; } };
    const hidden = () => { if (document.visibilityState === 'hidden') away(); };
    window.addEventListener('pagehide', away); document.addEventListener('visibilitychange', hidden);
    cleanups.push(() => { away(); clearTimeout(timer); window.removeEventListener('pagehide', away); document.removeEventListener('visibilitychange', hidden); });

    const titleInput = main.querySelector<HTMLInputElement>('.board-title')!;
    titleInput.addEventListener('change', () => {
      const t = titleInput.value.trim();
      if (!t) { titleInput.value = x.title; return; }
      saveExhibition(id, { title: t }).then((r) => { if (r) { x.title = r.title; document.title = `${r.title} · Exhibitions · Art History`; } }).catch((e: Error) => { status.textContent = e.message; });
    });
    titleInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') titleInput.blur(); });

    const toggle = main.querySelector<HTMLButtonElement>('.board-share-toggle')!;
    const panel = main.querySelector<HTMLElement>('.board-share')!;
    let vis = x.visibility; let code = x.share_code;
    const drawShare = () => {
      render(panel, html`<fieldset><legend>Who may look at this exhibition</legend>
        ${(['private', 'link', 'public'] as const).map((v) => html`<label class="board-vis"><input type="radio" name="xp-vis" value="${v}"${vis === v ? html` checked` : ''}>
          <b>${VIS_LABEL[v]}</b> — <span class="muted">${VIS_HELP[v]}</span></label>`)}
        ${vis !== 'private' && code ? html`<p class="board-link"><input readonly value="${shareUrl(code)}" aria-label="Link to the exhibition">
          <button type="button" class="secondary board-copy-link">Copy link</button></p>` : ''}
      </fieldset>`);
      panel.querySelectorAll<HTMLInputElement>('input[name=xp-vis]').forEach((r) => r.addEventListener('change', () => {
        shareExhibition(id, r.value as ExhibitionMeta['visibility']).then((s) => {
          if (!s) return;
          vis = s.visibility; code = s.share_code;
          render(toggle, html`Share${vis !== 'private' ? html` <span class="tag">${vis === 'public' ? 'public' : 'link'}</span>` : ''}`);
          drawShare();
        }).catch((e: Error) => { status.textContent = e.message; });
      }));
      panel.querySelector<HTMLButtonElement>('.board-copy-link')?.addEventListener('click', (e) => {
        void navigator.clipboard?.writeText(shareUrl(code!)).then(() => { (e.target as HTMLButtonElement).textContent = 'Copied'; });
      });
    };
    toggle.addEventListener('click', () => {
      panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) drawShare();
      window.dispatchEvent(new Event('resize'));
    });
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Exhibitions</h1><p class="flash error">${err.message}</p></section>`));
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
    planner(main, { plan: readPlan(x.plan), readOnly: true }, cleanups);
    main.querySelector<HTMLButtonElement>('.xp-copy')?.addEventListener('click', () => {
      copySharedExhibition(code).then((c) => { if (c) location.assign(`/exhibitions/${c.id}`); })
        .catch((e: Error) => { main.querySelector<HTMLElement>('.board-msg')!.textContent = e.message; });
    });
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Exhibitions</h1><p class="flash error">${err.message}</p></section>`));
}
