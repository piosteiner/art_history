// The family tree on a person's or artist's page (API /v1/family, migration 261; owner 2026-11-30): two generations
// up and two down to start, every branch openable further; the kind of each tie (adopted, born outside marriage,
// adopted heir, morganatic …) on its line and as a tag; a gap where no parents are recorded.
import { getFamily } from '../api';
import { BOX_H, BOX_W, COUPLE_GAP, layoutFamily, ROW_H, STUB_H, type Layout } from '../family-layout';
import { html, link, render, trusted } from '../html';
import type { FamilyLink, FamilyTree } from '../types';

const MAX = 8;
/** The year of a date label: "9 August 1549" → "1549", "c. 1180" → "c. 1180", "3rd century BCE" stays. */
const yearOf = (label: string | null) => {
  if (!label) return null;
  if (/century|BCE|BC\b/.test(label)) return label;
  const m = /(\d{3,4})(?!.*\d{3,4})/.exec(label);
  return m ? `${/^(c\.|ca\.|circa)/i.test(label) ? 'c. ' : ''}${m[1]}` : label;
};
const DASH: Record<string, string> = { solid: '', dashed: '6 4', dotted: '2 4' };
const lineOf = (l: FamilyLink) => (l.kinship?.line ?? (l.certainty === 'attested' ? 'solid' : 'dotted'));
const ENDED: Record<string, string> = { death: 'ended by death', divorce: 'divorced', annulment: 'annulled', separation: 'separated' };

/** Fills `el` (a section) with the tree around plural/slug; hides it when there is no family to show. */
export function familyTree(el: HTMLElement, plural: 'people' | 'artists', slug: string, current: () => boolean) {
  let up = 2;
  let down = 2;
  const load = () => getFamily(plural, slug, up, down).then((tree) => {
    if (!current()) return;
    if (tree.people.length < 2) { el.hidden = true; return; }
    el.hidden = false;
    draw(tree);
  }).catch(() => { el.hidden = true; });

  function draw(tree: FamilyTree) {
    const lay = layoutFamily(tree);
    const rootBox = lay.placed.get(tree.root);
    const gensUp = -Math.min(...lay.rows);
    const gensDown = Math.max(...lay.rows);
    const anyMoreUp = tree.people.some((p) => p.more_up);
    const anyMoreDown = tree.people.some((p) => p.more_down);
    render(el, html`<h2>Family tree</h2>
      <p class="muted small">From the family links on this site: ${gensUp ? `${gensUp} generation${gensUp > 1 ? 's' : ''} up` : 'no parents recorded'},
        ${gensDown ? `${gensDown} down` : 'no children recorded'}. Dashed lines: adoption, step-family, partners; dotted: a claimed or uncertain tie.
        <a href="/graph/${plural}/${encodeURIComponent(slug)}?categories=family">The whole family in the network →</a></p>
      <div class="family-controls">
        <button type="button" data-more="up" ${up >= MAX || !anyMoreUp ? 'disabled' : ''}>▲ One more generation up</button>
        <button type="button" data-more="down" ${down >= MAX || !anyMoreDown ? 'disabled' : ''}>▼ One more generation down</button>
        ${up > 2 || down > 2 ? html`<button type="button" data-more="reset">Back to two each way</button>` : ''}
      </div>
      <div class="family-scroll"><div class="family-canvas" style="width:${lay.width}px;height:${lay.height}px">
        ${svg(lay)}
        ${[...lay.placed.values()].map(({ person: p, x, y }) => {
          // years in the box ("1549–1609"), the dates as written in the tooltip
          const full = p.born || p.died ? `${p.born ?? '?'} – ${p.died ?? ''}` : p.active ? `active ${p.active}` : '';
          const life = p.born || p.died ? `${yearOf(p.born) ?? '?'}–${yearOf(p.died) ?? ''}` : p.active ? `active ${p.active}` : '';
          // a tag per kind of tie to the parents: once when both parents' links say the same (born outside marriage),
          // with the parent named when they differ (adopted by one of them)
          const ups = lay.parentsOf.get(p.id) ?? [];
          const nameOf = (id: string) => lay.placed.get(id)?.person.name ?? '';
          const kinds = [...new Set(ups.filter((l) => l.kinship && l.kinship.code !== 'biological').map((l) => l.kinship!.code))];
          const tags = kinds.map((code) => {
            const of = ups.filter((l) => l.kinship?.code === code); const k = of[0].kinship!;
            return { text: k.tag, title: of.length === ups.length ? k.description : `${k.label} ${of.map((l) => nameOf(l.to)).join(' and ')} — ${k.description}` };
          });
          const doubts = [...new Set(ups.filter((l) => l.certainty !== 'attested').map((l) => l.certainty))];
          return html`<div class="family-box${p.id === tree.root ? ' family-root' : ''}" style="left:${x}px;top:${y}px;width:${BOX_W}px;height:${BOX_H}px">
            ${p.id === tree.root ? html`<b>${p.name}</b>` : link(p.type, p.slug, p.name)}
            ${life ? html`<span class="family-life" title="${full}">${life}</span>` : ''}
            ${tags.length || doubts.length ? html`<span class="family-tags">${tags.map((t) => html`<span class="tag" title="${t.title}">${t.text}</span>`)}${doubts.map((c) => html`<span class="tag" title="This tie is ${c}">${c}</span>`)}</span>` : ''}
            ${p.more_up ? html`<button type="button" class="family-more up" data-up="${String(-p.generation + 1)}" title="Show ${p.name}'s parents">▲</button>` : ''}
            ${p.more_down ? html`<button type="button" class="family-more down" data-down="${String(p.generation + 1)}" title="Show ${p.name}'s children">▼</button>` : ''}
          </div>`;
        })}
        ${gaps(lay, tree)}
      </div></div>
      ${tree.truncated ? html`<p class="muted small">Cut off at 400 people.</p>` : ''}`);
    el.querySelectorAll<HTMLButtonElement>('button[data-more]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.more === 'up') up = Math.min(up + 1, MAX);
      else if (b.dataset.more === 'down') down = Math.min(down + 1, MAX);
      else { up = 2; down = 2; }
      load();
    }));
    el.querySelectorAll<HTMLButtonElement>('button.family-more').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.up) up = Math.min(Math.max(up, Number(b.dataset.up)), MAX);
      if (b.dataset.down) down = Math.min(Math.max(down, Number(b.dataset.down)), MAX);
      load();
    }));
    // the centre in view on a narrow screen
    const scroll = el.querySelector<HTMLElement>('.family-scroll');
    if (scroll && rootBox) scroll.scrollLeft = Math.max(0, rootBox.x + BOX_W / 2 - scroll.clientWidth / 2);
  }
  load();
}

