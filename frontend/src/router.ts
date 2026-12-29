// Path routing (/artists/vincent-van-gogh) with the History API. GitHub Pages serves a prerendered page per entry
// (scripts/prerender.mjs) and 404.html (the app shell) for everything else, so every address loads the app.
// The explore page keeps its state in the query: /?artists=…&from=1888&to=1889. Old #/… links are converted.
import { saveView } from './api';
import type { Plural } from './types';

export type Route =
  | { name: 'explore'; params: URLSearchParams }
  | { name: 'list'; plural: Plural }
  /** `key`: a slug (/artworks/the-great-wave), or the public number of /artworks/100476[/<slug>] (API 085). */
  | { name: 'detail'; plural: Plural; key: string }
  | { name: 'graph'; plural?: Plural; slug?: string; params: URLSearchParams }
  | { name: 'privacy' }
  /** A text page written in the CMS (API 114): /dokumentation = the project documentation, /dokumentation/<chapter> one chapter (116). */
  | { name: 'page'; slug: string; chapter: string | null }
  /** When and where styles and periods were active (API 100): /periods?regions=italy,france&phases=0&from=1600&to=1700 */
  | { name: 'periods'; params: URLSearchParams }
  | { name: 'numbers'; params: URLSearchParams }
  /** The changelog (API 118): /changelog?kind=behoben, and the roadmap: /roadmap. */
  | { name: 'changelog'; params: URLSearchParams }
  | { name: 'roadmap' }
  /** The project's numbers (API /v1/stats): /statistik. */
  | { name: 'stats' }
  /** The data model against CIDOC CRM, Linked Art … (API /v1/ontology, 277): /ontology. */
  | { name: 'ontology' }
  | { name: 'search'; params: URLSearchParams }
  /** The quiz (API /v1/quiz): /quiz = the games, /quiz/<kind>?mode=… one of them. */
  | { name: 'quiz'; kind: string | null; params: URLSearchParams }
  /** Study sets (218/219/220): /sets, /sets/<id>[/study], /sets/shared (public ones), /sets/s/<code>[/study] (shared),
   *  /sets/join/<code> (a link to join a set, 228), /sets/results (every round with the set as it was, 229) */
  | { name: 'sets'; id: string | null; code: string | null; study: boolean; browse: boolean; join: string | null; results?: boolean; params: URLSearchParams }
  /** Boards (268): /boards, /boards/<id>, /boards/s/<code> (shared, to look at), /boards/shared (public ones), /boards/join/<code> (invitation to edit, 269) */
  | { name: 'boards'; id: string | null; code: string | null; browse: boolean; join?: string }
  /** Exhibition plans (270): /exhibitions, /exhibitions/<id>, /exhibitions/s/<code> (shared, to look at), /exhibitions/shared, /exhibitions/join/<code> (invitation to edit, 271) */
  | { name: 'exhibitions'; id: string | null; code: string | null; browse: boolean; join?: string }
  /** The logged-in account's own settings (220): public name, password, sessions, deleting it */
  | { name: 'account'; params: URLSearchParams }
  /** "Your space" (2026-12-28): a logged-in visitor's sets, cards due, boards, exhibitions and views on one page */
  | { name: 'space' }
  /** Friends and chat (224): /friends, /friends/<id> (a chat), /friends/<id>/profile (public name, sets in common, public
   *  sets — 2026-11-07), /friends/add/<code> (a friend link) */
  | { name: 'friends'; id: string | null; add: string | null; profile?: boolean }
  /** Through whose hands works went in a window (API 088): /provenance/1933-1945. */
  | { name: 'hands'; from: number; to: number }
  | { name: 'not-found' };

const PLURALS: Plural[] = ['artists', 'artworks', 'places', 'movements', 'institutions', 'people', 'polities', 'events', 'literary-works', 'glossary', 'bibliography'];
const isPlural = (s: string): s is Plural => (PLURALS as string[]).includes(s);

