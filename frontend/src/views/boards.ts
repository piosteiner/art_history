// Boards (backend 268, owner 2026-12-11): an endless canvas of one's own — words, notes, shapes, pictures, lines, and
// the database's entries as cards with their relationships (piogino-board, src/vendor/piogino-board; adapter
// src/board-adapter.ts). Only for logged-in accounts; shared by link or publicly, looked at without a login.
//   /boards            the account's boards, a new one
//   /boards/<id>       a board of one's own: edited, saved as it changes (with the version it started from)
//   /boards/s/<code>   a shared board, to look at (its owner: a link to edit it); "Save a copy" for others
//   /boards/shared     public boards
// Lines on a board never change the database (owner 2026-12-11).
import '../vendor/piogino-board/piogino-board.css';
import { mountBoard, type BoardDoc, type BoardHandle } from '../vendor/piogino-board/piogino-board';
import {
  ApiError, copyBoard, copySharedBoard, createBoard, deleteBoard, getAccount, getBoard, getBoards, getPublicBoards, getSharedBoard, loginUrl,
  saveBoard, saveBoardBeacon, shareBoard, type BoardMeta,
} from '../api';
import { artHistoryAdapter } from '../board-adapter';
import { ask } from '../dialog';
import { day, plural } from '../format';
import { html, render } from '../html';
import { isDark, THEME_EVENT } from '../theme';
import { loggedOutPage } from './account';

export interface BoardsRoute { id: string | null; code: string | null; browse: boolean }

const VIS_LABEL: Record<BoardMeta['visibility'], string> = { private: 'Private', link: 'Anyone with the link', public: 'Public' };
const VIS_HELP: Record<BoardMeta['visibility'], string> = {
  private: 'only you see it.',
  link: 'anyone with the link can look at it (no account needed); it isn\'t listed anywhere. Only you change it.',
  public: 'anyone can look at it, and it is listed under Shared boards. Only you change it.',
};
const shareUrl = (code: string) => `${location.origin}/boards/s/${code}`;
const fileName = (title: string) => title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'board';
const theme = (): 'dark' | 'light' => (isDark() ? 'dark' : 'light');

export function boardsPage(main: HTMLElement, route: BoardsRoute): () => void {
  const cleanups: (() => void)[] = [];
  if (route.code) shared(main, route.code, cleanups);
  else if (route.id) editor(main, route.id, cleanups);
  else if (route.browse) browse(main);
  else list(main);
  return () => cleanups.forEach((c) => c());
}

function loggedOut(main: HTMLElement) {
  loggedOutPage(main, 'boards-page', 'Boards', html`<p>A board is an endless canvas of your own: put artworks, artists, places
    and events from the database on it, add their relationships with a click, and arrange them with your own notes, shapes,
    pictures and lines — like a whiteboard. Log in to make boards; shared ones you can look at without an account
    (<a href="/boards/shared">Shared boards</a>).</p>`);
}

