// The art history database as a board's content (piogino-board's adapter, backend 268): the full-text search finds
// entries, a card's "Add related…" lists its relationships (and an artwork's makers and holder), grouped by kind —
// an artwork's provenance as a chain in order, a person's family as a tree, an artist's or museum's works as a grid;
// "Connect the cards" draws the relationships among the cards on the board; timelines get the entries' dates.
// Lines a board draws never change the database (owner 2026-12-11): this only reads.
import type { BoardAdapter, BoardEntry, RelatedEntry, RelatedGroup, RelatedLink } from './vendor/piogino-board/piogino-board';
import { getEntity, getFamily, getPreviews, PLURAL, searchText } from './api';
import { ownImageUrl, TYPE_LABEL, thumb } from './html';
import type { Category, CreatorRef, DateRange, EntityType, EntryHint, FamilyLink, ProvenanceStep, Ref, Relationship, TextHit } from './types';

const TYPE_COLOR: Record<EntityType, string> = {
  artist: '#b4462b', artwork: '#2f63c9', place: '#2f6f73', movement: '#5b4fbf', institution: '#3b4fa0', person: '#a0702a',
  polity: '#6c6c74', event: '#d4237a', literature: '#13817d', term: '#7a7a2a', source: '#555',
};
const GROUP: Record<Category, string> = {
  presence: 'Places and stays', association: 'Associations', influence: 'Influence', education: 'Teachers and students',
  collaboration: 'Collaboration', membership: 'Membership', patronage: 'Patronage', provenance: 'Provenance', polity: 'States',
  depiction: 'Depicted', glossary: 'Terms', architecture: 'Architecture', publication: 'Publication', event: 'Events',
  literature: 'Literature', family: 'Family', heritage: 'Protection',
};
const MAX_WORKS = 300;

const ref = (type: EntityType, slug: string) => `${type}/${slug}`;
const url = (type: EntityType, slug: string) => `/${PLURAL[type]}/${encodeURIComponent(slug)}`;
const picture = (u: string | null | undefined) => (u ? thumb(u, 500) : null);

const fromHit = (h: TextHit): BoardEntry => ({
  ref: ref(h.type, h.slug), type: h.type, title: h.name, subtitle: h.subtitle ?? h.kind ?? null, image: picture(h.image_url), url: h.path,
});
const fromHint = (h: EntryHint): BoardEntry => ({
  ref: ref(h.type, h.slug), type: h.type, title: h.name, subtitle: h.subtitle, image: picture(h.image_url), url: url(h.type, h.slug),
});

/** Names and pictures of many entries, 100 at a time (the previews' limit). */
async function hints(refs: string[]): Promise<Map<string, EntryHint>> {
  const out = new Map<string, EntryHint>();
  const uniq = [...new Set(refs)];
  for (let i = 0; i < uniq.length; i += 100) {
    const got = await getPreviews(uniq.slice(i, i + 100)).catch(() => ({} as Record<string, EntryHint>));
    for (const [k, v] of Object.entries(got)) out.set(k, v);
  }
  return out;
}

type Work = { slug: string; title: string; created?: DateRange | null; image_url?: string | null; creator?: Ref | null };
type Detail = {
  relationships?: Relationship[]; creators?: CreatorRef[]; creator?: Ref | null; institution?: Ref | null;
  provenance?: (ProvenanceStep & { in_chain?: boolean; method?: string | null; acquired?: DateRange | null })[];
  artworks?: Work[];
  birth?: DateRange | null; death?: DateRange | null; active?: DateRange | null; created?: DateRange | null; period?: DateRange | null;
  founded?: DateRange | null; dissolved?: DateRange | null; existed?: DateRange | null; written?: DateRange | null;
};
const split = (r: string) => { const [type, ...rest] = r.split('/'); return { type: type as EntityType, slug: rest.join('/') }; };
const detail = (r: string) => { const { type, slug } = split(r); return getEntity(PLURAL[type], slug) as unknown as Promise<Detail>; };

