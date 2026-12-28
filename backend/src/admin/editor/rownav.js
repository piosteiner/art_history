// Working through a list by keyboard (Quality page, Inbox): rows marked data-nav-row.
//   J / K  next / previous row (scrolled into view, outlined)   Enter or E  open its entry (a[data-nav-open])
//   R      Enrich… (a[data-nav-enrich])                          O  "OK…": opens the row's box and puts the cursor in "why"
//   C      open a case (a.qa-case)                               S  skip for today (Inbox: rows with data-nav-skip)
// Keys typed into a field, or with Ctrl/Alt/⌘, are left alone. The Inbox also shows the active row's details in its
// side pane (.inbox-pane, filled from the row's .inbox-detail).
const SKIP_KEY = 'arthistory-admin:inbox-skipped';
const today = () => new Date().toISOString().slice(0, 10);

function skipped() {
  try {
    const v = JSON.parse(localStorage.getItem(SKIP_KEY) || '{}');
    return v.day === today() ? new Set(v.keys || []) : new Set();
  } catch { return new Set(); }
}
function saveSkipped(set) {
  try { localStorage.setItem(SKIP_KEY, JSON.stringify({ day: today(), keys: [...set] })); } catch { /* for this page */ }
}

export function initRowNav() {
  const rowsNow = () => [...document.querySelectorAll('[data-nav-row]')].filter((r) => !r.hidden && r.offsetParent !== null);
  if (!document.querySelector('[data-nav-row]')) return;
  let current = null;
  const pane = document.querySelector('.inbox-pane');

  // the Inbox: rows skipped today stay hidden (a count says so, with a way to show them again)
  const skip = skipped();
  const skipNote = document.querySelector('.inbox-skipped');
  const applySkips = () => {
    let n = 0;
    for (const r of document.querySelectorAll('[data-nav-skip]')) {
      const hide = skip.has(r.dataset.navSkip);
      r.hidden = hide;
      if (hide) n += 1;
    }
    if (skipNote) {
      skipNote.hidden = !n;
      const t = skipNote.querySelector('.inbox-skipped-n');
      if (t) t.textContent = `${n} skipped for today`;
    }
  };
  applySkips();
  if (skipNote) skipNote.querySelector('button')?.addEventListener('click', () => { skip.clear(); saveSkipped(skip); applySkips(); });

  const select = (row, { scroll = true } = {}) => {
    if (current) current.classList.remove('nav-active');
    current = row;
    if (!row) { if (pane) pane.replaceChildren(); return; }
    row.classList.add('nav-active');
    if (scroll) row.scrollIntoView({ block: 'nearest' });
    if (pane) {
      const d = row.querySelector('.inbox-detail');
      pane.replaceChildren(...(d ? [...d.cloneNode(true).childNodes] : []));
    }
  };
  const move = (step) => {
    const rows = rowsNow();
    if (!rows.length) return;
    const i = rows.indexOf(current);
    select(rows[i < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, i + step))]);
  };
  if (pane) { const first = rowsNow()[0]; if (first) select(first, { scroll: false }); }
  document.addEventListener('click', (e) => {
    const row = e.target.closest('[data-nav-row]');
    if (row && pane && !e.target.closest('a, button, summary, input, label')) select(row, { scroll: false });
  });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (e.target.closest('input, textarea, select, [contenteditable], dialog')) return;
    const k = e.key.toLowerCase();
    if (k === 'j') { e.preventDefault(); move(1); return; }
    if (k === 'k') { e.preventDefault(); move(-1); return; }
    if (!current) return;
    const click = (sel) => { const el = current.querySelector(sel); if (el) { e.preventDefault(); el.click(); } return !!el; };
    if (k === 'enter' || k === 'e') click('a[data-nav-open]');
    else if (k === 'r') click('a[data-nav-enrich]');
    else if (k === 'c') click('a.qa-case');
    else if (k === 'o') {
      const d = current.querySelector('details.qa-ok');
      if (d) { e.preventDefault(); d.open = true; d.querySelector('input[name=note]')?.focus(); }
    } else if (k === 's' && current.dataset.navSkip) {
      e.preventDefault();
      skip.add(current.dataset.navSkip);
      saveSkipped(skip);
      const next = rowsNow()[rowsNow().indexOf(current) + 1] || null;
      applySkips();
      select(next);
    }
  });
}
