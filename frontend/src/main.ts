import './style.css';
import { mountThemeToggle } from './theme';
import { html, PLURAL_LABEL, render, watchImageShapes, wireImageFallbacksEverywhere } from './html';
import { start, type Cleanup, type Route } from './router';
import { watchLinks } from './previews';
import { mountSearch } from './search';
import { mountFeedback } from './feedback';
import { mountHoverImages } from './hoverimage';
import { mountAccount } from './account';
import type { Plural } from './types';
import { detail } from './views/detail';
import { loading, showError } from './views/common';
import { list } from './views/list';
import { provenanceNumbers } from './views/numbers';
import { handsPage } from './views/hands';
import { searchPage } from './views/search';

// The same groups as the admin panel's menu: the collection · context (when and where) · reference
const NAV: { title: string; plurals: Plural[] }[] = [
  { title: 'The collection: works and who made, owned and kept them', plurals: ['artworks', 'artists', 'people', 'institutions'] },
  { title: 'Context: when and where', plurals: ['events', 'movements', 'places', 'polities'] },
  { title: 'Literature and reference', plurals: ['literary-works', 'glossary', 'bibliography'] },
];

const main = document.getElementById('app')!;
// The test environment (a build with VITE_TEST_ENV=1, server-docs/README.md): a notice above the header
if (import.meta.env.VITE_TEST_ENV === '1') {
  document.body.insertAdjacentHTML('afterbegin', '<div class="test-env" role="note"><b>Test environment</b> — changes made here are reset every night. The real site is <a href="https://arthistory.piogino.ch">arthistory.piogino.ch</a>.</div>');
}
const nav = document.getElementById('nav')!;
// the sticky header's height as --header-h (it wraps on narrower screens): sticky boxes and jump targets sit below it
{
  const header = document.querySelector<HTMLElement>('.site-header')!;
  const setHeight = () => document.documentElement.style.setProperty('--header-h', `${String(Math.ceil(header.getBoundingClientRect().height))}px`);
  setHeight();
  new ResizeObserver(setHeight).observe(header);
}
// two groups (owner 2026-12-15): looking around (Explore, Network, Periods) · learning and making (Quiz, Sets, Boards, Exhibitions)
// "Sets": the shared study sets for visitors, the account's own once it is known to be logged in (account.ts)
render(nav, html`<span class="nav-group"><a href="/">Explore</a><a href="/graph">Network</a><a href="/periods">Periods</a></span><span class="nav-group"><a href="/quiz">Quiz</a><a href="/sets/shared" data-section="sets" class="nav-sets">Sets</a><a href="/boards" data-section="boards">Boards</a><a href="/exhibitions" data-section="exhibitions">Exhibitions</a></span>
  ${NAV.map((g) => html`<span class="nav-group" title="${g.title}">${g.plurals.map((p) => html`<a href="/${p}">${PLURAL_LABEL[p]}</a>`)}</span>`)}`);