/** "Parents not recorded": a dashed stub above the centre and above every ancestor without recorded parents. */
function gaps(lay: Layout, tree: FamilyTree) {
  // only those on the centre's line upwards: the centre and the parents (of parents …) reached from it
  const line = new Set<string>([tree.root]);
  let frontier = [tree.root];
  while (frontier.length) {
    const next: string[] = [];
    for (const id of frontier) for (const l of lay.parentsOf.get(id) ?? []) if (!line.has(l.to)) { line.add(l.to); next.push(l.to); }
    frontier = next;
  }
  return [...line].map((id) => lay.placed.get(id)).filter((p) => p && p.person.parents === 0)
    .map((p) => html`<div class="family-gap" style="left:${p!.x + 14}px;top:${p!.y - STUB_H - 6}px;width:${BOX_W - 28}px;height:${STUB_H}px"
      title="No parents of ${p!.person.name} are recorded on this site yet">parents not recorded</div>`);
}

/** The lines: couples side by side (double for a marriage), a bar from each couple or parent down to its children. */
function svg(lay: Layout) {   // built from numbers and escaped names only
  const at = (id: string) => lay.placed.get(id)!;
  const parts: string[] = [];
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const title = (s: string) => `<title>${esc(s)}</title>`;
  // couples
  for (const l of lay.spouses) {
    const a = at(l.from); const b = at(l.to);
    if (!a || !b || a.y !== b.y) continue;
    const [left, right] = a.x < b.x ? [a, b] : [b, a];
    const y = left.y + BOX_H / 2;
    const x1 = left.x + BOX_W; const x2 = right.x;
    const married = !l.kinship || ['marriage', 'morganatic'].includes(l.kinship.code);
    const dash = DASH[lineOf(l)];
    const tip = `${left.person.name} ${l.kinship?.label ?? 'married to'} ${right.person.name}${l.period ? ` (${l.period.label})` : ''}${l.ended_by ? `, ${ENDED[l.ended_by] ?? l.ended_by}` : ''}`;
    const gapped = x2 - x1 > COUPLE_GAP + 4;   // not neighbours: a curve over the boxes between them
    const path = gapped ? `M${x1 - BOX_W / 2},${left.y} C${x1 - BOX_W / 2},${left.y - 30} ${x2 + BOX_W / 2},${left.y - 30} ${x2 + BOX_W / 2},${left.y}` : `M${x1},${y} L${x2},${y}`;
    parts.push(`<g class="family-couple${l.ended_by ? ' ended' : ''}">${title(tip)}<path d="${path}" stroke-dasharray="${dash}"/>${married && !gapped ? `<path d="M${x1},${y + 4} L${x2},${y + 4}" stroke-dasharray="${dash}"/>` : ''}</g>`);
  }
  // children under their parents: group by the set of parents in the tree
  const groups = new Map<string, { parents: string[]; kids: { id: string; link: FamilyLink }[] }>();
  for (const [child, links] of lay.parentsOf) {
    const ps = links.map((l) => l.to).filter((p) => lay.placed.has(p)).sort();
    if (!ps.length || !lay.placed.has(child)) continue;
    const key = ps.join('+');
    const g = groups.get(key) ?? { parents: ps, kids: [] };
    // the child's own line takes the style of its least certain tie (adopted, claimed …)
    const own = links.find((l) => lineOf(l) !== 'solid') ?? links[0];
    g.kids.push({ id: child, link: own });
    groups.set(key, g);
  }
  for (const { parents, kids } of groups.values()) {
    const ps = parents.map(at);
    const py = Math.max(...ps.map((p) => p.y));
    const startX = ps.length > 1 ? (Math.min(...ps.map((p) => p.x)) + BOX_W + Math.max(...ps.map((p) => p.x))) / 2 : ps[0].x + BOX_W / 2;
    const startY = ps.length > 1 && ps.every((p) => p.y === py) ? py + BOX_H / 2 + 4 : py + BOX_H;
    const ky = Math.min(...kids.map((k) => at(k.id).y));
    const barY = ky - (ROW_H - BOX_H) / 2;
    const xs = kids.map((k) => at(k.id).x + BOX_W / 2);
    const minX = Math.min(startX, ...xs); const maxX = Math.max(startX, ...xs);
    parts.push(`<path d="M${startX},${startY} L${startX},${barY} M${minX},${barY} L${maxX},${barY}"/>`);
    for (const k of kids) {
      const c = at(k.id);
      const tip = `${c.person.name}: ${k.link.kinship?.label ?? 'child of'} ${parents.map((p) => at(p).person.name).join(' and ')}${k.link.certainty !== 'attested' ? ` (${k.link.certainty})` : ''}`;
      parts.push(`<g>${title(tip)}<path d="M${c.x + BOX_W / 2},${barY} L${c.x + BOX_W / 2},${c.y}" stroke-dasharray="${DASH[lineOf(k.link)]}"/></g>`);
    }
  }
  // siblings recorded only as siblings (no shared parent in the tree): a bracket above them
  for (const l of lay.siblings) {
    const a = at(l.from); const b = at(l.to);
    if (!a || !b || a.y !== b.y) continue;
    const shared = (lay.parentsOf.get(l.from) ?? []).some((x) => (lay.parentsOf.get(l.to) ?? []).some((y) => y.to === x.to));
    if (shared) continue;
    const [p, q] = a.x < b.x ? [a, b] : [b, a];
    const y = p.y - 10;
    parts.push(`<g>${title(`${p.person.name} ${l.kinship?.label ?? 'sibling of'} ${q.person.name}`)}<path d="M${p.x + BOX_W / 2},${p.y} L${p.x + BOX_W / 2},${y} L${q.x + BOX_W / 2},${y} L${q.x + BOX_W / 2},${q.y}" stroke-dasharray="${DASH[lineOf(l)]}"/></g>`);
  }
  return html`<svg class="family-lines" width="${String(lay.width)}" height="${String(lay.height)}" aria-hidden="true">${trusted(parts.join(''))}</svg>`;
}