export function parse(pathname: string, search: string): Route {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const query = new URLSearchParams(search);
  if (!parts.length || (parts.length === 1 && parts[0] === 'index.html')) return { name: 'explore', params: query };
  if (parts.length === 1 && parts[0] === 'privacy') return { name: 'privacy' };
  if (parts[0] === 'dokumentation' && parts.length <= 2) return { name: 'page', slug: 'projekt-dokumentation', chapter: parts[1] ?? null };
  if (parts.length === 1 && parts[0] === 'periods') return { name: 'periods', params: query };
  if (parts.length === 1 && parts[0] === 'provenance-numbers') return { name: 'numbers', params: query };
  if (parts.length === 1 && parts[0] === 'search') return { name: 'search', params: query };
  if (parts.length === 1 && parts[0] === 'changelog') return { name: 'changelog', params: query };
  if (parts.length === 1 && parts[0] === 'roadmap') return { name: 'roadmap' };
  if (parts.length === 1 && parts[0] === 'statistik') return { name: 'stats' };
  if (parts.length === 1 && parts[0] === 'ontology') return { name: 'ontology' };
  if (parts.length === 1 && parts[0] === 'account') return { name: 'account', params: query };
  if (parts.length === 1 && parts[0] === 'space') return { name: 'space' };
  if (parts[0] === 'friends' && parts.length === 1) return { name: 'friends', id: null, add: null };
  if (parts[0] === 'friends' && parts.length === 2 && /^[1-9][0-9]{0,17}$/.test(parts[1])) return { name: 'friends', id: parts[1], add: null };
  if (parts[0] === 'friends' && parts.length === 3 && parts[2] === 'profile' && /^[1-9][0-9]{0,17}$/.test(parts[1])) return { name: 'friends', id: parts[1], add: null, profile: true };
  if (parts[0] === 'friends' && parts.length === 3 && parts[1] === 'add' && /^[A-Za-z0-9_-]{12}$/.test(parts[2])) return { name: 'friends', id: null, add: parts[2] };
  if (parts[0] === 'quiz' && parts.length <= 2) return { name: 'quiz', kind: parts[1] ?? null, params: query };
  if (parts[0] === 'exhibitions' && parts.length <= 3) {
    const ex = { name: 'exhibitions' as const, id: null, code: null, browse: false };
    if (parts.length === 1) return ex;
    if (parts.length === 2 && parts[1] === 'shared') return { ...ex, browse: true };
    if (parts.length === 2 && /^[1-9][0-9]{0,17}$/.test(parts[1])) return { ...ex, id: parts[1] };
    if (parts.length === 3 && parts[1] === 's' && /^[A-Za-z0-9_-]{12}$/.test(parts[2])) return { ...ex, code: parts[2] };
    if (parts.length === 3 && parts[1] === 'join' && /^[A-Za-z0-9_-]{16}$/.test(parts[2])) return { ...ex, join: parts[2] };
    return { name: 'not-found' };
  }
  if (parts[0] === 'boards' && parts.length <= 3) {
    const boards = { name: 'boards' as const, id: null, code: null, browse: false };
    if (parts.length === 1) return boards;
    if (parts.length === 2 && parts[1] === 'shared') return { ...boards, browse: true };
    if (parts.length === 2 && /^[1-9][0-9]{0,17}$/.test(parts[1])) return { ...boards, id: parts[1] };
    if (parts.length === 3 && parts[1] === 's' && /^[A-Za-z0-9_-]{12}$/.test(parts[2])) return { ...boards, code: parts[2] };
    if (parts.length === 3 && parts[1] === 'join' && /^[A-Za-z0-9_-]{16}$/.test(parts[2])) return { ...boards, join: parts[2] };
    return { name: 'not-found' };
  }
  if (parts[0] === 'sets' && parts.length <= 4) {
    const sets = { name: 'sets' as const, id: null, code: null, study: false, browse: false, join: null, params: query };
    if (parts.length === 1) return sets;
    if (parts.length === 3 && parts[1] === 'join' && /^[A-Za-z0-9_-]{16}$/.test(parts[2])) return { ...sets, join: parts[2] };
    if (parts.length === 2 && parts[1] === 'shared') return { ...sets, browse: true };
    if (parts.length === 2 && parts[1] === 'results') return { ...sets, results: true };
    if (parts[1] === 's' && /^[A-Za-z0-9_-]{12}$/.test(parts[2] ?? '') && (parts.length === 3 || parts[3] === 'study')) {
      return { ...sets, code: parts[2], study: parts[3] === 'study' };
    }
    if (/^\d+$/.test(parts[1]) && parts.length <= 3 && (parts.length === 2 || parts[2] === 'study')) return { ...sets, id: parts[1], study: parts[2] === 'study' };
    return { name: 'not-found' };
  }
  if (parts[0] === 'provenance' && parts.length <= 2) {
    const m = /^(\d{3,4})-(\d{3,4})$/.exec(parts[1] ?? '1933-1945');
    return m ? { name: 'hands', from: Number(m[1]), to: Number(m[2]) } : { name: 'not-found' };
  }
  if (parts[0] === 'graph') {
    const [, p, s, ...more] = parts;
    if (more.length || (p && !isPlural(p))) return { name: 'not-found' };
    return { name: 'graph', plural: p as Plural | undefined, slug: s, params: query };
  }
  const [first, key, ...rest] = parts;
  if (!isPlural(first)) return { name: 'not-found' };
  // /<plural>/<number>/<slug>: the number decides, the slug is for people (and may be outdated)
  if (rest.length) return rest.length === 1 && /^\d+$/.test(key) ? { name: 'detail', plural: first, key } : { name: 'not-found' };
  return key ? { name: 'detail', plural: first, key } : { name: 'list', plural: first };
}

export const currentRoute = () => parse(location.pathname, location.search);

/** Fired after every navigation (link click, back/forward, navigate()). */
export const ROUTE_EVENT = 'arthistory:route';