/** a date as a year with its part of the year: "1889-06-01" → 1889.41 (the API's years: −6 = 6 BCE) */
function yearOf(year: number | null, iso: string | null, endOfDay = false): number | null {
  if (year === null) return null;
  const m = iso ? /^-?\d+-(\d\d)-(\d\d)/.exec(iso) : null;
  if (!m) return endOfDay ? year + 1 : year;
  const day = (Number(m[1]) - 1) * 30.44 + Number(m[2]) - (endOfDay ? 0 : 1);
  return year + Math.min(day / 365.25, 1);
}
const startOf = (d: DateRange | null | undefined) => (d ? yearOf(d.from_year, d.from) : null);
const endOf = (d: DateRange | null | undefined) => (d ? yearOf(d.to_year, d.to, true) : null);
/** when an entry was: a life (else its active years), a work's making, a period, an institution from its founding */
function datesOf(type: EntityType, d: Detail): { start: number | null; end: number | null } {
  const now = new Date().getFullYear() + 1;
  switch (type) {
    case 'artist': case 'person': {
      const start = startOf(d.birth) ?? startOf(d.active);
      return { start, end: endOf(d.death) ?? (d.birth ? null : endOf(d.active)) };
    }
    case 'artwork': return { start: startOf(d.created), end: endOf(d.created) };
    case 'institution': return { start: startOf(d.founded), end: d.founded ? endOf(d.dissolved) ?? now : null };
    case 'place': return { start: startOf(d.existed), end: endOf(d.existed) };
    case 'literature': return { start: startOf(d.written), end: endOf(d.written) };
    case 'movement': case 'event': case 'polity': return { start: startOf(d.period), end: endOf(d.period) };
    default: return { start: null, end: null };
  }
}

/** many details, six at a time (each is cached by api.ts) */
async function details(refs: string[]): Promise<Map<string, Detail>> {
  const out = new Map<string, Detail>();
  const queue = [...new Set(refs)];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let r = queue.shift(); r !== undefined; r = queue.shift()) out.set(r, await detail(r).catch(() => ({})));
  }));
  return out;
}

const FAMILY_LABEL: Record<FamilyLink['type'], string> = { child_of: '', married_to: 'married', sibling_of: 'siblings', relative_of: 'related' };

/** an artwork's owners in order: the chain's steps (custodians, loans and other readings left out), one card per owner,
 *  a line from each owner to the next with when and how it passed */
function provenanceGroup(work: string, d: Detail): RelatedGroup | null {
  const chain = (d.provenance ?? []).filter((p) => (p.kind === 'step' || p.kind === 'creation') && p.in_chain !== false && p.owner?.slug)
    .sort((a, b) => a.position - b.position);
  if (chain.length < 1) return null;
  const items: RelatedEntry[] = [];
  const links: RelatedLink[] = [];
  const seen = new Set<string>();
  let prev: string | null = null;
  chain.forEach((p, i) => {
    const o = p.owner!;
    const r = ref(o.type as EntityType, o.slug);
    const how = [p.acquired?.label, p.method && !['unknown', 'creation'].includes(p.method) ? p.method.replace(/_/g, ' ') : null].filter(Boolean).join(' · ');
    if (!seen.has(r)) {
      seen.add(r);
      items.push({ label: `${i + 1}. ${how || (p.kind === 'creation' ? 'made' : '')}`.trim(), direction: 'out', row: 1, order: i, link: false,
        entry: { ref: r, type: o.type, title: o.name, url: url(o.type as EntityType, o.slug) } });
    }
    if (prev === null) links.push({ from: work, to: r, label: 'provenance', dash: 'dashed' });
    else if (prev !== r) links.push({ from: prev, to: r, label: how });
    prev = r;
  });
  return { label: 'Provenance, in order', items, layout: 'chain', links, note: 'Added in order below the work, each owner joined to the next.' };
}

