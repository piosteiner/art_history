// Ctrl+K (⌘K) anywhere in the CMS, or the "Ctrl K" / ⌕ buttons of the menu: a box to jump to any entry (/lookup, as
// the menu's search), to any page of the menu, to create an entry of any kind — and, on an entry's pages, to run its
// actions (edit, enrich, history …). Enter opens, Ctrl+Enter opens an entry's edit page, Esc closes.
import { fold } from '../../fold';

const FOLDER = { artwork: 'artworks', artist: 'artists', person: 'people', institution: 'institutions', event: 'events', movement: 'movements',
  place: 'places', polity: 'polities', literature: 'literary-works', term: 'glossary', source: 'bibliography' };
const KIND = { artwork: 'artwork', artist: 'artist', person: 'person', institution: 'institution', event: 'event', movement: 'movement',
  place: 'place', polity: 'polity', literature: 'literary work', term: 'glossary term', source: 'source' };
const CONVERTIBLE = ['artist', 'person', 'institution'];

function commands() {
  const out = [];
  // the menu's pages, as they are in the menu (only those this account sees)
  for (const a of document.querySelectorAll('.side nav a')) {
    const label = a.firstChild ? a.firstChild.textContent.trim() : a.textContent.trim();
    out.push({ group: 'Go to', label, href: a.getAttribute('href') });
  }
  for (const [type, folder] of Object.entries(FOLDER)) out.push({ group: 'Create', label: `New ${KIND[type]}…`, href: `/${folder}/new` });
  // on an entry's pages: its own actions first
  const type = document.body.dataset.pageType;
  const slug = document.body.dataset.pageSlug;
  if (type && slug && FOLDER[type]) {
    const base = `/${FOLDER[type]}/${slug}`;
    const name = (document.querySelector('.entry-head h1') || document.querySelector('h1') || {}).textContent || slug;
    const own = [['Open', base], ['Edit the fields', `${base}/edit`], ['Enrich…', `${base}/enrich`], ['Compare with Wikidata…', `${base}/wikidata`],
      ['History', `${base}/history`], ['Open a case…', `/open-cases/new?type=${type}&slug=${encodeURIComponent(slug)}&back=${encodeURIComponent(base)}`],
      ['Merge with…', `${base}/merge`], ...(CONVERTIBLE.includes(type) ? [['Change type…', `${base}/convert`]] : []), ['Delete…', `${base}/delete`]];
    out.unshift(...own.map(([label, href]) => ({ group: `This entry — ${name.trim()}`, label, href })));
  }
  return out;
}

export function initPalette() {
  if (!document.body.classList.contains('with-side')) return;   // the CMS's own pages only (not the login, not the site's forms)
  let dialog = null;
  let input;
  let list;
  let items = [];
  let active = 0;
  let timer = null;
  let ctrl = null;
  let all = [];

  const render = () => {
    list.replaceChildren();
    let group = null;
    items.forEach((it, i) => {
      if (it.group !== group) {
        group = it.group;
        list.append(Object.assign(document.createElement('div'), { className: 'palette-group', textContent: group }));
      }
      const a = Object.assign(document.createElement('a'), { href: it.href, className: `palette-item${i === active ? ' active' : ''}` });
      a.setAttribute('role', 'option');
      a.setAttribute('aria-selected', i === active ? 'true' : 'false');
      a.append(Object.assign(document.createElement('span'), { textContent: it.label }));
      if (it.note) a.append(Object.assign(document.createElement('span'), { className: 'muted small', textContent: it.note }));
      a.addEventListener('mousemove', () => { if (active !== i) { active = i; mark(); } });
      list.append(a);
    });
    if (!items.length) list.append(Object.assign(document.createElement('p'), { className: 'muted small palette-empty', textContent: 'Nothing found.' }));
  };
  const mark = () => list.querySelectorAll('.palette-item').forEach((a, i) => {
    a.classList.toggle('active', i === active);
    a.setAttribute('aria-selected', i === active ? 'true' : 'false');
    if (i === active) a.scrollIntoView({ block: 'nearest' });
  });

  const update = () => {
    const q = input.value.trim();
    const f = fold(q).toLowerCase();
    const matching = f ? all.filter((c) => fold(c.label).toLowerCase().includes(f) || fold(c.group).toLowerCase().includes(f)) : all;
    items = matching.slice(0, q ? 12 : 40);
    if (q) items.push({ group: 'Search', label: `Search everything for “${q}” →`, href: `/search?q=${encodeURIComponent(q)}` });
    active = 0;
    render();
    clearTimeout(timer);
    if (q.length < 2) return;
    timer = setTimeout(async () => {
      if (ctrl) ctrl.abort();
      ctrl = new AbortController();
      try {
        const res = await fetch(`/lookup?types=${Object.keys(FOLDER).join(',')}&q=${encodeURIComponent(q)}`, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
        const hits = (await res.json()).slice(0, 8).map((h) => ({ group: 'Entries', label: h.name, note: KIND[h.type] || h.type,
          href: `/${FOLDER[h.type]}/${h.slug}`, edit: `/${FOLDER[h.type]}/${h.slug}/edit` }));
        if (input.value.trim() !== q) return;
        items = [...hits, ...items];
        active = 0;
        render();
      } catch (err) { /* aborted by newer typing, or offline: the commands stand */ }
    }, 150);
  };

  const build = () => {
    dialog = Object.assign(document.createElement('dialog'), { className: 'palette' });
    dialog.setAttribute('aria-label', 'Jump to');
    input = Object.assign(document.createElement('input'), { type: 'search', placeholder: 'Jump to an entry, a page, or run an action…', className: 'palette-input' });
    input.setAttribute('aria-label', 'Jump to');
    input.setAttribute('autocomplete', 'off');
    list = Object.assign(document.createElement('div'), { className: 'palette-list' });
    list.setAttribute('role', 'listbox');
    const help = Object.assign(document.createElement('p'), { className: 'palette-help muted small',
      textContent: '↑ ↓ choose · Enter open · Ctrl+Enter edit an entry · Esc close' });
    dialog.append(input, list, help);
    document.body.append(dialog);
    input.addEventListener('input', update);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, items.length - 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); mark(); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        const it = items[active];
        if (it) location.href = (e.ctrlKey || e.metaKey) && it.edit ? it.edit : it.href;
      }
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });   // a click on the backdrop
  };
  const open = () => {
    if (!dialog) build();
    all = commands();
    input.value = '';
    update();
    if (!dialog.open) dialog.showModal();
    input.focus();
  };

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (dialog && dialog.open) dialog.close(); else open();
    }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-palette-open]');
    if (!b) return;
    e.preventDefault();
    document.body.classList.remove('side-open');
    open();
  });
}
