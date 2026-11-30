// The family tree's layout (API /v1/family, migration 261): one row per generation, couples side by side, children
// under their parents, parents above their children. Pure — no DOM — so it can be tested and reused.
import type { FamilyLink, FamilyPerson, FamilyTree } from './types';

export const BOX_W = 160;
export const BOX_H = 70;
export const GAP_X = 22;          // between two boxes in a row
export const COUPLE_GAP = 30;     // between partners (the marriage line sits in it)
export const ROW_H = 132;         // from one generation's top to the next's
export const STUB_H = 26;         // "parents not recorded" above someone

export interface Placed { person: FamilyPerson; x: number; y: number }
export interface Layout {
  placed: Map<string, Placed>;
  rows: number[];                 // generations top to bottom
  width: number;
  height: number;
  top: number;                    // the first row's y (room for gap stubs above it)
  parentsOf: Map<string, FamilyLink[]>;   // child id → its child_of links to people in the tree
  spouses: FamilyLink[];
  siblings: FamilyLink[];
}

const byGen = (people: FamilyPerson[]) => {
  const rows = new Map<number, FamilyPerson[]>();
  for (const p of people) rows.set(p.generation, [...(rows.get(p.generation) ?? []), p]);
  return rows;
};

/** The order of each generation's row: the centre's row first (siblings, the centre, partners), then down and up. */
function order(tree: FamilyTree, parentsOf: Map<string, FamilyLink[]>, partners: Map<string, string[]>) {
  const rows = byGen(tree.people);
  const out = new Map<number, string[]>();
  const placed = new Set<string>();
  const gen = new Map(tree.people.map((p) => [p.id, p.generation]));
  const childrenOf = new Map<string, string[]>();
  for (const [child, links] of parentsOf) for (const l of links) childrenOf.set(l.to, [...(childrenOf.get(l.to) ?? []), child]);
  const born = (id: string) => tree.people.find((p) => p.id === id)?.born ?? '';
  const put = (g: number, id: string) => {
    if (placed.has(id) || gen.get(id) !== g) return;
    placed.add(id);
    out.set(g, [...(out.get(g) ?? []), id]);
    for (const s of partners.get(id) ?? []) if (!placed.has(s) && gen.get(s) === g) { placed.add(s); out.set(g, [...out.get(g)!, s]); }
  };
  // the centre's row: its partners on the left, the centre, then its siblings by birth — so the bar down from the
  // parents to their children never runs over a spouse
  const root = tree.root;
  const mine = (partners.get(root) ?? []).filter((s) => gen.get(s) === 0);
  for (const s of mine) { placed.add(s); out.set(0, [...(out.get(0) ?? []), s]); }
  placed.add(root);
  out.set(0, [...(out.get(0) ?? []), root]);
  const sibs = (rows.get(0) ?? []).map((p) => p.id).filter((id) => id !== root && !mine.includes(id))
    .sort((a, b) => born(a).localeCompare(born(b)));
  for (const s of sibs) put(0, s);
  // down: each row's children in the order of their parents above
  const gens = [...rows.keys()].sort((a, b) => a - b);
  for (const g of gens.filter((x) => x > 0)) {
    for (const parent of out.get(g - 1) ?? []) {
      const kids = (childrenOf.get(parent) ?? []).filter((k) => gen.get(k) === g).sort((a, b) => born(a).localeCompare(born(b)));
      for (const k of kids) put(g, k);
    }
    for (const p of rows.get(g) ?? []) put(g, p.id);
  }
  // up: each row's parents in the order of their children below
  for (const g of gens.filter((x) => x < 0).sort((a, b) => b - a)) {
    for (const child of out.get(g + 1) ?? []) for (const l of parentsOf.get(child) ?? []) put(g, l.to);
    for (const p of rows.get(g) ?? []) put(g, p.id);
  }
  return out;
}

