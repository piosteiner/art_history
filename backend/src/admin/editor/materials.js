// Materials (artworks): the list stays free to type (one per line), and terms can be added with a click —
//   "from the medium": terms found in the medium text ("Ink and colour on paper" → ink · paper; "Öl auf Leinwand" → oil paint ·
//                      canvas, through the glossary terms' names in every language), re-checked as it changes
//   "matching …":      while a line is typed, the terms that fit it — used on other works, or a glossary material under
//                      any of its names ("lein" → canvas) —, the best first; a click or Tab replaces the line with it
//   "most used":       otherwise the 12 terms used most often (data-used comes most used first), "all N…" opens the rest A–Z
// textarea[data-suggest-from] names the medium input; data-used holds the terms in use (src/admin/forms.js).
import { fold } from '../../fold';  // accents and special letters off (src/fold.js)

// Common materials, and words in a medium that mean one of them. Terms in use are matched too.
const KNOWN = ['ink', 'paper', 'silk', 'canvas', 'oil paint', 'tempera', 'watercolour', 'gouache', 'pigment', 'gold leaf',
  'silver leaf', 'gold', 'silver', 'bronze', 'copper', 'iron', 'brass', 'wood', 'lacquer', 'mother-of-pearl', 'ivory',
  'marble', 'limestone', 'sandstone', 'granite', 'stone', 'clay', 'terracotta', 'porcelain', 'stoneware', 'earthenware',
  'glass', 'plaster', 'wax', 'charcoal', 'graphite', 'chalk', 'pastel', 'parchment', 'vellum', 'linen', 'cotton', 'bamboo', 'jade'];
const SYNONYMS = { oil: 'oil paint', oils: 'oil paint', 'oil-on': 'oil paint', watercolor: 'watercolour', colour: null, color: null,
  gilt: 'gold leaf', gilded: 'gold leaf', 'gold-leaf': 'gold leaf', terra: null, cotta: null, washi: 'paper' };

const words = (s) => fold(s).split(/[^a-z-]+/).filter(Boolean);

function fromMedium(medium, vocabulary) {
  const text = ` ${words(medium).join(' ')} `;
  const found = new Map();  // term → where it appears in the medium (for the order)
  const add = (t, at) => { if (t && at >= 0 && !found.has(t)) found.set(t, at); };
  // multi-word terms first (oil paint, gold leaf), then single words with simple plurals
  for (const term of [...vocabulary].sort((a, b) => b.length - a.length)) {
    const w = words(term).join(' ');
    if (!w) continue;
    const at = text.indexOf(` ${w} `);
    add(term, at >= 0 ? at : text.indexOf(` ${w}s `));
  }
  for (const w of words(medium)) if (SYNONYMS[w]) add(SYNONYMS[w], text.indexOf(` ${w} `));
  return [...found].sort((a, b) => a[1] - b[1]).map(([t]) => t);  // in the order of the medium
}

function chip(term, onAdd, extraClass = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `chip ${extraClass}`.trim();
  b.textContent = `+ ${term}`;
  b.title = `Add “${term}”`;
  b.addEventListener('click', () => onAdd(term));
  return b;
}

