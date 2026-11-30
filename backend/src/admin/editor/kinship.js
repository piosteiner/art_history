// The relationship form's "Kind of tie" menus (migration 261): only the one for the chosen relationship type shows —
// child of / parent of → child_of's kinds, married to → married_to's and "Ended", sibling of → sibling_of's. Without
// script all show, each labelled with its type.
export function wireKinship(root = document) {
  root.querySelectorAll('form').forEach((form) => {
    const type = form.querySelector('select[name="type"]');
    const fields = form.querySelectorAll('[data-kinship-for]');
    if (!type || !fields.length) return;
    const sync = () => {
      const code = type.value.replace(/^~/, '');
      fields.forEach((f) => { f.hidden = f.dataset.kinshipFor !== code; });
      const row = form.querySelector('.kinship-fields');
      const any = [...fields].some((f) => !f.hidden);
      if (row) row.hidden = !any;
      if (row && row.nextElementSibling?.classList.contains('hint')) row.nextElementSibling.hidden = !any;
    };
    type.addEventListener('change', sync);
    sync();
  });
}