// ---- the account's boards ------------------------------------------------------------------------------------
function list(main: HTMLElement, note = '') {
  document.title = 'Your boards · Art History';
  getBoards().then((boards) => {
    if (!boards) return loggedOut(main);
    render(main, html`<section class="page boards-page"><h1>Your boards</h1>
      <p class="muted">Endless canvases of your own: entries from the database as cards with their relationships, and your
        own notes, shapes, pictures and lines. Only you see a board unless you share it. A line you draw never changes the
        database. <a href="/boards/shared">Shared boards →</a></p>
      <form class="boards-new"><input name="title" placeholder="Name of a new board — e.g. Van Gogh in Arles" aria-label="Name of a new board" maxlength="120" required>
        <button type="submit">Create</button></form>
      <p class="boards-msg small" role="status">${note}</p>
      ${boards.length ? html`<ul class="boards-list">${boards.map((b) => html`<li class="boards-item">
        <a class="boards-name" href="/boards/${b.id}">${b.title}</a>${b.visibility !== 'private' ? html` <span class="tag">${b.visibility === 'public' ? 'public' : 'link'}</span>` : ''}
        <span class="muted small">${plural(b.node_count, 'element')} · changed ${day(b.updated_at)}</span>
        <span class="boards-actions"><button type="button" class="link-button" data-copy="${b.id}">Copy</button>
          <button type="button" class="link-button" data-delete="${b.id}" data-title="${b.title}">Delete</button></span></li>`)}</ul>`
        : html`<p class="muted">No boards yet.</p>`}
    </section>`);
    const msg = main.querySelector<HTMLElement>('.boards-msg')!;
    main.querySelector<HTMLFormElement>('.boards-new')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = (new FormData(e.target as HTMLFormElement).get('title') as string).trim();
      createBoard(title).then((b) => { if (b) location.assign(`/boards/${b.id}`); }).catch((err: Error) => { msg.textContent = err.message; });
    });
    main.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((btn) => btn.addEventListener('click', () => {
      copyBoard(btn.dataset.copy!).then(() => list(main, 'Copied.')).catch((err: Error) => { msg.textContent = err.message; });
    }));
    main.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((btn) => btn.addEventListener('click', () => {
      void ask(`Delete the board “${btn.dataset.title!}”? This can't be undone.`, { ok: 'Delete', danger: true }).then((yes) => {
        if (yes) deleteBoard(btn.dataset.delete!).then(() => list(main, 'Deleted.')).catch((err: Error) => { msg.textContent = err.message; });
      });
    }));
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Boards</h1><p class="flash error">${err.message}</p></section>`));
}

function browse(main: HTMLElement) {
  document.title = 'Shared boards · Art History';
  getPublicBoards().then((boards) => {
    render(main, html`<section class="page boards-page"><h1>Shared boards</h1>
      <p class="muted">Boards their owners made public. <a href="/boards">Your boards →</a></p>
      ${boards.length ? html`<ul class="boards-list">${boards.map((b) => html`<li class="boards-item">
        <a class="boards-name" href="/boards/s/${b.share_code}">${b.title}</a>
        <span class="muted small">${b.owner ? `by ${b.owner} · ` : ''}${plural(b.node_count, 'element')} · changed ${day(b.updated_at)}</span></li>`)}</ul>`
        : html`<p class="muted">None yet.</p>`}</section>`);
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Shared boards</h1><p class="flash error">${err.message}</p></section>`));
}

// ---- the canvas on the page: the rest of the window below the bar, or full screen ----------------------------------
function stageOn(main: HTMLElement, cleanups: (() => void)[]) {
  main.classList.add('main-wide');
  document.body.classList.add('board-open');
  cleanups.push(() => { main.classList.remove('main-wide'); document.body.classList.remove('board-open'); });
  const stage = main.querySelector<HTMLElement>('.board-stage')!;
  const fit = () => {
    if (document.fullscreenElement === stage) { stage.style.height = ''; return; }
    stage.style.height = `${String(Math.max(420, window.innerHeight - stage.getBoundingClientRect().top - window.scrollY - 12))}px`;
  };
  fit();
  window.addEventListener('resize', fit);
  document.addEventListener('fullscreenchange', fit);
  cleanups.push(() => { window.removeEventListener('resize', fit); document.removeEventListener('fullscreenchange', fit); });
  main.querySelector<HTMLButtonElement>('.board-full')?.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage.requestFullscreen().catch(() => undefined);
  });
  return stage;
}

function mount(stage: HTMLElement, opts: Parameters<typeof mountBoard>[1], cleanups: (() => void)[]): BoardHandle {
  const board = mountBoard(stage, { ...opts, theme: theme(), adapter: artHistoryAdapter });
  const onTheme = () => board.setTheme(theme());
  window.addEventListener(THEME_EVENT, onTheme);
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', onTheme);
  cleanups.push(() => { window.removeEventListener(THEME_EVENT, onTheme); media.removeEventListener('change', onTheme); board.destroy(); });
  return board;
}

