// The art history database as a board's content (piogino-board's adapter, backend 268): the full-text search finds
// entries, a card's "Add related…" lists its relationships (and an artwork's makers and holder), grouped by kind.
// Lines a board draws never change the database (owner 2026-12-11): this only reads.
import type { BoardAdapter, BoardEntry, RelatedEntry, RelatedGroup } from './vendor/piogino-board/piogino-board';
import { getEntity, getPreviews, PLURAL, searchText } from './api';
import { TYPE_LABEL, thumb } from './html';
import type { Category, CreatorRef, EntityType, EntryHint, Ref, Relationship, TextHit } from './types';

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

const ref = (type: EntityType, slug: string) => `${type}/${slug}`;
const url = (type: EntityType, slug: string) => `/${PLURAL[type]}/${encodeURIComponent(slug)}`;
const picture = (u: string | null | undefined) => (u ? thumb(u, 400) : null);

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

type Detail = { relationships?: Relationship[]; creators?: CreatorRef[]; creator?: Ref | null; institution?: Ref | null };

export const artHistoryAdapter: BoardAdapter = {
  searchPlaceholder: 'Search artists, works, places, events…',
  async search(q) {
    const r = await searchText(q, null, 15, 0);
    return r.data.map(fromHit);
  },
  async related(entry) {
    const [type, ...rest] = entry.ref.split('/');
    const slug = rest.join('/');
    const d = await getEntity(PLURAL[type as EntityType], slug) as unknown as Detail;
    const items: { group: string; label: string; direction: RelatedEntry['direction']; type: EntityType; slug: string; name: string }[] = [];
    // an artwork's makers and where it is now: on its page, not among the relationships
    const makers = d.creators?.length ? d.creators : d.creator ? [{ ...d.creator, main: true, role: null, certainty: null }] : [];
    for (const c of makers) items.push({ group: 'Made by', label: c.role ?? 'made by', direction: 'out', type: 'artist', slug: c.slug, name: c.name });
    if (d.institution) items.push({ group: 'Made by', label: 'held by', direction: 'out', type: 'institution', slug: d.institution.slug, name: d.institution.name });
    for (const r of d.relationships ?? []) {
      items.push({
        group: GROUP[r.category] ?? 'Other', label: r.label,
        direction: r.direction === 'incoming' ? 'in' : r.direction === 'mutual' ? 'both' : 'out',
        type: r.entity.type, slug: r.entity.slug, name: r.entity.name,
      });
    }
    const seen = new Set<string>();
    const unique = items.filter((i) => { const k = `${i.label}|${i.type}/${i.slug}`; return !seen.has(k) && (seen.add(k), true); });
    const pics = await hints(unique.map((i) => ref(i.type, i.slug)));
    const groups = new Map<string, RelatedEntry[]>();
    for (const i of unique) {
      const h = pics.get(ref(i.type, i.slug));
      const e: BoardEntry = h ? fromHint(h) : { ref: ref(i.type, i.slug), type: i.type, title: i.name, url: url(i.type, i.slug) };
      if (!groups.has(i.group)) groups.set(i.group, []);
      groups.get(i.group)!.push({ label: i.label, direction: i.direction, entry: e });
    }
    return [...groups].map(([label, list]): RelatedGroup => ({ label, items: list }));
  },
  async refresh(entries) {
    const got = await hints(entries.map((e) => e.ref).filter((r) => /^[a-z]+\/[^/]+$/.test(r)));
    // names and pictures as they are now; the card's address stays (search hits carry the numbered one)
    return [...got.values()].map((h) => { const { url: _u, ...e } = fromHint(h); return e; });
  },
  typeLabel: (t) => TYPE_LABEL[t as EntityType] ?? t,
  typeColor: (t) => TYPE_COLOR[t as EntityType] ?? '#888',
};
