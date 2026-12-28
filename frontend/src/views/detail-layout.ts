// The entry page's layout helpers (2026-12-28, after the CMS redesign): the map beside the provenance chain, notes
// and literature folded under the text, the sticky tabs that jump to the page's sections, long lists folded on phones.
import { html, render } from '../html';

/** An artwork's map into its Provenance section — beside the chain on wide screens, above it on phones. */
export function placeMap(main: HTMLElement) {
  const section = main.querySelector<HTMLElement>('#map-section');
  const prov = main.querySelector<HTMLElement>('#provenance');
  if (!section || !prov) return;
  const side = section.querySelector<HTMLElement>('.detail-side')!;
  prov.classList.add('with-map');
  prov.querySelector('h2')!.after(side);
  section.remove();
}

/** The text's footnotes and literature list folded into one line ("Notes (3) and literature (2)"); a jump to a note
 *  (a footnote number, #…-n1) opens it. The numbers keep their popovers. */
export function foldNotes(main: HTMLElement) {
  const prose = main.querySelector<HTMLElement>('.detail-body > .prose');
  if (!prose) return;
  const notes = prose.querySelector<HTMLElement>(':scope > section.footnotes');
  const lit = prose.querySelector<HTMLElement>(':scope > section.bibliography');
  if (!notes && !lit) return;
  const n = notes?.querySelectorAll('li').length ?? 0;
  const l = lit?.querySelectorAll('li').length ?? 0;
  const details = document.createElement('details');
  details.className = 'notes-fold';
  details.id = 'notes';
  render(details, html`<summary>${[n ? `Notes (${String(n)})` : '', l ? `literature (${String(l)})` : ''].filter(Boolean).join(' and ').replace(/^l/, 'L')}</summary>`);
  (notes ?? lit)!.before(details);
  if (notes) details.append(notes);
  if (lit) details.append(lit);
  const openFor = () => {
    if (!details.isConnected) { window.removeEventListener('hashchange', openFor); return; } // another page by now
    const id = decodeURIComponent(location.hash.slice(1));
    if (id && details.querySelector(`[id="${CSS.escape(id)}"]`)) details.open = true;
  };
  openFor();
  window.addEventListener('hashchange', openFor);
  // a footnote number clicked: open before the browser scrolls to it
  prose.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    if (a && details.querySelector(`[id="${CSS.escape(decodeURIComponent(a.hash.slice(1)))}"]`)) details.open = true;
  });
}

interface Tab { id: string; label: string; count?: string }

/** Which sections get a tab, by id or class, in page order; the relationships' groups share one ("Links"). */
const TAB_OF: [string, string][] = [
  ['#provenance', 'Provenance'], ['#map-section', 'Map'], ['.artist-works', 'Works'], ['#building-history', 'Building history'],
  ['#shared-hands', 'Same hands'], ['#family-tree', 'Family'], ['.rel-holdings', 'Holdings'], ['.rel-group', 'Links'],
  ['#crossed', 'Crossed paths'], ['.backlinks', 'Mentioned in'], ['#cite-version', 'Cite this'],
];

/** The sticky tabs under the entry's head: Overview + its sections, the one in view marked. Sections that appear
 *  later (crossed paths, the same hands, the family tree — loaded on the way) get their tab then. */
