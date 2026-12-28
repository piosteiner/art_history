// Follows the scrolling: the section in view is marked in the edit form's sections list (.form-nav, forms.js) and in
// an entry's tabs on its page (.entry-tabs, entry-head.js — Overview until a tab's section reaches the top).
// links: a function — the form's list is rebuilt when a kind reorders the sections (editor/relevance.js)
function spy(links, pick) {
  const targetsNow = () => links().map((a) => [a, document.getElementById(decodeURIComponent(a.getAttribute('href').split('#')[1] || ''))]).filter(([, t]) => t);
  if (!targetsNow().length) return;
  let frame = 0;
  const update = () => {
    frame = 0;
    const targets = targetsNow();
    const line = 120;   // px below the top: under the tabs that stay there
    let current = null;
    for (const [a, t] of targets) if (!t.closest('[hidden]') && t.getBoundingClientRect().top <= line) current = a;
    pick(current);
  };
  addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(update); }, { passive: true });
  addEventListener('resize', () => { if (!frame) frame = requestAnimationFrame(update); });
  update();
}

export function initFormNav() {
  const nav = document.querySelector('form.form .form-nav');
  if (nav) {
    spy(() => [...nav.querySelectorAll('a')], (current) => {
      for (const a of nav.querySelectorAll('a')) {
        if (a === current) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
      }
    });
  }
  const tabs = document.querySelector('.entry-tabs');
  if (tabs && document.body.dataset.pageMode === 'view') {
    const inPage = [...tabs.querySelectorAll('a[href^="#"]')].filter((a) => a.dataset.tab !== 'overview');
    const overview = tabs.querySelector('a[data-tab="overview"]');
    spy(() => inPage, (current) => {
      for (const a of tabs.querySelectorAll('a')) a.removeAttribute('aria-current');
      (current || overview)?.setAttribute('aria-current', current ? 'location' : 'page');
    });
  }
}
