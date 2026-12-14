// Editing a plan together (backend 271, src/admin/exhibitions-live.js): the WebSocket to the admin host, and the plan's
// changes as small steps — one wall, opening, room name or object put or removed, or one setting — so that two people
// moving different things never overwrite each other (the last change of the same thing wins, in the server's order).
// While the link is down the changes wait; when it is back the server's plan comes first and the waiting changes go on top.
import type { Plan } from './plan';

export type LiveList = 'walls' | 'openings' | 'rooms' | 'items';
export interface LiveOp { c: LiveList | 'set'; id: string; v: unknown }
export interface Peer { id: string; name: string; color: string }
export interface LiveHandlers {
  /** the server's plan: at the start and after every reconnect */
  init(plan: Plan, canEdit: boolean, you: Peer, peers: Peer[]): void;
  /** someone else's changes (or own refused ones, as the server has them) */
  ops(ops: LiveOp[]): void;
  peers(peers: Peer[], you: Peer | null): void;
  status(s: 'connecting' | 'live' | 'offline'): void;
}
export interface LiveLink { send(ops: LiveOp[]): void; close(): void; live(): boolean }

const LISTS: LiveList[] = ['walls', 'openings', 'rooms', 'items'];
/** the plan's settings that travel one by one (as the server's SETTINGS) */
export const SETTINGS = ['wallHeight', 'light', 'floorColor', 'ceilingColor', 'wallColor', 'gap', 'passage', 'narrow', 'route', 'showRoute', 'outside', 'underlay', 'open', 'days', 'roof', 'floors'] as const;

/** what the server has, as last known: `c:id` → JSON */
export type Snap = Map<string, string>;
export function snapOf(p: Plan): Snap {
  const s: Snap = new Map();
  for (const c of LISTS) for (const e of p[c] as { id: string }[]) s.set(`${c}:${e.id}`, JSON.stringify(e));
  for (const k of SETTINGS) if (p[k] !== undefined) s.set(`set:${k}`, JSON.stringify(p[k]));
  return s;
}
/** the changes from a snapshot to the plan as it is now */
export function diff(prev: Snap, p: Plan): LiveOp[] {
  const now = snapOf(p); const ops: LiveOp[] = [];
  for (const [k, v] of now) if (prev.get(k) !== v) { const [c, id] = split(k); ops.push({ c, id, v: JSON.parse(v) }); }
  for (const k of prev.keys()) if (!now.has(k)) { const [c, id] = split(k); ops.push({ c, id, v: null }); }
  return ops;
}
const split = (k: string): [LiveOp['c'], string] => { const i = k.indexOf(':'); return [k.slice(0, i) as LiveOp['c'], k.slice(i + 1)]; };
/** a snapshot moved on by changes */
export function advance(s: Snap, ops: LiveOp[]): void {
  for (const op of ops) { const k = `${op.c}:${op.id}`; if (op.v === null || op.v === undefined) s.delete(k); else s.set(k, JSON.stringify(op.v)); }
}
/** changes applied to a plan in place (a changed element keeps its place in the list, a new one goes last) */
export function applyOps(p: Plan, ops: LiveOp[]): void {
  const rec = p as unknown as Record<string, unknown>;
  for (const op of ops) {
    if (op.c === 'set') { if (op.v === null || op.v === undefined) delete rec[op.id]; else rec[op.id] = structuredClone(op.v); continue; }
    const list = p[op.c] as { id: string }[];
    const i = list.findIndex((e) => e.id === op.id);
    if (op.v === null || op.v === undefined) { if (i >= 0) list.splice(i, 1); continue; }
    const v = structuredClone(op.v) as { id: string };
    if (i >= 0) list[i] = v; else list.push(v);
  }
}

export function openLive(url: string, h: LiveHandlers): LiveLink {
  let ws: WebSocket | null = null; let closed = false; let isLive = false; let wait = 1000; let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let you: Peer | null = null;
  const connect = () => {
    if (closed) return;
    h.status('connecting');
    // a browser may refuse the socket outright (Firefox throws here, e.g. under privacy settings or an add-on):
    // the plan then keeps saving over HTTP and the link tries again later — the editor must never stop on it
    let s: WebSocket;
    try { s = new WebSocket(url); } catch (err) {
      console.warn('Live editing unavailable:', err);
      h.status('offline');
      timer = setTimeout(connect, wait); wait = Math.min(30000, wait * 2);
      return;
    }
    ws = s;
    s.addEventListener('message', (e) => {
      let m: { t: string; plan?: Plan; canEdit?: boolean; you?: Peer; peers?: Peer[]; ops?: LiveOp[]; refused?: LiveOp[] };
      try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m.t === 'init' && m.plan) { isLive = true; wait = 1000; you = m.you ?? null; h.status('live'); h.init(m.plan, !!m.canEdit, m.you!, m.peers ?? []); h.peers(m.peers ?? [], you); }
      else if (m.t === 'ops' && m.ops) h.ops(m.ops);
      else if (m.t === 'done' && m.refused?.length) h.ops(m.refused);
      else if (m.t === 'peers' && m.peers) h.peers(m.peers, you);
    });
    s.addEventListener('close', () => {
      if (ws !== s) return;
      ws = null; isLive = false; h.status('offline');
      if (!closed) { timer = setTimeout(connect, wait); wait = Math.min(30000, wait * 2); }
    });
  };
  connect();
  return {
    send(ops) { if (ws && isLive && ws.readyState === 1 && ops.length) ws.send(JSON.stringify({ t: 'ops', seq: ++seq, ops })); },
    close() { closed = true; clearTimeout(timer); ws?.close(); ws = null; },
    live: () => isLive && !!ws && ws.readyState === 1,
  };
}