let onRouteHandler: ((route: Route) => void) | undefined;
let rendered = ''; // pathname + search of the page on screen
let generation = 0; // counts navigations: a view's results are for the navigation that started it
/** The current navigation's number — unchanged by replaceUrl (filters, a canonical address), changed by every navigation. */
export const routeGeneration = () => generation;
/** Renders the current address; `scroll`: where the reader was on it (back/forward, reload), else the top. */
function run(scroll?: number) {
  rendered = location.pathname + location.search;
  generation++;
  stopRestoring();
  window.scrollTo(0, 0);
  onRouteHandler?.(currentRoute());
  window.dispatchEvent(new Event(ROUTE_EVENT));
  if (scroll) restoreScroll(scroll);
}

// ---- scroll positions: each history entry keeps its own, so back/forward returns to where the reader was ----------
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; // the browser's would jump before the view is drawn
let saveTimer: number | undefined;
let restoring: (() => void) | null = null;
function saveScroll() {
  clearTimeout(saveTimer);
  if (!restoring) history.replaceState({ ...history.state, scroll: window.scrollY }, '');
}
window.addEventListener('scroll', () => {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveScroll, 200); // browsers limit how often replaceState may be called
}, { passive: true });

/** Views render once their data is in: scroll as soon as the page is tall enough, until the reader scrolls (≤ 4 s). */
function restoreScroll(y: number) {
  const reached = () => {
    window.scrollTo(0, y);
    return Math.abs(window.scrollY - y) < 2;
  };
  if (reached()) return;
  const grows = new ResizeObserver(() => reached() && stopRestoring());
  const timer = window.setTimeout(() => stopRestoring(), 4000);
  const USER = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
  restoring = () => {
    grows.disconnect();
    clearTimeout(timer);
    USER.forEach((t) => window.removeEventListener(t, stopRestoring));
  };
  grows.observe(document.body);
  USER.forEach((t) => window.addEventListener(t, stopRestoring, { passive: true }));
}
function stopRestoring() {
  restoring?.();
  restoring = null;
}

/** Goes to an address inside the site without reloading the page. */
export function navigate(url: string, { replace = false } = {}) {
  if (!replace) saveScroll(); // the page being left keeps its position for "back"
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  run();
}

/** Updates the explore query without a navigation (no re-render, no new history entry). A long query (many entries
 *  picked) is stored by the API and replaced by a short address /?v=<code> once the choosing pauses — the same
 *  selection always gets the same code (API migration 072). Without the API the long address simply stays. */
const LONG_QUERY = 300;
let shortenTimer: number | undefined;
export function replaceQuery(params: URLSearchParams) {
  const qs = params.toString().replace(/%2C/g, ',');
  window.clearTimeout(shortenTimer);
  const long = `/${qs ? `?${qs}` : ''}`;
  replaceUrl(long);
  if (qs.length <= LONG_QUERY) return;
  shortenTimer = window.setTimeout(() => {
    saveView(qs).then((code) => {
      if (location.pathname + location.search === long) replaceUrl(`/?v=${code}`);  // not if the choice moved on
    }).catch(() => { /* the long address works too */ });
  }, 800);
}

/** Changes the address of the page on screen (filters in the query), keeping its scroll position for back/forward. */
export function replaceUrl(url: string) {
  history.replaceState(history.state, '', url);
  rendered = location.pathname + location.search; // still the page on screen: a jump to #note mustn't re-render it
}

/** A view renders into `main` and may return a cleanup function (maps, observers). */
export type Cleanup = void | (() => void);

/** Links to our own pages are handled here; Ctrl/Cmd/Shift/middle click keep the browser's behaviour (new tab …). */
function interceptLinks(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | SVGAElement | null;
  if (!a) return;
  const raw = a instanceof SVGAElement ? a.href.baseVal : a.getAttribute('href')!;
  if (a.getAttribute('target') || a.hasAttribute('download') || !raw.startsWith('/') || raw.startsWith('//')) return;
  const url = new URL(raw, location.origin);
  if (/\.[a-z0-9]+$/i.test(url.pathname) || url.pathname.startsWith('/v1/')) return; // files (health.html, sitemap.xml)
  e.preventDefault();
  if (url.pathname + url.search !== location.pathname + location.search) navigate(url.pathname + url.search + url.hash);
  else if (url.hash) {
    // the same page at another place ([[#Heading]] links of the documentation): scroll there, "back" returns
    const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
    if (!target) return;
    saveScroll();
    history.pushState(null, '', url.hash);
    target.scrollIntoView();
  }
}

export function start(onRoute: (route: Route) => void) {
  // old addresses (#/artists/vincent-van-gogh) keep working
  if (location.hash.startsWith('#/')) history.replaceState(null, '', location.hash.slice(1) || '/');
  // patrons became people (API migration 024): /patrons/theo-van-gogh → /people/theo-van-gogh
  if (/^\/patrons(\/|$)/.test(location.pathname)) history.replaceState(null, '', location.pathname.replace(/^\/patrons/, '/people') + location.search);
  onRouteHandler = onRoute;
  // back/forward to another page re-renders; a jump within the page (footnotes: #…-n1) is the browser's to scroll
  window.addEventListener('popstate', () => location.pathname + location.search !== rendered && run(history.state?.scroll));
  document.addEventListener('click', interceptLinks);
  run(history.state?.scroll); // a reload keeps the position too
}
