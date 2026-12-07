// A list filtered by relationships (API 264, owner 2026-12-07): "born in Switzerland", "nationality Switzerland",
// "has not worked in Italy" — conditions as chips above the list, the included ones all or any at once, the excluded
// ones never. A place stands for everything within it (the API's place_within). The address keeps them:
// ?has=born_in:places/switzerland,nationality:polities/switzerland&match=any&not=worked_in:places/italy
import { filterByRelations, getRelationOptions, getRelationTargets, type RelationCondition, type RelationOption, type RelationTarget } from './api';
import { fold } from './fold';
import { html, href, PLURAL_LABEL, render } from './html';
import type { Plural } from './types';

export interface Condition { not: boolean; rel: string | null; inverse: boolean; plural: Plural; slug: string }
export interface RelationState { conditions: Condition[]; match: 'all' | 'any' }

const code = (c: Condition) => `${c.inverse ? '~' : ''}${c.rel ?? '*'}:${c.plural}/${c.slug}`;
const parse = (s: string, not: boolean): Condition | null => {
  const m = /^(~?)(\*|[a-z_]+):([a-z-]+)\/([^/,]+)$/.exec(s.trim());
  return m && m[3] in PLURAL_LABEL ? { not, inverse: m[1] === '~', rel: m[2] === '*' ? null : m[2], plural: m[3] as Plural, slug: m[4] } : null;
};

/** The conditions in an address (`?has=…&not=…&match=any`). */
export function relationsFromUrl(params: URLSearchParams): RelationState {
  const list = (name: string, not: boolean) => (params.get(name) ?? '').split(',').filter(Boolean).map((s) => parse(s, not)).filter((c): c is Condition => !!c);
  return { conditions: [...list('has', false), ...list('not', true)], match: params.get('match') === 'any' ? 'any' : 'all' };
}
/** …and back, for the list's address. */
export function relationsToUrl(state: RelationState, q: URLSearchParams) {
  const has = state.conditions.filter((c) => !c.not).map(code);
  const not = state.conditions.filter((c) => c.not).map(code);
  if (has.length) q.set('has', has.join(','));
  if (not.length) q.set('not', not.join(','));
  if (has.length > 1 && state.match === 'any') q.set('match', 'any');
}

const MAX = 8;
const SHOWN = 12;

/**
 * Mounts the filter in `root`. `onChange(slugs)`: the slugs the conditions let through (null: no condition), after
 * every change and once for the conditions of the address; `onState`: to write the address.
 */