// phones: the menu folds behind a "Menu" button (style.css, ≤ 640 px) — opened and closed here, closed again after a link
{
  const header = document.querySelector<HTMLElement>('.site-header')!;
  const toggle = document.getElementById('nav-toggle')!;
  const setOpen = (open: boolean) => {
    header.classList.toggle('nav-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setOpen(!header.classList.contains('nav-open')));
  nav.addEventListener('click', (e) => { if ((e.target as Element).closest('a')) setOpen(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && header.classList.contains('nav-open')) { setOpen(false); toggle.focus(); }
  });
}
mountSearch(document.getElementById('search')!);
watchLinks(main); // previews on the internal links of every page
wireImageFallbacksEverywhere(); // an image that fails: its original, or without crossorigin (html.ts)
watchImageShapes(); // very wide / tall pictures (html.ts)
// light/dark: the page stays, maps swap their base map (THEME_EVENT in src/map.ts)
mountThemeToggle(document.getElementById('theme')!);
// feedback: the "F" at the bottom right, and a page opened from the CMS with the elements outlined (#fb=…)
mountFeedback();
mountHoverImages();
// the account menu at the header's end (Log in · Sign up, or the account's pages and Log out) — before the router reads
// the address (?login=1)
mountAccount(document.getElementById('account')!, nav.querySelector<HTMLAnchorElement>('.nav-sets'));

let cleanup: Cleanup;

// "Skip to content": focus the page area without adding #app to the address
main.tabIndex = -1;
document.querySelector('.skip-link')?.addEventListener('click', (e) => {
  e.preventDefault();
  const h1 = main.querySelector<HTMLElement>('h1');
  if (h1 && !h1.hasAttribute('tabindex')) h1.tabIndex = -1;
  (h1 ?? main).focus();
});

/**
 * After a navigation inside the site, focus goes to the new page's heading (once it has rendered), so keyboard and
 * screen reader users start there instead of on a link that is gone. Not on the first load, and not when the reader
 * has already moved focus somewhere else.
 */
let headingWatch: MutationObserver | undefined;
function focusHeading() {
  headingWatch?.disconnect();
  const before = document.activeElement;
  const done = () => {
    const h1 = main.querySelector<HTMLElement>('h1');
    if (!h1) return false;
    const now = document.activeElement;
    if (now === before || !now || now === document.body || !now.isConnected) {
      if (!h1.hasAttribute('tabindex')) h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    }
    return true;
  };
  if (done()) return;
  const watch = new MutationObserver(() => done() && watch.disconnect());
  headingWatch = watch;
  watch.observe(main, { childList: true, subtree: true });
  setTimeout(() => watch.disconnect(), 5000);
}
let firstRoute = true;

// The map (MapLibre, ~1 MB) and the network (d3) load only on the pages that show them: text pages stay light.
// A view module that loads after the user has moved on is not shown; its cleanup runs with the route's.
function lazyView(load: () => Promise<() => Cleanup>): Cleanup {
  let cancelled = false;
  let inner: Cleanup;
  loading(main);
  load()
    .then((view) => { if (!cancelled) inner = view(); })
    .catch((err) => { if (!cancelled) showError(main, err); });
  return () => {
    cancelled = true;
    if (typeof inner === 'function') inner();
  };
}

// After a deploy, an open tab may ask for a chunk that no longer exists: reload once to get the new build.
window.addEventListener('vite:preloadError', (e) => {
  try {
    if (sessionStorage.getItem('arthistory:reloaded') === location.href) return;
    sessionStorage.setItem('arthistory:reloaded', location.href);
  } catch { /* no storage: reload anyway, the browser stops loops itself */ }
  e.preventDefault();
  location.reload();
});

function onRoute(route: Route) {
  if (typeof cleanup === 'function') cleanup();
  cleanup = undefined;
  document.title = 'Art History';
  const section = route.name === 'list' || route.name === 'detail' ? route.plural : route.name === 'explore' ? '' : route.name === 'graph' ? 'graph' : route.name === 'periods' ? 'periods' : route.name === 'quiz' ? 'quiz' : route.name === 'sets' ? 'sets' : route.name === 'boards' ? 'boards' : route.name === 'exhibitions' ? 'exhibitions' : null;
  nav.querySelectorAll('a').forEach((a) => a.classList.toggle('current', (a.dataset.section ? `/${a.dataset.section}` : a.getAttribute('href')) === `/${section ?? '-'}`));

  if (!firstRoute) queueMicrotask(focusHeading); // after the view's first render
  firstRoute = false;

  switch (route.name) {
    case 'explore':
      cleanup = lazyView(() => import('./views/explore').then((m) => () => m.explore(main, route.params)));
      break;
    case 'list':
      document.title = `${PLURAL_LABEL[route.plural]} · Art History`;
      cleanup = list(main, route.plural);
      break;
    case 'detail':
      cleanup = detail(main, route.plural, route.key);
      break;
    case 'graph':
      document.title = 'Network · Art History';
      cleanup = lazyView(() => import('./views/graph').then((m) => () => m.graph(main, route.plural, route.slug, route.params)));
      break;
    case 'privacy':  // the CMS page "privacy" (API 114)
      cleanup = lazyView(() => import('./views/page').then((m) => () => m.textPage(main, 'privacy')));
      break;
    case 'page':
      cleanup = lazyView(() => import('./views/page').then((m) => () => m.page(main, route.slug, route.chapter)));
      break;
    case 'periods':
      cleanup = lazyView(() => import('./views/periods').then((m) => () => m.periodsPage(main, route.params)));
      break;
    case 'numbers':
      provenanceNumbers(main, route.params);
      break;
    case 'search':
      cleanup = searchPage(main, route.params);
      break;
    case 'changelog':
      cleanup = lazyView(() => import('./views/changelog').then((m) => () => m.changelogPage(main, route.params)));
      break;
    case 'stats':
      cleanup = lazyView(() => import('./views/stats').then((m) => () => m.statsPage(main)));
      break;
    case 'quiz':
      document.title = 'Quiz · Art History';
      cleanup = lazyView(() => import('./views/quiz').then((m) => () => m.quizPage(main, route.kind, route.params)));
      break;
    case 'account':
      document.title = 'Your account · Art History';
      cleanup = lazyView(() => import('./views/account').then((m) => () => m.accountPage(main, route.params)));
      break;
    case 'friends':
      document.title = 'Friends · Art History';
      cleanup = lazyView(() => import('./views/friends').then((m) => () => m.friendsPage(main, route)));
      break;
    case 'exhibitions':
      document.title = 'Exhibitions · Art History';
      cleanup = lazyView(() => import('./views/exhibitions/index').then((m) => () => m.exhibitionsPage(main, route)));
      break;
    case 'boards':
      document.title = 'Boards · Art History';
      cleanup = lazyView(() => import('./views/boards').then((m) => () => m.boardsPage(main, route)));
      break;
    case 'sets':
      document.title = 'Your study sets · Art History';
      cleanup = lazyView(() => import('./views/sets').then((m) => () => m.setsPage(main, route)));
      break;
    case 'roadmap':
      cleanup = lazyView(() => import('./views/changelog').then((m) => () => m.roadmapPage(main)));
      break;
    case 'hands':
      handsPage(main, route.from, route.to);
      break;
    case 'not-found':
      render(main, html`<section class="page"><h1>Not found</h1><p><a href="/">Back to the start</a></p></section>`);
  }
}

start(onRoute);