export function layoutFamily(tree: FamilyTree): Layout {
  const ids = new Set(tree.people.map((p) => p.id));
  const parentsOf = new Map<string, FamilyLink[]>();
  const spouses: FamilyLink[] = [];
  const siblings: FamilyLink[] = [];
  const partners = new Map<string, string[]>();
  for (const l of tree.links) {
    if (!ids.has(l.from) || !ids.has(l.to)) continue;
    if (l.type === 'child_of') parentsOf.set(l.from, [...(parentsOf.get(l.from) ?? []), l]);
    else if (l.type === 'married_to') {
      spouses.push(l);
      partners.set(l.from, [...(partners.get(l.from) ?? []), l.to]);
      partners.set(l.to, [...(partners.get(l.to) ?? []), l.from]);
    } else if (l.type === 'sibling_of') siblings.push(l);
  }
  const rowsOrder = order(tree, parentsOf, partners);
  const person = new Map(tree.people.map((p) => [p.id, p]));
  const gens = [...rowsOrder.keys()].sort((a, b) => a - b);
  const isPartner = (a: string, b: string) => (partners.get(a) ?? []).includes(b);
  // the gap between two neighbours in a row: narrower for a couple
  const gapAfter = (row: string[], i: number) => (i + 1 < row.length && isPartner(row[i], row[i + 1]) ? COUPLE_GAP : GAP_X);

  // x: start packed, then pull each box towards the middle of its relatives in the row above/below, keeping the order
  const x = new Map<string, number>();
  for (const g of gens) {
    let at = 0;
    rowsOrder.get(g)!.forEach((id, i, row) => { x.set(id, at); at += BOX_W + gapAfter(row, i); });
  }
  const childrenOf = new Map<string, string[]>();
  for (const [child, links] of parentsOf) for (const l of links) childrenOf.set(l.to, [...(childrenOf.get(l.to) ?? []), child]);
  const centre = (list: string[]) => list.reduce((s, id) => s + x.get(id)!, 0) / list.length;
  const pack = (row: string[], want: Map<string, number>) => {
    // keep the order, no overlaps: left to right, then right to left, each box as near its wish as the gaps allow
    const pos = row.map((id) => want.get(id) ?? x.get(id)!);
    for (let i = 1; i < row.length; i++) pos[i] = Math.max(pos[i], pos[i - 1] + BOX_W + gapAfter(row, i - 1));
    for (let i = row.length - 2; i >= 0; i--) pos[i] = Math.min(pos[i], pos[i + 1] - BOX_W - gapAfter(row, i));
    for (let i = 1; i < row.length; i++) pos[i] = Math.max(pos[i], pos[i - 1] + BOX_W + gapAfter(row, i - 1));
    row.forEach((id, i) => x.set(id, pos[i]));
  };
  for (let pass = 0; pass < 6; pass++) {
    // parents over their children (upwards), then children under their parents (downwards)
    for (const g of [...gens].reverse()) {
      const row = rowsOrder.get(g)!;
      const want = new Map<string, number>();
      for (const id of row) {
        const kids = (childrenOf.get(id) ?? []).filter((k) => x.has(k) && person.get(k)!.generation === g + 1);
        if (!kids.length) continue;
        const partner = row.find((o) => isPartner(id, o) && (childrenOf.get(o) ?? []).some((k) => kids.includes(k)));
        // x is a box's left edge: the children's middle is centre(kids) + BOX_W / 2; a couple's middle is in their gap
        const mid = centre(kids);
        const left = mid - BOX_W / 2 - COUPLE_GAP / 2;
        want.set(id, partner ? (row.indexOf(id) < row.indexOf(partner) ? left : left + BOX_W + COUPLE_GAP) : mid);
      }
      pack(row, want);
    }
    for (const g of gens) {
      const row = rowsOrder.get(g)!;
      const want = new Map<string, number>();
      // a family's children as one block centred under their parents
      const groups = new Map<string, string[]>();
      for (const id of row) {
        const ps = (parentsOf.get(id) ?? []).map((l) => l.to).filter((p) => x.has(p)).sort();
        if (ps.length) groups.set(ps.join('+'), [...(groups.get(ps.join('+')) ?? []), id]);
      }
      for (const [key, kids] of groups) {
        const ps = key.split('+');
        const mid = centre(ps) + BOX_W / 2;   // the parents' middle (one parent: its own)
        const width = kids.length * BOX_W + (kids.length - 1) * GAP_X;
        kids.forEach((k, i) => want.set(k, mid - width / 2 + i * (BOX_W + GAP_X)));
      }
      pack(row, want);
    }
  }
  // shift everything right of 0
  const min = Math.min(...[...x.values()]);
  const top = STUB_H + 8;
  const placed = new Map<string, Placed>();
  gens.forEach((g, i) => {
    for (const id of rowsOrder.get(g)!) placed.set(id, { person: person.get(id)!, x: x.get(id)! - min, y: top + i * ROW_H });
  });
  const width = Math.max(...[...placed.values()].map((p) => p.x + BOX_W), BOX_W);
  return { placed, rows: gens, width, height: top + (gens.length - 1) * ROW_H + BOX_H + 4, top, parentsOf, spouses, siblings };
}