export function mountRelationFilter(root: HTMLElement, plural: Plural, initial: RelationState,
  onChange: (slugs: Set<string> | null, conditions: RelationCondition[]) => void, onState: (s: RelationState) => void) {
  let state: RelationState = structuredClone(initial);
  let known: RelationCondition[] = []; // the API's reading of the conditions: labels, names, counts
  let options: RelationOption[] | null = null;
  let adding = false;
  let failed = '';
  let request = 0;      // the filter's answers: only the last one counts
  let asked = 0;        // the same for the suggestions

  const optionKey = (o: { rel: string | null; inverse: boolean }) => `${o.inverse ? '~' : ''}${o.rel ?? '*'}`;

  function draw() {
    const includes = state.conditions.filter((c) => !c.not).length;
    const chip = (c: Condition, i: number) => {
      const k = known.find((x) => x.target.plural === c.plural && x.target.slug === c.slug && x.rel === c.rel && x.inverse === c.inverse && x.not === c.not);
      const label = k?.label ?? (c.rel ?? 'connected to').replace(/_/g, ' ');
      return html`<span class="rel-chip${c.not ? ' rel-not' : ''}">${c.not ? html`<span class="rel-neg">not</span> ` : ''}${label}
        <a href="${href(c.plural, c.slug)}">${k?.target.name ?? c.slug}</a>${k ? html` <span class="muted" title="${`${k.n} on their own`}">${String(k.n)}</span>` : ''}
        <button type="button" class="rel-remove" data-i="${String(i)}" aria-label="Remove this condition" title="Remove">×</button></span>`;
    };
    render(root, html`<div class="rel-filter-row">
      ${state.conditions.length ? html`<span class="category-filter-label">Relationships</span>` : ''}
      ${state.conditions.map(chip)}
      ${includes > 1 ? html`<span class="rel-match" role="group" aria-label="Which of the conditions">
        <button type="button" data-match="all" class="${state.match === 'all' ? 'on' : ''}" aria-pressed="${String(state.match === 'all')}" title="Entries that have every one of them">all of them</button><button type="button" data-match="any" class="${state.match === 'any' ? 'on' : ''}" aria-pressed="${String(state.match === 'any')}" title="Entries that have at least one of them">any of them</button>
      </span>` : ''}
      ${!adding && state.conditions.length < MAX ? html`<button type="button" class="link-button rel-add">+ Filter by relationship</button>` : ''}
      ${state.conditions.length ? html`<button type="button" class="link-button rel-clear">Clear</button>` : ''}
    </div>
    ${adding ? html`<div class="rel-form">
      <select class="rel-mode" aria-label="Has or has not"><option value="has">has</option><option value="not">has not</option></select>
      <select class="rel-rel" aria-label="Relationship">${options === null ? html`<option>Loading…</option>`
        : html`<option value="*" data-targets="">any relationship to</option>${options.map((o) => html`<option value="${optionKey(o)}">${o.label} (${String(o.n)})</option>`)}`}</select>
      <span class="rel-target-box"><input type="search" class="rel-target" placeholder="Search…" aria-label="The entry at the other end" autocomplete="off">
        <ul class="rel-suggest" role="listbox"></ul></span>
      <button type="button" class="link-button rel-cancel">Cancel</button>
      <p class="muted small rel-hint">A place stands for everything within it: “worked in Switzerland” includes Zürich.</p>
    </div>` : ''}
    ${failed ? html`<p class="error small">${failed}</p>` : ''}`);
    if (adding) {
      root.querySelector<HTMLSelectElement>('.rel-rel')!.value = lastRel;
      void suggest();
      root.querySelector<HTMLInputElement>('.rel-target')!.focus();
    }
  }

  let lastRel = '';
  let targets: RelationTarget[] = [];
  async function suggest() {
    const relSel = root.querySelector<HTMLSelectElement>('.rel-rel');
    const input = root.querySelector<HTMLInputElement>('.rel-target');
    const list = root.querySelector<HTMLElement>('.rel-suggest');
    if (!relSel || !input || !list || options === null) return;
    lastRel = relSel.value;
    const inverse = lastRel.startsWith('~');
    const rel = lastRel.replace(/^~/, '');
    const mine = ++asked;
    try {
      targets = await getRelationTargets(plural, rel === '*' ? null : rel, inverse);
    } catch {
      targets = [];
    }
    if (mine !== asked) return;
    const words = fold(input.value).split(/\s+/).filter(Boolean);
    const hits = targets.filter((t) => words.every((w) => fold(t.name).includes(w))).slice(0, SHOWN);
    input.placeholder = `Search ${[...new Set(targets.map((t) => PLURAL_LABEL[t.plural].toLowerCase()))].join(', ') || 'entries'}…`;
    render(list, html`${hits.map((t, i) => html`<li role="option"><button type="button" data-plural="${t.plural}" data-slug="${t.slug}" class="${i === 0 ? 'first' : ''}">${t.name}${
      t.kind ? html` <span class="muted small">${t.kind}</span>` : ''} <span class="muted">${String(t.n)}</span></button></li>`)}${
      !hits.length ? html`<li class="muted small">${targets.length ? 'Nothing matches.' : 'Nothing linked this way.'}</li>` : ''}`);
  }

  async function apply() {
    onState(state);
    failed = '';
    if (!state.conditions.length) {
      known = [];
      draw();
      onChange(null, []);
      return;
    }
    const mine = ++request;
    try {
      const has = state.conditions.filter((c) => !c.not).map(code);
      const not = state.conditions.filter((c) => c.not).map(code);
      const res = await filterByRelations(plural, has, not, state.match);
      if (mine !== request) return;
      known = res.conditions;
      draw();
      onChange(new Set(res.data), res.conditions);
    } catch (err) {
      if (mine !== request) return;
      failed = `The relationship filter could not be applied: ${(err as Error).message}`;
      draw();
    }
  }

  root.addEventListener('click', (ev) => {
    const t = ev.target as Element;
    const b = t.closest<HTMLButtonElement>('button');
    if (!b) return;
    if (b.classList.contains('rel-add')) {
      adding = true;
      draw();
      if (options === null) {
        getRelationOptions(plural).then((o) => {
          options = o;
          lastRel = o[0] ? optionKey(o[0]) : '*';
          if (adding) draw();
        }).catch(() => { options = []; if (adding) draw(); });
      }
    } else if (b.classList.contains('rel-cancel')) {
      adding = false;
      draw();
    } else if (b.classList.contains('rel-clear')) {
      state = { conditions: [], match: 'all' };
      void apply();
    } else if (b.classList.contains('rel-remove')) {
      state.conditions.splice(Number(b.dataset.i), 1);
      void apply();
    } else if (b.dataset.match) {
      state.match = b.dataset.match as 'all' | 'any';
      void apply();
    } else if (b.dataset.slug) {
      const not = root.querySelector<HTMLSelectElement>('.rel-mode')!.value === 'not';
      const inverse = lastRel.startsWith('~');
      const rel = lastRel.replace(/^~/, '');
      const c: Condition = { not, inverse, rel: rel === '*' ? null : rel, plural: b.dataset.plural as Plural, slug: b.dataset.slug };
      if (!state.conditions.some((x) => code(x) === code(c) && x.not === c.not)) state.conditions.push(c);
      adding = false;
      void apply();
    }
  });
  root.addEventListener('change', (ev) => {
    if ((ev.target as Element).classList.contains('rel-rel')) void suggest();
  });
  let timer: number | undefined;
  root.addEventListener('input', (ev) => {
    if (!(ev.target as Element).classList.contains('rel-target')) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => void suggest(), 120);
  });
  root.addEventListener('keydown', (ev) => {
    const t = ev.target as Element;
    if (!t.classList.contains('rel-target')) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      root.querySelector<HTMLButtonElement>('.rel-suggest button.first')?.click();
    } else if (ev.key === 'Escape') {
      adding = false;
      draw();
    }
  });

  draw();
  if (state.conditions.length) void apply(); else onChange(null, []);
  return () => clearTimeout(timer);
}
