// Boards, study sets and exhibitions lead into each other (owner 2026-12-12): what one holds becomes the start of
// another — a board's cards a set or an exhibition's works, a set's entries a board, an exhibition's works (room by
// room) a board or a set. Only copies: the new one doesn't follow later changes of the one it came from.
import { createBoard, createExhibition, createSetWith, PLURAL, saveBoard } from './api';
import { thumb } from './html';
import type { EntityType } from './types';
import type { BoardDoc } from './vendor/piogino-board/piogino-board';

/** An entry as the three know it */
export interface Held { type: EntityType; slug: string; name: string; subtitle?: string | null; image?: string | null }

interface Node { id: string; type: string; position: { x: number; y: number }; width?: number; height?: number; zIndex?: number; data: Record<string, unknown> }
const TYPES = new Set(Object.keys(PLURAL));
const CARD_W = 240;
const CARD_H = 340;     // room for a portrait picture; cards without one are shorter
const GAP = 40;
const COLS = 6;

/** The entry cards of a board, left to right and top to bottom, each once */
export function boardEntries(doc: unknown): Held[] {
  const nodes = ((doc as Partial<BoardDoc> | null)?.nodes ?? []) as Node[];
  const seen = new Set<string>();
  return nodes
    .filter((n) => n.type === 'entry')
    .sort((a, b) => (Math.abs(a.position.y - b.position.y) > 60 ? a.position.y - b.position.y : a.position.x - b.position.x))
    .flatMap((n) => {
      const e = (n.data as { entry?: { ref?: string; title?: string; subtitle?: string | null; image?: string | null } }).entry;
      const [type, ...rest] = (e?.ref ?? '').split('/');
      const slug = rest.join('/');
      if (!TYPES.has(type) || !slug || seen.has(e!.ref!)) return [];
      seen.add(e!.ref!);
      return [{ type: type as EntityType, slug, name: e!.title ?? slug, subtitle: e!.subtitle ?? null, image: e!.image ?? null }];
    });
}

/** A board of cards in a grid — one frame per group when there are several (an exhibition's rooms) */
export function boardDoc(groups: { title?: string; entries: Held[] }[]): BoardDoc {
  const nodes: Node[] = [];
  const framed = groups.length > 1 || !!groups[0]?.title;
  let y = 0; let n = 0;
  for (const g of groups) {
    if (!g.entries.length) continue;
    const cols = Math.min(COLS, g.entries.length);
    const rows = Math.ceil(g.entries.length / cols);
    const pad = framed ? 40 : 0;
    const top = framed ? 60 : 0;
    if (framed) {
      nodes.push({ id: `f${String(++n)}`, type: 'frame', position: { x: -pad, y: y - top }, zIndex: -1,
        width: cols * (CARD_W + GAP) - GAP + 2 * pad, height: rows * (CARD_H + GAP) - GAP + top + pad,
        data: { title: g.title ?? '', color: 'gray' } });
    }
    g.entries.forEach((e, i) => {
      nodes.push({ id: `e${String(++n)}`, type: 'entry', width: CARD_W,
        position: { x: (i % cols) * (CARD_W + GAP), y: y + Math.floor(i / cols) * (CARD_H + GAP) },
        data: { entry: { ref: `${e.type}/${e.slug}`, type: e.type, title: e.name, subtitle: e.subtitle ?? null,
          image: e.image ? (/\/v1\/thumb/.test(e.image) ? e.image : thumb(e.image, 500)) : null, url: `/${PLURAL[e.type]}/${encodeURIComponent(e.slug)}` } } });
    });
    y += rows * (CARD_H + GAP) + (framed ? top + pad + GAP * 2 : GAP);
  }
  return { v: 1, nodes, edges: [] };
}

/** A new board with these cards → its id */
export async function toBoard(title: string, groups: { title?: string; entries: Held[] }[]): Promise<string | null> {
  const b = await createBoard(title);
  if (!b) return null;
  await saveBoard(b.id, { doc: JSON.stringify(boardDoc(groups)), version: b.version });
  return b.id;
}

/** A new study set of these entries → its id */
export async function toSet(name: string, entries: Held[]): Promise<string | null> {
  const r = await createSetWith(name, entries.map((e) => `${e.type}:${e.slug}`).join(','));
  return r?.set.id ?? null;
}

/** A new exhibition whose planner offers these works (`?board=` / `?set=`) → its address */
export async function toExhibition(title: string, from: { board: string } | { set: string }): Promise<string | null> {
  const x = await createExhibition(title);
  if (!x) return null;
  return 'board' in from ? `/exhibitions/${x.id}?board=${encodeURIComponent(from.board)}` : `/exhibitions/${x.id}?set=${encodeURIComponent(from.set)}`;
}