async function familyGroup(type: EntityType, slug: string): Promise<RelatedGroup | null> {
  if (type !== 'artist' && type !== 'person') return null;
  const t = await getFamily(type === 'artist' ? 'artists' : 'people', slug, 2, 2).catch(() => null);
  const root = ref(type, slug);
  const people = (t?.people ?? []).filter((p) => p.id !== root);
  if (!people.length) return null;
  const items: RelatedEntry[] = people.map((p, i) => ({
    label: p.generation < 0 ? (p.generation === -1 ? 'parent' : 'grandparent') : p.generation > 0 ? (p.generation === 1 ? 'child' : 'grandchild') : 'same generation',
    direction: 'both', row: p.generation, order: i, link: false,
    entry: { ref: p.id, type: p.type, title: p.name, subtitle: [p.born, p.died].some(Boolean) ? `${p.born ?? '?'} – ${p.died ?? ''}` : p.active, url: url(p.type, p.slug) },
  }));
  // child_of goes from the child to the parent: drawn parent → child, as a family tree reads; a child with two parents
  // from the middle of their line (`via`), tagged when both ties are of one kind (born outside marriage, adopted)
  const all = t?.links ?? [];
  const ups = new Map<string, typeof all>();
  for (const l of all) if (l.type === 'child_of') { if (!ups.has(l.from)) ups.set(l.from, []); ups.get(l.from)!.push(l); }
  const links: RelatedLink[] = [];
  for (const [child, ps] of ups) {
    if (ps.length >= 2) {
      const kinds = new Set(ps.slice(0, 2).map((l) => l.kinship?.code ?? 'biological'));
      const k = ps[0].kinship;
      links.push({ from: child, to: ps[0].to, via: ps[1].to, label: kinds.size === 1 && k && k.code !== 'biological' ? k.tag : '', arrow: false });
      for (const l of ps.slice(2)) links.push({ from: l.to, to: child, label: l.kinship && l.kinship.code !== 'biological' ? l.kinship.tag : '', arrow: false });
    } else links.push({ from: ps[0].to, to: child, label: '', arrow: false });
  }
  for (const l of all) {
    if (l.type === 'child_of') continue;
    // a marriage reads "married"; partners, a morganatic marriage … by their kind, drawn as the family tree draws them
    const kind = l.type === 'married_to' && l.kinship && l.kinship.code !== 'marriage' ? l.kinship.tag : FAMILY_LABEL[l.type];
    links.push({ from: l.from, to: l.to, label: kind, arrow: false, dash: l.type === 'married_to' ? (l.kinship?.line ?? 'solid') as RelatedLink['dash'] : 'dotted' });
  }
  return { label: 'Family tree', items, layout: 'rows', links, note: 'Parents above, children below, the same generation beside.' };
}

function worksGroup(type: EntityType, d: Detail): RelatedGroup | null {
  if ((type !== 'artist' && type !== 'institution') || !d.artworks?.length) return null;
  const all = d.artworks;
  const items: RelatedEntry[] = all.slice(0, MAX_WORKS).map((w) => ({
    label: type === 'artist' ? 'made' : 'holds', direction: 'out',
    entry: { ref: ref('artwork', w.slug), type: 'artwork', title: w.title, subtitle: [w.created?.label, type === 'institution' ? w.creator?.name : null].filter(Boolean).join(' · ') || null,
      image: picture(w.image_url), url: url('artwork', w.slug), start: startOf(w.created), end: endOf(w.created) },
  }));
  return { label: all.length > MAX_WORKS ? `Works (the first ${MAX_WORKS} of ${all.length})` : 'Works', items, layout: 'grid', note: 'Added in a grid below.' };
}

