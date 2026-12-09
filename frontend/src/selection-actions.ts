// A selection of entries elsewhere (owner 2026-12-09): a filtered list, a study set, a start-map view — shown on the
// start map, or kept in a study set. "If I select all artists that have worked in Switzerland I want to make a set out
// of that, and view this filtered list in a landing page."
// The start map shows artists, artworks, movements, polities and people (its pickers) with museums and events beside
// them (its layers); places, glossary terms, sources and literary works are not on it — they are counted apart.
import { account } from './account';
import { addManyToSet, createSetWith, getSets, saveView } from './api';
import { html, render } from './html';
import { ALL, GROUPS, LAYERS, writeSelection, type Key, type Selection } from './selection';
import type { EntityType } from './types';

export interface EntryRef { type: EntityType; slug: string }

const ON_MAP = new Set<EntityType>([...GROUPS, ...LAYERS]);
/** Whether the start map can show entries of this type. */
export const onMap = (type: EntityType) => ON_MAP.has(type);

/**
 * The start map's selection showing exactly these entries: each picker with its chosen ones or none; a layer with
 * its chosen ones, else automatic (the museums and events linked to them). Entries the map can't show are left out.
 */
export function selectionOf(entries: EntryRef[]): Selection {
  const sel: Selection = structuredClone(ALL);
  for (const g of GROUPS) {
    const slugs = [...new Set(entries.filter((e) => e.type === g).map((e) => e.slug))];
    sel[g] = slugs.length ? { mode: 'some', slugs } : { mode: 'none' };
  }
  for (const l of LAYERS) {
    const slugs = [...new Set(entries.filter((e) => e.type === l).map((e) => e.slug))];
    if (slugs.length) sel[l as Key] = { mode: 'some', slugs };
  }
  return sel;
}

/** The start map's address for these entries — through a short address (API 072) when the query is long. */
export async function mapAddress(entries: EntryRef[], extra?: URLSearchParams): Promise<string> {
  const p = new URLSearchParams(extra);
  writeSelection(selectionOf(entries), p);
  const q = p.toString();
  return q.length > 300 ? `/?v=${encodeURIComponent(await saveView(q))}` : `/?${q}`;
}

/** "artist:ferdinand-hodler,…" for the API */
export const listOf = (entries: EntryRef[]) => entries.map((e) => `${e.type}:${e.slug}`).join(',');

/**
 * "+ Add these to a set": logged in, a menu of the account's sets it may change at once (its own, full rights) and a
 * field for a new one. `entries()` is asked on every use (the list may have changed since).
 */
export function addAllToSetMenu(slot: HTMLElement, entries: () => EntryRef[], what: () => string) {
  account().then((me) => {
    if (!me || !slot.isConnected) return;
    render(slot, html`<details class="set-menu set-menu-many">
      <summary class="link-button" title="Keep them in one of your study sets">+ Add to a set</summary>
      <div class="set-menu-panel" role="group" aria-label="Your study sets">
        <p class="muted small set-menu-head"></p>
        <ul class="set-menu-list"><li class="muted small">Loading…</li></ul>
        <form class="set-menu-new"><input name="name" placeholder="New set…" aria-label="Name of a new set" maxlength="120" autocomplete="off">
          <button type="submit">Create</button></form>
        <p class="set-menu-msg small" role="status"></p>
      </div></details>`);
    const menu = slot.querySelector<HTMLDetailsElement>('details')!;
    const list = slot.querySelector<HTMLElement>('.set-menu-list')!;
    const msg = slot.querySelector<HTMLElement>('.set-menu-msg')!;
    const head = slot.querySelector<HTMLElement>('.set-menu-head')!;
    const done = (name: string, id: string, r: { count: number; added: number; unknown: number } | null | undefined) => {
      if (!r) return;
      render(msg, html`${r.added ? `${r.added} added to` : 'All already in'} <a href="/sets/${id}">${name}</a> (now ${String(r.count)})${r.unknown ? ` — ${r.unknown} not found` : ''}.`);
    };
    menu.addEventListener('toggle', () => {
      if (!menu.open) return;
      head.textContent = `Add ${what()} to:`;
      msg.textContent = '';
      getSets().then((r) => {
        // changed at once: own sets and those edited with full rights, not locked (for the owner a lock doesn't apply)
        const sets = (r?.sets ?? []).filter((s) => (s.role ?? 'owner') === 'owner' || (s.rights === 'full' && !s.locked_at));
        render(list, sets.length ? html`${sets.map((s) => html`<li><button type="button" class="link-button" data-id="${s.id ?? ''}" data-name="${s.name}">${s.name} <span class="muted small">${String(s.count)}</span></button></li>`)}`
          : html`<li class="muted small">No set to add to yet — name a new one below.</li>`);
      }).catch(() => { msg.textContent = 'Your sets could not be loaded.'; });
    });
    list.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('button[data-id]');
      if (!b) return;
      b.disabled = true;
      msg.textContent = 'Adding…';
      addManyToSet(b.dataset.id!, listOf(entries()))
        .then((r) => done(b.dataset.name!, b.dataset.id!, r))
        .catch((err: Error) => { msg.textContent = err.message; })
        .finally(() => { b.disabled = false; });
    });
    slot.querySelector<HTMLFormElement>('.set-menu-new')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = (e.target as HTMLFormElement).elements.namedItem('name') as HTMLInputElement;
      const name = input.value.trim();
      if (!name) return;
      msg.textContent = 'Creating…';
      createSetWith(name, listOf(entries()))
        .then((r) => { if (r?.set?.id) { input.value = ''; done(r.set.name, r.set.id, r.added ?? { count: r.set.count, added: 0, unknown: 0 }); } })
        .catch((err: Error) => { msg.textContent = err.message; });
    });
    document.addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target as Node)) menu.open = false; });
    menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.open = false; });
  }).catch(() => {});
}

