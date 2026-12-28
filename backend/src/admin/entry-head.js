// An entry's header, the same on its page and its edit page (owner 2026-12-28, after the before/after mock-ups):
// where it is, its name, the everyday actions as buttons (the rare and destructive ones behind "More"), and a tab bar
// that stays at the top — Overview and the sections of its page (Provenance, Images, Relationships, Numbers and
// records), History; on the edit page also "All fields" (the entry page edits its sections in place, 2026-12-28). On its page the tabs jump to the sections (all stay on the one page, so
// the browser's find still searches everything) and follow the scrolling (editor/formnav.js).
const { html } = require('./html');
const { humanize } = require('./forms');
const identifiers = require('./identifiers');

const SITE = process.env.PUBLIC_SITE_URL || 'https://arthistory.piogino.ch';   // as routes/entries.js
const CONVERTIBLE = ['artist', 'person', 'institution'];

// the tabs an entry of this type has: [id, label, href on its own page]
function tabsOf(t, authorityCount, mode) {
  const tabs = [['overview', 'Overview', '#top']];
  if (mode === 'edit') tabs.push(['fields', 'All fields', null]);
  if (t.type === 'artwork') tabs.push(['provenance', 'Provenance', '#provenance']);
  if (t.imageFk) tabs.push(['images', 'Images', '#images']);
  tabs.push(['relationships', 'Relationships', '#relationships']);
  if (authorityCount) tabs.push(['reference-records', t.type === 'artwork' ? 'Numbers & records' : 'Reference records', t.type === 'artwork' ? '#numbers' : '#reference-records']);
  else if (t.type === 'artwork') tabs.push(['numbers', 'Numbers', '#numbers']);
  tabs.push(['history', 'History', null]);
  return tabs;
}

// mode: 'view' (its page) or 'edit'; queue: the Quality queue the page was opened from (kept through Edit)
async function entryHead({ t, e, mode, queue = '', counts = {} }) {
  const base = `/${t.folder}/${e.slug}`;
  const q = queue ? `?queue=${encodeURIComponent(queue)}` : '';
  const authorityCount = identifiers.forType(await identifiers.authorities(require('../db').adminPool), t.type).length;
  const tab = ([id, label, anchor]) => {
    const href = id === 'fields' ? `${base}/edit${q}` : id === 'history' ? `${base}/history` : mode === 'view' ? anchor : `${base}${id === 'overview' ? '' : anchor}`;
    const current = (mode === 'edit' && id === 'fields') || (mode === 'view' && id === 'overview');
    return html`<a href="${href}" data-tab="${id}"${current ? html` aria-current="page"` : ''}>${label}${counts[id] ? html` <span class="nav-count">${String(counts[id])}</span>` : ''}</a>`;
  };
  return html`<div class="entry-head" id="top">
    <p class="muted crumbs"><a href="/${t.folder}">${humanize(t.folder)}</a> / ${e.slug}
      <span class="small">· no. <b>${e.public_id}</b> · <a href="${SITE}/${t.folder}/${e.public_id}/${e.slug}" target="_blank" rel="noopener" title="the public address — the number stays when the name changes">public page ↗</a></span></p>
    <div class="bar entry-title"><h1 class="grow">${mode === 'edit' ? html`<span class="muted entry-editing">Edit</span> ` : ''}${e.name}</h1>
      ${mode === 'view' ? html`<a class="button secondary edit-all" href="${base}/edit${q}" title="Every section open, with the list of sections beside — the sections below are edited in place with their own Edit">Edit all fields</a>` : ''}
      <a class="button secondary" href="${base}/enrich" title="Wikidata, the GND, SIKART and more on one page">Enrich…</a>
      <a class="button secondary" href="${base}/wikidata">Wikidata…</a>
      <a class="button secondary" href="/open-cases/new?type=${t.type}&amp;slug=${encodeURIComponent(e.slug)}&amp;back=${encodeURIComponent(base)}" title="Something to follow up — a book to consult, a museum to ask — also when the Quality page finds nothing">Open a case…</a>
      <details class="more-menu"><summary class="button secondary" title="History, merge, change type, delete">More ▾</summary>
        <div class="more-box">
          <a href="${base}/history">History</a>
          <a href="${base}/merge">Merge…</a>
          ${CONVERTIBLE.includes(t.type) ? html`<a href="${base}/convert">Change type…</a>` : ''}
          <a href="${base}/delete" class="danger-link">Delete…</a>
        </div></details></div>
    <nav class="entry-tabs" aria-label="This entry">${tabsOf(t, authorityCount, mode).map(tab)}</nav>
  </div>`;
}

module.exports = { entryHead };