export function initMaterials() {
  document.querySelectorAll('textarea[data-suggest-from]').forEach((ta) => {
    const medium = document.getElementById(ta.dataset.suggestFrom);
    let used = [];
    try { used = JSON.parse(ta.dataset.used || '[]'); } catch { used = []; }
    // glossary terms (migration 071): every name, any language → the term's main name ("leinwand" → canvas)
    let terms = {};
    try { terms = JSON.parse(ta.dataset.terms || '{}'); } catch { terms = {}; }
    const main = Object.fromEntries(Object.entries(terms).map(([n, m]) => [fold(n), m]));
    const asTerm = (t) => main[fold(t)] || t;
    const box = Object.assign(document.createElement('div'), { className: 'material-suggestions' });
    const fieldBox = ta.closest('.field');
    const usedHint = fieldBox.querySelector('.used-terms');
    if (usedHint) usedHint.hidden = true;  // replaced by the clickable list
    (usedHint || ta).after(box);
    box.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });  // the field keeps the cursor

    const current = () => ta.value.split('\n').map((s) => s.trim()).filter(Boolean);
    const rank = new Map(used.map((t, i) => [t, i]));  // the most used first
    // every name a term can be found by: the terms in use, the glossary's materials under each of their names
    const names = [...new Map([...used.map((t) => [fold(t), t]), ...Object.entries(terms).map(([n, m]) => [fold(n), m])]).entries()]
      .map(([f, term]) => ({ f, term, label: Object.keys(terms).find((n) => fold(n) === f && fold(term) !== f) || '' }));
    // the line the cursor is on, and where it starts and ends
    const typing = () => {
      const v = ta.value;
      const at = ta.selectionStart ?? v.length;
      const from = v.lastIndexOf('\n', at - 1) + 1;
      const to = v.indexOf('\n', at) < 0 ? v.length : v.indexOf('\n', at);
      return { from, to, text: v.slice(from, to).trim() };
    };
    const matches = (q) => {
      const f = fold(q);
      if (!f) return [];
      const best = new Map();  // term → { score, label }
      for (const n of names) {
        const score = n.f.startsWith(f) ? 0 : n.f.split(/[^a-z0-9]+/).some((w) => w.startsWith(f)) ? 1 : n.f.includes(f) ? 2 : -1;
        if (score < 0) continue;
        const was = best.get(n.term);
        if (!was || score < was.score) best.set(n.term, { score, label: n.label });
      }
      const have = new Set(current().map(fold));
      return [...best].filter(([t]) => !have.has(fold(t)) || fold(t) === f)
        .sort((a, b) => a[1].score - b[1].score || (rank.get(a[0]) ?? 1e6) - (rank.get(b[0]) ?? 1e6) || a[0].localeCompare(b[0]))
        .slice(0, 10).map(([term, { label }]) => ({ term, label }));
    };
    const add = (term) => {
      const list = current();
      if (list.some((t) => fold(t) === fold(term))) return;
      ta.value = [...list, term].join('\n');
      ta.dispatchEvent(new Event('input', { bubbles: true }));  // drafts / the shared working copy
      render();
    };
    // the line being typed becomes the term; the cursor on a fresh line after it, ready for the next one
    const take = (term) => {
      const { from, to } = typing();
      const v = ta.value;
      const rest = v.slice(to).replace(/^\n/, '');
      const before = v.slice(0, from);
      ta.value = `${before}${term}\n${rest}`;
      const caret = before.length + term.length + 1;
      ta.setSelectionRange(caret, caret);
      ta.focus();
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      render();
    };
    const row = (label, chips, extra) => {
      const r = Object.assign(document.createElement('div'), { className: 'chips' });
      r.append(Object.assign(document.createElement('span'), { className: 'muted small', textContent: label }), ...chips);
      if (extra) r.append(extra);
      return r;
    };
    let showAll = false;
    let first = null;  // what Tab takes
    const render = () => {
      const have = new Set(current().map(fold));
      const suggested = medium ? [...new Set(fromMedium(medium.value, [...new Set([...KNOWN, ...used, ...Object.keys(terms)])]).map(asTerm))]
        .filter((t) => !have.has(fold(t))) : [];
      box.replaceChildren();
      if (suggested.length) box.append(row('From the medium:', suggested.map((t) => chip(t, add, 'suggested'))));
      const q = document.activeElement === ta ? typing().text : '';
      const exact = q && used.some((t) => fold(t) === fold(q));
      const found = q && !exact ? matches(q) : [];
      first = found[0] ? found[0].term : null;
      if (q && !exact) {
        box.append(found.length
          ? row(`Matching “${q}”:`, found.map(({ term, label }) => {
            const b = chip(term, take, 'match');
            if (label) b.textContent = `+ ${term} (${label})`;
            return b;
          }), Object.assign(document.createElement('span'), { className: 'muted small', textContent: 'Tab takes the first' }))
          : row(`“${q}”:`, [], Object.assign(document.createElement('span'), { className: 'muted small', textContent: 'a new term — not used on any work yet; check the spelling' })));
        return;
      }
      const others = used.filter((t) => !have.has(fold(t)) && !suggested.includes(t));
      if (!others.length) return;
      const shown = showAll ? [...others].sort((a, b) => a.localeCompare(b)) : others.slice(0, 12);
      let more = null;
      if (others.length > 12) {
        more = Object.assign(document.createElement('button'), { type: 'button', className: 'link small',
          textContent: showAll ? 'fewer' : `all ${others.length}…` });
        more.addEventListener('click', () => { showAll = !showAll; render(); });
      }
      box.append(row(showAll ? 'Used before (A–Z):' : 'Most used:', shown.map((t) => chip(t, add)), more));
    };
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey && first) { e.preventDefault(); take(first); }
    });
    ta.addEventListener('keyup', (e) => { if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) render(); });
    ta.addEventListener('click', render);
    ta.addEventListener('focus', render);
    // leaving the field: back to the most used — later, so a click on a chip still lands
    ta.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== ta) render(); }, 200));
    for (const el of [medium, ta].filter(Boolean)) { el.addEventListener('input', render); el.addEventListener('change', render); }
    render();
  });
}
