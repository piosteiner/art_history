// The entry page edits its fields in place (owner 2026-12-28, after the before/after mock-up "one page per entry"):
// every section of fields is shown read as published (.ip-card) with an Edit; the form's section of the same name sits
// closed right after it (form.inplace — forms.js; the form and the cards share one column: .ip, CSS order). Edit — or a
// click on a value — swaps the card for the inputs; Done or Esc swaps back. Several can be open at once.
//
// Nothing is started just by looking: the shared working copy (collab.js) is fetched from …/working-copy and joined
// when the first section opens, and only then does the page count as "editing" for others (live.setMode). The Publish
// bar shows once something waits for Publish; a card names its section's waiting changes (unpublished.js marks the
// fields, this module reads the marks).
import { startCollab } from './collab';

export function initInplace(live, enhance) {
  const box = document.querySelector('.ip[data-inplace]');
  const form = box && box.querySelector('form.inplace');
  if (!form) return;
  const cardOf = (id) => box.querySelector(`.ip-card[data-sec="${CSS.escape(id)}"]`);
  const sectionOf = (id) => form.querySelector(`.form-section[data-sec="${CSS.escape(id)}"]`);

  // --- the working copy, on first use -------------------------------------------------------------------------------
  let starting = null;
  const start = () => {
    if (starting) return starting;
    starting = (async () => {
      if (!live) {   // no live connection (old browser): the form posts as it is, against the version it was opened at
        form.querySelectorAll('textarea.md').forEach((ta) => enhance(ta));
        return;
      }
      live.setMode('edit');   // others now see "editing"; the server lets this page join the working copy
      const res = await fetch(form.dataset.collabUrl, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`working copy: ${res.status}`);
      const copy = await res.json();
      form.dataset.collab = copy.key;
      form.dataset.state = copy.state;
      startCollab(form, live, enhance);
    })().catch((err) => {
      console.error(err);
      starting = null;
      const p = Object.assign(document.createElement('p'), { className: 'flash error', textContent: 'The working copy could not be opened — try again, or use “Edit all fields”.' });
      box.before(p);
    });
    return starting;
  };

  // --- open / close -------------------------------------------------------------------------------------------------
  const sync = () => {
    box.classList.toggle('ip-active', !!form.querySelector('.form-section.ip-open'));
  };
  const open = async (id, focusLabel = null) => {
    const card = cardOf(id);
    const sec = sectionOf(id);
    if (!card || !sec) return;
    card.hidden = true;
    sec.classList.add('ip-open');
    // a section whose every field the kind leaves out (editor/relevance.js hides them while empty) shows them all —
    // the editor asked for it
    sec.classList.toggle('ip-all', ![...sec.querySelectorAll('.field')].some((f) => !f.hidden));
    card.querySelector('.ip-edit')?.setAttribute('aria-expanded', 'true');
    sync();
    window.dispatchEvent(new Event('resize'));   // a map in the section was laid out at zero size (Leaflet measures again)
    await start();
    // the field that was clicked, else the first one
    const fields = [...sec.querySelectorAll('.field')].filter((f) => f.offsetParent !== null);
    const field = (focusLabel && fields.find((f) => (f.querySelector('label')?.textContent || '').trim().toLowerCase().startsWith(focusLabel.toLowerCase()))) || fields[0];
    const target = field && field.querySelector('.cm-content, input:not([type=hidden]), textarea:not([hidden]), select');
    if (target) target.focus({ preventScroll: true });
    sec.scrollIntoView({ block: 'nearest' });
  };
  const close = (id) => {
    const card = cardOf(id);
    const sec = sectionOf(id);
    if (!card || !sec) return;
    // a value just typed first goes into the working copy (change events), then the section closes
    if (sec.contains(document.activeElement)) document.activeElement.blur();
    sec.classList.remove('ip-open', 'ip-all');
    card.hidden = false;
    const btn = card.querySelector('.ip-edit');
    btn?.setAttribute('aria-expanded', 'false');
    btn?.focus({ preventScroll: true });
    sync();
    marks();
  };

  box.addEventListener('click', (e) => {
    const edit = e.target.closest('.ip-edit');
    if (edit) { open(edit.dataset.sec); return; }
    const done = e.target.closest('.ip-done');
    if (done) { close(done.dataset.sec); return; }
    // a click on a value (not on a link, a source marker or another control) edits it
    const dd = e.target.closest('.ip-card dd');
    if (dd && !e.target.closest('a, button, summary, details, input, select, textarea, label, form') && !window.getSelection()?.toString()) {
      const dt = dd.previousElementSibling;
      open(dd.closest('.ip-card').dataset.sec, dt && dt.tagName === 'DT' ? dt.textContent.trim() : null);
    }
  });
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const sec = e.target.closest('.form-section[data-sec]');
    // Esc inside a suggestion list or a dialog closes that first (they stop the event)
    if (sec && !e.target.closest('dialog, .autocomplete-list, .cm-tooltip')) { e.preventDefault(); close(sec.dataset.sec); }
  });
  // a link to a field (the checklist "Still to fill in", error lists, the section list) opens its section first
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || a.getAttribute('href').length < 2) return;
    const target = document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1)));
    const sec = target && target.closest('.form-section[data-sec]:not(.ip-open)');
    if (sec) { e.preventDefault(); open(sec.dataset.sec).then(() => { target.scrollIntoView({ block: 'center' }); if (target.focus) target.focus(); }); }
  }, true);

  // --- what waits for Publish, named on each card; the Publish bar only then ----------------------------------------
  function marks() {
    const waiting = new Map();   // section id → ["Medium (published: Oil on canvas)", …]
    for (const field of form.querySelectorAll('.field.unpublished')) {
      const sec = field.closest('.form-section[data-sec]');
      if (!sec) continue;
      const label = (field.querySelector('label')?.textContent || '').replace(/\s+/g, ' ').trim();
      if (!label) continue;
      if (!waiting.has(sec.dataset.sec)) waiting.set(sec.dataset.sec, []);
      waiting.get(sec.dataset.sec).push(label);
    }
    for (const card of box.querySelectorAll('.ip-card')) {
      const list = waiting.get(card.dataset.sec) || [];
      const note = card.querySelector('.ip-waiting');
      const tag = card.querySelector('.ip-waiting-tag');
      tag.hidden = !list.length;
      note.hidden = !list.length;
      note.textContent = list.length ? `Waiting for Publish: ${list.join(' · ')} — shown above as published; Edit shows the new value.` : '';
    }
    box.classList.toggle('has-changes', waiting.size > 0 || !!form.querySelector('.field.unpublished'));
  }
  form.addEventListener('unpublished-checked', marks);
  marks();
}