export function wireTabs(main: HTMLElement): () => void {
  const bar = main.querySelector<HTMLElement>('.entry-tabs');
  const body = main.querySelector<HTMLElement>('.detail-body');
  if (!bar || !body) return () => {};
  let targets: HTMLElement[] = [];
  const build = () => {
    const tabs: Tab[] = [{ id: 'overview', label: 'Overview' }];
    targets = [main.querySelector<HTMLElement>('#overview')!];
    const seen = new Set<string>();
    for (const el of body.querySelectorAll<HTMLElement>(':scope > section, :scope > details, :scope > .prose > details')) {
      if (el.hidden || !el.offsetParent) continue;
      const hit = TAB_OF.find(([sel]) => el.matches(sel));
      if (!hit || seen.has(hit[1])) continue;
      seen.add(hit[1]);
      if (!el.id) el.id = `tab-${hit[1].toLowerCase().replace(/\s+/g, '-')}`;
      const count = hit[0] === '#provenance' ? el.querySelectorAll('.provenance-list > li.provenance-step').length
        : hit[0] === '.artist-works' ? Number(el.querySelector('h2 .muted')?.textContent ?? 0) : 0;
      tabs.push({ id: el.id, label: hit[1], count: count ? String(count) : undefined });
      targets.push(el);
    }
    if (tabs.length < 3) { bar.hidden = true; return; }   // nothing to jump to: no bar
    bar.hidden = false;
    const sig = tabs.map((t) => `${t.id}:${t.count ?? ''}`).join(',');
    if (sig === bar.dataset.sig) { mark(); return; }
    bar.dataset.sig = sig;
    render(bar, html`${tabs.map((t) => html`<a href="#${t.id}" data-tab="${t.id}">${t.label}${t.count ? html` <span class="tab-count">${t.count}</span>` : ''}</a>`)}`);
    mark();
  };
  // where the bar's lower edge stays while it sticks (below the sticky header on wide screens, at the top on phones)
  const stuck = () => (parseFloat(getComputedStyle(bar).top) || 0) + bar.getBoundingClientRect().height + 10;
  const offset = () => stuck() + 2;
  const mark = () => {
    const y = offset();
    let current = targets[0];
    for (const t of targets) if (t.isConnected && t.getBoundingClientRect().top <= y) current = t;
    bar.querySelectorAll('a').forEach((a) => {
      const on = a.dataset.tab === current?.id;
      a.classList.toggle('current', on);
      if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
    });
  };
  bar.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[data-tab]');
    if (!a) return;
    e.preventDefault();
    const target = document.getElementById(a.dataset.tab!);
    if (!target) return;
    const top = a.dataset.tab === 'overview' ? 0 : target.getBoundingClientRect().top + window.scrollY - stuck();
    window.scrollTo({ top: Math.max(0, top), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    // the page's heading sits under the bar: the section's own heading takes the focus for keyboard readers
    const h = target.querySelector<HTMLElement>('h2, summary') ?? target;
    if (!h.hasAttribute('tabindex') && h.tagName !== 'SUMMARY') h.tabIndex = -1;
    h.focus({ preventScroll: true });
  });
  let frame = 0;
  const onScroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; mark(); }); };
  window.addEventListener('scroll', onScroll, { passive: true });
  let pending = 0;
  const watch = new MutationObserver(() => { clearTimeout(pending); pending = window.setTimeout(build, 120); });
  watch.observe(body, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
  build();
  return () => { window.removeEventListener('scroll', onScroll); watch.disconnect(); clearTimeout(pending); };
}

/** Phones: a list of more than six entries shows its first three and "Show all N" (2026-12-28). */
export function foldLongLists(main: HTMLElement) {
  if (!matchMedia('(max-width: 640px)').matches) return;
  // not the provenance when a search hit opened one of its steps (#provenance-<id>)
  const lists = location.hash.startsWith('#provenance') ? '.detail-body section > ul.plain-list' : '.detail-body section > ul.plain-list, .detail-body section > ol.provenance-list';
  const fold = (root: ParentNode) => root.querySelectorAll<HTMLElement>(lists).forEach((list) => {
    if (list.dataset.folded) return;
    const items = [...list.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.tagName === 'LI');
    if (items.length <= 6) return;
    list.dataset.folded = '1';
    items.slice(3).forEach((li) => li.classList.add('folded'));
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'link-button show-all';
    more.textContent = `Show all ${String(items.length)}`;
    more.addEventListener('click', () => { items.forEach((li) => li.classList.remove('folded')); more.remove(); });
    list.after(more);
  });
  fold(main);
}