export const artHistoryAdapter: BoardAdapter = {
  // the viewer's own reference image of a work without a public picture (owner 2026-12-13): shown on their screen only —
  // the package never saves it into the board and leaves it out of the PNG export; others see the card without it
  ownImage: (e) => { const { type, slug } = split(e.ref); if (type !== 'artwork') return null; const u = ownImageUrl(slug); return u ? `${u}?w=500` : null; },
  searchPlaceholder: 'Search artists, works, places, events…',
  addLabel: 'Add artworks, artists, places…',
  async search(q) {
    const r = await searchText(q, null, 15, 0);
    return r.data.map(fromHit);
  },
  async related(entry) {
    const { type, slug } = split(entry.ref);
    const d = await detail(entry.ref);
    const items: { group: string; label: string; direction: RelatedEntry['direction']; type: EntityType; slug: string; name: string; made?: boolean }[] = [];
    // an artwork's makers and where it is now: on its page, not among the relationships
    const makers = d.creators?.length ? d.creators : d.creator ? [{ ...d.creator, main: true, role: null, certainty: null }] : [];
    for (const c of makers) items.push({ group: 'Made by', label: c.role ?? 'made by', direction: 'out', type: 'artist', slug: c.slug, name: c.name, made: true });
    if (d.institution) items.push({ group: 'Made by', label: 'held by', direction: 'out', type: 'institution', slug: d.institution.slug, name: d.institution.name });
    const family = await familyGroup(type, slug);
    for (const r of d.relationships ?? []) {
      if (family && r.category === 'family') continue;   // the tree has them, with more generations
      items.push({
        group: r.category === 'provenance' ? 'Owners and holders' : GROUP[r.category] ?? 'Other', label: r.label,
        direction: r.direction === 'incoming' ? 'in' : r.direction === 'mutual' ? 'both' : 'out',
        type: r.entity.type, slug: r.entity.slug, name: r.entity.name, made: r.type === 'creator' || r.type === 'co_creator',
      });
    }
    // an entry made by this artist (or the artist of this work) isn't offered again as owned: a provenance beginning with
    // the artist goes unsaid
    const works = worksGroup(type, d);
    const madeRefs = new Set([...items.filter((i) => i.made).map((i) => ref(i.type, i.slug)), ...(type === 'artist' ? works?.items ?? [] : []).map((i) => i.entry.ref)]);
    const seen = new Set<string>();
    const unique = items.filter((i) => !(i.group === 'Owners and holders' && madeRefs.has(ref(i.type, i.slug))))
      .filter((i) => { const k = `${i.label}|${i.type}/${i.slug}`; return !seen.has(k) && (seen.add(k), true); });
    const chain = type === 'artwork' ? provenanceGroup(entry.ref, d) : null;
    // pictures and short descriptions for every card offered (the works of an artist bring their own)
    const pics = await hints([...unique.map((i) => ref(i.type, i.slug)), ...(chain?.items ?? []).map((i) => i.entry.ref),
      ...(family?.items ?? []).map((i) => i.entry.ref), ...(works?.items ?? []).filter((i) => !i.entry.image).map((i) => i.entry.ref)]);
    const withHint = (e: BoardEntry): BoardEntry => { const h = pics.get(e.ref); return h ? { ...e, ...fromHint(h), start: e.start, end: e.end, subtitle: e.subtitle ?? h.subtitle } : e; };
    const groups = new Map<string, RelatedEntry[]>();
    for (const i of unique) {
      const h = pics.get(ref(i.type, i.slug));
      const e: BoardEntry = h ? fromHint(h) : { ref: ref(i.type, i.slug), type: i.type, title: i.name, url: url(i.type, i.slug) };
      if (!groups.has(i.group)) groups.set(i.group, []);
      groups.get(i.group)!.push({ label: i.label, direction: i.direction, entry: e });
    }
    const out = [...groups].map(([label, list]): RelatedGroup => ({ label, items: list }));
    for (const g of [chain, family, works]) if (g) out.push({ ...g, items: g.items.map((i) => ({ ...i, entry: withHint(i.entry) })) });
    return out;
  },
  async links(entries) {
    const refs = entries.map((e) => e.ref).filter((r) => /^[a-z]+\/[^/]+$/.test(r));
    const on = new Set(refs);
    const got = await details(refs);
    // one line per relationship: keyed by its type and its ends in their own direction, worded from the outgoing side
    type Line = RelatedLink & { out: boolean; kind: 'made' | 'own' | 'other'; tag?: string };
    const lines = new Map<string, Line>();
    const put = (key: string, l: RelatedLink, out: boolean, kind: Line['kind'] = 'other') => { const had = lines.get(key); if (!had || (out && !had.out)) lines.set(key, { ...l, out, kind }); };
    for (const [r, d] of got) {
      const makers = d.creators?.length ? d.creators : d.creator ? [d.creator as CreatorRef] : [];
      for (const c of makers) { const o = ref('artist', c.slug); if (on.has(o)) put(`made|${r}|${o}`, { from: r, to: o, label: c.role ?? 'made by' }, true, 'made'); }
      if (d.institution) { const o = ref('institution', d.institution.slug); if (on.has(o)) put(`held|${r}|${o}`, { from: r, to: o, label: 'held by' }, true, 'own'); }
      for (const rel of d.relationships ?? []) {
        const o = ref(rel.entity.type, rel.entity.slug);
        if (!on.has(o) || o === r) continue;
        const kind: Line['kind'] = rel.type === 'creator' || rel.type === 'co_creator' ? 'made' : rel.category === 'provenance' ? 'own' : 'other';
        if (rel.direction === 'mutual') { const [a, b] = r < o ? [r, o] : [o, r]; put(`${rel.type}|${a}|${b}`, { from: r, to: o, label: rel.label, arrow: false }, true, kind); continue; }
        const [from, to] = rel.direction === 'incoming' ? [o, r] : [r, o];
        const tag = rel.type === 'child_of' && rel.kinship && rel.kinship.code !== 'biological' ? rel.kinship.tag : rel.type === 'child_of' ? '' : undefined;
        put(`${rel.type}|${from}|${to}`, { from, to, label: rel.label, ...(tag !== undefined ? { tag } : {}) } as RelatedLink, rel.direction !== 'incoming', kind);
      }
    }
    // a child with both parents here: one line from the middle of their line (`via`) instead of one to each
    const parentLines = new Map<string, Line[]>();
    for (const [k, l] of lines) if (k.startsWith('child_of|')) { if (!parentLines.has(l.from)) parentLines.set(l.from, []); parentLines.get(l.from)!.push(l); }
    for (const [child, ps] of parentLines) {
      if (ps.length < 2) continue;
      const [p1, p2] = ps;
      for (const [k, l] of lines) if (l === p1 || l === p2) lines.delete(k);
      const same = p1.tag !== undefined && p1.tag === p2.tag;
      lines.set(`child_of|${child}|${p1.to}+${p2.to}`, { from: child, to: p1.to, via: p2.to, label: same ? p1.tag! : '', arrow: false, out: true, kind: 'other' });
    }
    // one line between two cards (lines on top of each other show one label only): its makers' line first, the rest
    // of its words after it; an artist owning their own work (a provenance beginning with them) goes unsaid
    const pairs = new Map<string, Line[]>();
    for (const l of lines.values()) { const k = [l.from, l.to].sort().join('|'); if (!pairs.has(k)) pairs.set(k, []); pairs.get(k)!.push(l); }
    return [...pairs.values()].map((list) => {
      const made = list.filter((l) => l.kind === 'made');
      const keep = made.length ? [made.find((l) => l.out) ?? made[0], ...list.filter((l) => l.kind === 'other')] : list;
      const first = keep[0];
      const words = [...new Set(keep.map((l) => l.label).filter(Boolean))];
      const { out: _o, kind: _k, tag: _t, ...line } = first;
      return { ...line, label: words.join(' · ') };
    });
  },
  // a life on a timeline: the card in the middle between birth and death (owner 2026-12-15) — only with both ends
  timeAnchor: (e) => ((e.type === 'artist' || e.type === 'person') && typeof e.start === 'number' && typeof e.end === 'number' ? 'middle' : 'start'),
  async dates(entries) {
    const refs = entries.map((e) => e.ref).filter((r) => /^[a-z]+\/[^/]+$/.test(r));
    const got = await details(refs);
    return Object.fromEntries([...got].map(([r, d]) => [r, datesOf(split(r).type, d)]));
  },
  async refresh(entries) {
    const got = await hints(entries.map((e) => e.ref).filter((r) => /^[a-z]+\/[^/]+$/.test(r)));
    // names and pictures as they are now; the card's address stays (search hits carry the numbered one)
    return [...got.values()].map((h) => { const { url: _u, ...e } = fromHint(h); return e; });
  },
  typeLabel: (t) => TYPE_LABEL[t as EntityType] ?? t,
  typeColor: (t) => TYPE_COLOR[t as EntityType] ?? '#888',
};