// ---- one's own board -------------------------------------------------------------------------------------------
function editor(main: HTMLElement, id: string, cleanups: (() => void)[]) {
  Promise.all([getBoard(id).catch((e: unknown) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))), getAccount().catch(() => null)]).then(([b, me]) => {
    if (!b) {
      if (!me) return loggedOut(main);
      return render(main, html`<section class="page"><h1>Not found</h1><p>No such board among yours. <a href="/boards">Your boards</a></p></section>`);
    }
    document.title = `${b.title} · Boards · Art History`;
    render(main, html`<section class="board-page">
      <div class="board-bar">
        <a class="board-back" href="/boards">← Boards</a>
        <input class="board-title" value="${b.title}" aria-label="Name of the board" maxlength="120">
        <span class="board-status muted small" role="status">Saved</span>
        <span class="board-bar-end">
          <button type="button" class="secondary board-share-toggle" aria-expanded="false">Share${b.visibility !== 'private' ? html` <span class="tag">${b.visibility === 'public' ? 'public' : 'link'}</span>` : ''}</button>
          <button type="button" class="secondary board-full" title="Full screen" aria-label="Full screen"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>
        </span>
      </div>
      <div class="board-share" hidden></div>
      <div class="board-stage"></div>
    </section>`);
    const status = main.querySelector<HTMLElement>('.board-status')!;
    const stage = stageOn(main, cleanups);

    // saving: a moment after each change; the version it was based on, so another window's save isn't overwritten
    let version = b.version;
    let pending: string | null = null;     // the doc waiting to be saved
    let savedKey = '';                    // the last saved doc without its view (moving the view alone saves later)
    let saving = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const keyOf = (d: BoardDoc) => JSON.stringify([d.nodes, d.edges, d.grid]);
    const schedule = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => void flush(), ms); };
    const flush = async () => {
      if (!pending || saving) return;
      const body = pending;
      pending = null;
      saving = true;
      status.textContent = 'Saving…';
      try {
        const r = await saveBoard(id, { doc: body, version });
        if (r) { version = r.version; savedKey = keyOf(JSON.parse(body) as BoardDoc); status.textContent = 'Saved'; }
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) { saving = false; return conflict(body, err); }
        pending ??= body;
        status.textContent = `Not saved (${(err as Error).message}) — trying again…`;
        schedule(5000);
      } finally {
        saving = false;
      }
      if (pending) schedule(1200);
    };
    const conflict = async (mine: string, err: ApiError) => {
      status.textContent = 'Changed in another window';
      const theirs = (err.body as { board?: { version?: number } } | null)?.board?.version ?? version;
      const load = await ask('This board was saved in another window or tab meanwhile. Load that version (your changes here since then are dropped), or keep yours (it replaces the other)?',
        { ok: 'Load the other version', cancel: 'Keep mine' });
      if (load) {
        const fresh = await getBoard(id);
        if (fresh) { version = fresh.version; board.setDoc(fresh.doc as BoardDoc); savedKey = keyOf(board.getDoc()); status.textContent = 'Saved'; }
      } else {
        version = theirs;
        pending = mine;
        void flush();
      }
    };
    const board = mount(stage, {
      doc: b.doc as BoardDoc, name: fileName(b.title),
      onChange: (doc) => {
        pending = JSON.stringify(doc);
        const viewOnly = keyOf(doc) === savedKey;
        if (!viewOnly) status.textContent = 'Unsaved changes';
        schedule(viewOnly ? 8000 : 1200);
      },
    }, cleanups);
    savedKey = keyOf(board.getDoc());
    // closing the page: the last changes go out without waiting
    const away = () => { if (pending) { saveBoardBeacon(id, pending, version); pending = null; } };
    const hidden = () => { if (document.visibilityState === 'hidden') away(); };
    window.addEventListener('pagehide', away);
    document.addEventListener('visibilitychange', hidden);
    cleanups.push(() => { away(); clearTimeout(timer); window.removeEventListener('pagehide', away); document.removeEventListener('visibilitychange', hidden); });

    // the name
    const titleInput = main.querySelector<HTMLInputElement>('.board-title')!;
    titleInput.addEventListener('change', () => {
      const t = titleInput.value.trim();
      if (!t) { titleInput.value = b.title; return; }
      saveBoard(id, { title: t }).then((r) => { if (r) { b.title = r.title; document.title = `${r.title} · Boards · Art History`; } })
        .catch((e: Error) => { status.textContent = e.message; });
    });
    titleInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') titleInput.blur(); });

    // sharing
    const toggle = main.querySelector<HTMLButtonElement>('.board-share-toggle')!;
    const panel = main.querySelector<HTMLElement>('.board-share')!;
    let vis = b.visibility;
    let code = b.share_code;
    const drawShare = () => {
      render(panel, html`<fieldset><legend>Who may look at this board</legend>
        ${(['private', 'link', 'public'] as const).map((v) => html`<label class="board-vis"><input type="radio" name="board-vis" value="${v}"${vis === v ? html` checked` : ''}>
          <b>${VIS_LABEL[v]}</b> — <span class="muted">${VIS_HELP[v]}</span></label>`)}
        ${vis !== 'private' && code ? html`<p class="board-link"><input readonly value="${shareUrl(code)}" aria-label="Link to the board">
          <button type="button" class="secondary board-copy-link">Copy link</button></p>` : ''}
        ${vis !== 'private' ? html`<p class="small muted">Pictures you add by address are loaded from their sites by whoever looks at the board.</p>` : ''}
      </fieldset>`);
      panel.querySelectorAll<HTMLInputElement>('input[name=board-vis]').forEach((r) => r.addEventListener('change', () => {
        shareBoard(id, r.value as BoardMeta['visibility']).then((s) => {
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
      panel.hidden = !panel.hidden;
      toggle.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) drawShare();
      window.dispatchEvent(new Event('resize'));
    });
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Boards</h1><p class="flash error">${err.message}</p></section>`));
}

// ---- a shared board, to look at -----------------------------------------------------------------------------------
function shared(main: HTMLElement, code: string, cleanups: (() => void)[]) {
  Promise.all([getSharedBoard(code).catch((e: unknown) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))), getAccount().catch(() => null)]).then(([b, me]) => {
    if (!b) return render(main, html`<section class="page"><h1>Not found</h1><p>This board isn't shared (any more). <a href="/boards/shared">Shared boards</a></p></section>`);
    document.title = `${b.title} · Boards · Art History`;
    const login = loginUrl(location.href);
    render(main, html`<section class="board-page">
      <div class="board-bar">
        <a class="board-back" href="/boards/shared">← Shared boards</a>
        <h1 class="board-title-shown">${b.title}</h1>
        <span class="muted small">${b.owner ? `by ${b.owner} · ` : ''}changed ${day(b.updated_at)}</span>
        <span class="board-bar-end">
          ${b.mine && b.id ? html`<a class="button-link" href="/boards/${b.id}">Edit</a>`
            : me ? html`<button type="button" class="secondary board-copy">Save a copy</button>`
              : login ? html`<a class="button-link" href="${login}" rel="nofollow">Log in to save a copy</a>` : ''}
          <button type="button" class="secondary board-full" title="Full screen" aria-label="Full screen"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>
        </span>
      </div>
      <p class="board-msg small" role="status"></p>
      <div class="board-stage"></div>
    </section>`);
    const stage = stageOn(main, cleanups);
    mount(stage, { doc: b.doc as BoardDoc, readOnly: true, name: fileName(b.title) }, cleanups);
    main.querySelector<HTMLButtonElement>('.board-copy')?.addEventListener('click', () => {
      copySharedBoard(code).then((c) => { if (c) location.assign(`/boards/${c.id}`); })
        .catch((e: Error) => { main.querySelector<HTMLElement>('.board-msg')!.textContent = e.message; });
    });
  }).catch((err: Error) => render(main, html`<section class="page"><h1>Boards</h1><p class="flash error">${err.message}</p></section>`));
}
