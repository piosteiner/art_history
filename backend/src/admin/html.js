// Server-rendered HTML without a template engine: html`…` escapes every interpolated value unless it is itself
// html`…` (or raw()). Arrays are joined. null/undefined/false render as nothing.
class Html {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);

function render(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Html) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return escape(v);
}

function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += render(v) + strings[i + 1]; });
  return new Html(out);
}

// Trusted HTML only (e.g. output of renderMarkdown, which is sanitized).
const raw = (s) => new Html(s ?? '');
const { asset } = require('./assets');
const navCounts = require('./nav-counts');
const config = require('../config');

// The side menu (owner 2026-12-28, after the before/after mock-ups): the same groups as the old two-row header, as
// headings; the page you are on marked; counts where something waits. Folded to a narrow rail on wide screens
// (remembered, static/theme.js sets html[data-side] before the page is drawn); on a phone a menu button opens it.
const GROUPS = [
  { title: 'Collection', hint: 'The collection: works and who made, owned and kept them', links: [['/artworks', 'Artworks'], ['/artists', 'Artists'], ['/people', 'People'], ['/institutions', 'Institutions']] },
  { title: 'Context', hint: 'Context: when and where', links: [['/events', 'Events'], ['/movements', 'Movements'], ['/places', 'Places'], ['/polities', 'Polities']] },
  { title: 'Reference', hint: 'Literature and reference', links: [['/literary-works', 'Literature'], ['/glossary', 'Glossary'], ['/bibliography', 'Bibliography']] },
  { title: 'The data', hint: 'The data: its checks and every change', links: [['/quality', 'Quality', 'errors'], ['/open-cases', 'Open cases', 'cases', 'Cases to follow up: moved out of Quality, with a description'], ['/history', 'History']] },
  { title: 'Public site', hint: 'The public site: its texts and settings', fold: true, links: [['/pages', 'Pages', null, 'Text pages of the site: the project documentation, the privacy statement'], ['/changelog', 'Changelog', null, 'What changed on the site, by day'],
    ['/roadmap', 'Roadmap', null, 'What is being worked on, next, later'], ['/featured', 'Start views', null, 'The curated views of the start page'],
    ['/search-words', 'Search words', null, 'Words the public search treats as the same, across languages'], ['/feedback', 'Feedback', 'feedback', 'What visitors sent with the F button']] },
  { title: 'Admin', hint: 'Accounts and the chats', fold: true, admin: true, links: [['/accounts', 'Accounts', null, 'Accounts: who may use the CMS, the site\'s accounts, sign-up'], ['/emotes', 'Emotes', null, 'Emotes in the chats, from 7TV']] },
];
// the menu entry a path belongs to: the longest link that is the path or a folder above it ('/' only for itself)
const isHere = (href, path) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));

function sideMenu(user, path) {
  const c = navCounts.counts();
  const count = (key) => (key && c[key] ? html` <span class="nav-count${key === 'errors' ? ' nav-count-error' : ''}" title="${key === 'errors' ? 'errors' : key === 'feedback' ? 'new' : 'open'}">${String(c[key])}</span>` : '');
  const link = ([href, label, key, title]) => html`<a href="${href}"${title ? html` title="${title}"` : ''}${isHere(href, path) ? html` aria-current="page"` : ''}>${label}${count(key)}</a>`;
  return html`<aside class="side" id="side-menu" aria-label="Menu">
  <div class="side-head"><a class="brand" href="/">Art history</a>
    <button type="button" class="side-fold" data-side-fold title="Fold the menu" aria-label="Fold the menu">«</button></div>
  <form method="get" action="/search" class="inline top-search" role="search"><input type="search" name="q" placeholder="Search…" aria-label="Search everything">
    <button type="button" class="side-jump" data-palette-open title="Jump to an entry or run an action">Ctrl K</button></form>
  <nav aria-label="Main">
    <div class="nav-group nav-work">${link(['/', 'Your work'])}${link(['/inbox', 'Inbox', 'inbox', 'Everything waiting: Quality errors, open cases, source notes to proofread, new feedback'])}</div>
    ${GROUPS.filter((g) => !g.admin || user.is_admin).map((g) => {
      const here = g.links.some(([href]) => isHere(href, path));
      const waiting = g.links.reduce((n, [, , key]) => n + (key ? c[key] || 0 : 0), 0);
      return g.fold
        ? html`<details class="nav-group" title="${g.hint}"${here ? ' open' : ''}><summary>${g.title}${waiting ? html` <span class="nav-count">${String(waiting)}</span>` : ''}</summary>${g.links.map(link)}</details>`
        : html`<div class="nav-group" title="${g.hint}"><div class="nav-title">${g.title}</div>${g.links.map(link)}</div>`;
    })}
  </nav>
  <div class="side-foot"><span class="muted">${user.username}</span>
    <form method="post" action="/logout" class="inline"><button class="link">Log out</button></form>
    <button type="button" class="theme-toggle" data-theme-toggle title="Theme (click to change)">◐ Auto</button></div>
</aside>
<div class="side-rail" aria-hidden="true">
  <button type="button" data-side-fold title="Show the menu" tabindex="-1">»</button>
  <button type="button" data-palette-open title="Jump to … (Ctrl K)" tabindex="-1">⌕</button>
  <a href="/inbox" title="Inbox" tabindex="-1">✉${c.inbox ? html`<span class="nav-count">${String(c.inbox)}</span>` : ''}</a>
</div>`;
}

// page: { type, slug, mode } — tells the live connection (editor/live.js) where the user is.
// path: the request's path, for marking the menu entry of the page
function layout({ title, user, body, flash, nav = true, page = null, path = '' }) {
  const withMenu = nav && user;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} · Art history admin</title>
<link rel="stylesheet" href="${asset('admin.css')}">
<script src="${asset('theme.js')}"></script>
<script src="${asset('editor.js')}" defer></script>
</head>
<body${withMenu ? html` class="with-side"` : ''} data-map-js="${asset('map.js')}" data-map-css="${asset('map.css')}"${user ? html` data-live="1"` : ''}${page ? html` data-page-type="${page.type}" data-page-slug="${page.slug || ''}" data-page-mode="${page.mode}"${page.webUrl ? html` data-page-web-url="${page.webUrl}"` : ''}` : ''}>
${config.testEnv ? html`<div class="test-env" role="note"><b>Test environment</b> — changes here are reset every night to the live data and never reach
  <a href="https://arthistory.piogino.ch">arthistory.piogino.ch</a>. See them on the <a href="${config.testSite}">test site</a>.</div>` : ''}
${withMenu ? html`<header class="phone-top"><button type="button" class="side-open" data-side-open aria-controls="side-menu" aria-expanded="false" aria-label="Menu">☰</button>
  <a class="brand" href="/">Art history</a><button type="button" class="phone-jump" data-palette-open aria-label="Search or jump">⌕</button></header>
${sideMenu(user, path)}` : ''}
<main>
${flash ? html`<p class="flash ${flash.kind}">${flash.text}</p>` : ''}
${body}
</main>
</body>
</html>`;
}

module.exports = { html, raw, layout, escape };
