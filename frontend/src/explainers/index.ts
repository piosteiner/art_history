// Interactive explainers in the documentation (2026-12-15). The Markdown names one as ![[erklärung:<name>]]; the API
// renders a marked placeholder (backend src/pages.js: <span class="explainer" data-explainer="…">), and here the site
// loads that explainer into it — each its own module, fetched only when a chapter contains it. A name without a module
// keeps its placeholder line. Each module exports mount(el): it fills el and fetches what it needs itself (api.ts).
import './explainers.css';

type Mount = (el: HTMLElement) => void | Promise<void>;
const LOADERS: Record<string, () => Promise<{ mount: Mount }>> = {
  datenbank: () => import('./datenbank'),
  suche: () => import('./suche'),
  'provenienz-karte': () => import('./provenienz-karte'),
  netzwerk: () => import('./netzwerk'),
  anfrage: () => import('./anfrage'),
};

export function mountExplainers(root: HTMLElement) {
  for (const span of root.querySelectorAll<HTMLElement>('span.explainer[data-explainer]')) {
    const load = LOADERS[span.dataset.explainer ?? ''];
    if (!load) continue;
    // the placeholder sits in a paragraph of its own: the explainer takes the paragraph's place, as a block
    const p = span.parentElement;
    const alone = p?.tagName === 'P' && p.childNodes.length === 1;
    const box = document.createElement('div');
    box.className = 'xpl';
    box.dataset.explainer = span.dataset.explainer;
    box.innerHTML = '<p class="muted small">Erklärung wird geladen…</p>';
    (alone ? p! : span).replaceWith(box);
    load().then((m) => m.mount(box)).catch(() => {
      box.innerHTML = '<p class="muted small">Diese Erklärung konnte nicht geladen werden.</p>';
    });
  }
}
