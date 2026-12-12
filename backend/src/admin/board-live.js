'use strict';
// Editing a board together — the server side of piogino-board's live link (src/live.ts). Copied into each site's server
// (art history backend/src/admin/board-live.js, grimoire server/src/board-live.js, adenai server/lib/board-live.js);
// keep the copies equal to this file. Needs `ws`.
//
// One room per open board: the board's elements by id (nodes, lines), the people connected. A change from anyone is
// checked, applied and sent to everyone — the sender too (with its number), so all apply the changes in one order and
// the last change of an element wins everywhere. The board is saved a moment after changes and when the last one
// leaves. The site decides who may connect and edit (handleUpgrade's `canEdit`), and where boards are kept (load/save).
//
//   const live = createBoardLive({ load: async (id) => doc | null, save: async (id, doc) => {} });
//   server.on('upgrade', …) → live.handleUpgrade(req, socket, head, { boardId, canEdit, name, userKey })
//   live.flushAll() before the process ends; live.replace(id, doc) when a board is saved another way; live.close(id)
//   when a board is deleted or someone's rights change.
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const NODE_TYPES = new Set(['entry', 'text', 'note', 'shape', 'image', 'frame', 'timeline']);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
/** an address a viewer may load or follow: http(s), or the site's own path; nothing (empty) is fine */
const safeUrl = (u) => u === undefined || u === null || u === '' || (typeof u === 'string' && u.length <= 4000 && (/^https?:\/\//i.test(u) || /^\/(?!\/)/.test(u)));

/** what is wrong with an element, or null */
function checkNode(n) {
  if (!n || typeof n !== 'object' || typeof n.id !== 'string' || n.id.length > 64 || !NODE_TYPES.has(n.type)) return 'not an element';
  if (!n.position || !finite(n.position.x) || !finite(n.position.y)) return 'no position';
  if (typeof n.data !== 'object' || n.data === null) return 'no data';
  if (n.type === 'image' && (!n.data.src || !safeUrl(n.data.src))) return 'a picture\'s address must begin with https://';
  if (n.type === 'entry' && (typeof n.data.entry !== 'object' || n.data.entry === null || !safeUrl(n.data.entry.url) || !safeUrl(n.data.entry.image))) return 'not an entry';
  if (n.type === 'timeline' && (!finite(n.data.from) || !finite(n.data.to) || (n.data.lanes !== undefined && !Array.isArray(n.data.lanes)))) return 'not a timeline';
  return null;
}
function checkEdge(e) {
  if (!e || typeof e !== 'object' || typeof e.id !== 'string' || e.id.length > 64 || typeof e.source !== 'string' || typeof e.target !== 'string') return 'not a line';
  return null;
}
/** a whole board: { error } or { doc } */
function checkDoc(d, { maxNodes = 3000, maxEdges = 6000 } = {}) {
  if (!d || typeof d !== 'object' || d.v !== 1 || !Array.isArray(d.nodes) || !Array.isArray(d.edges)) return { error: 'not a board' };
  if (d.nodes.length > maxNodes || d.edges.length > maxEdges) return { error: `a board holds at most ${maxNodes} elements and ${maxEdges} lines` };
  const ids = new Set();
  for (const n of d.nodes) { const err = checkNode(n); if (err) return { error: err }; ids.add(n.id); }
  for (const e of d.edges) if (checkEdge(e) || !ids.has(e.source) || !ids.has(e.target)) return { error: 'not a board' };
  return { doc: d };
}

const COLORS = ['#d9480f', '#1971c2', '#2f9e44', '#9c36b5', '#e8590c', '#0c8599', '#c2255c', '#5f3dc4', '#66a80f', '#1864ab'];
const colorOf = (key) => COLORS[crypto.createHash('sha1').update(String(key)).digest()[0] % COLORS.length];

function createBoardLive({ load, save, maxNodes = 3000, maxEdges = 6000, saveDelay = 1500, log = console } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const rooms = new Map();   // board id → { id, nodes, edges, rest, clients, dirty, timer, ready }

  async function roomFor(id) {
    const key = String(id);
    let r = rooms.get(key);
    if (!r) {
      r = { id: key, nodes: new Map(), edges: new Map(), rest: {}, clients: new Set(), dirty: false, timer: null };
      r.ready = (async () => {
        const doc = await load(id);
        if (!doc) throw new Error('no such board');
        for (const n of doc.nodes ?? []) r.nodes.set(n.id, n);
        for (const e of doc.edges ?? []) r.edges.set(e.id, e);
        r.rest = { viewport: doc.viewport, grid: doc.grid };
      })();
      rooms.set(key, r);
    }
    try { await r.ready; } catch (err) { if (rooms.get(key) === r) rooms.delete(key); throw err; }
    return r;
  }

  const docOf = (r) => ({
    v: 1, nodes: [...r.nodes.values()],
    edges: [...r.edges.values()].filter((e) => r.nodes.has(e.source) && r.nodes.has(e.target)),
    ...(r.rest.viewport ? { viewport: r.rest.viewport } : {}), ...(r.rest.grid ? { grid: r.rest.grid } : {}),
  });

  async function flush(r) {
    clearTimeout(r.timer);
    r.timer = null;
    if (!r.dirty) return;
    r.dirty = false;
    try { await save(r.id, docOf(r)); } catch (err) {
      r.dirty = true;
      log.error('board-live: saving board', r.id, 'failed:', err.message);
      if (!r.timer) r.timer = setTimeout(() => flush(r), 10000);
    }
  }
  const changed = (r) => { r.dirty = true; if (!r.timer) r.timer = setTimeout(() => flush(r), saveDelay); };

  const peersOf = (r) => [...r.clients].map((c) => c.peer);
  const sendTo = (c, msg) => { if (c.ws.readyState === 1) c.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); };
  const broadcast = (r, msg, except) => { const s = JSON.stringify(msg); for (const c of r.clients) if (c !== except) sendTo(c, s); };

  // dead connections (a laptop closed) are noticed within a minute
  const beat = setInterval(() => {
    for (const r of rooms.values()) for (const c of r.clients) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      try { c.ws.ping(); } catch { /* closing */ }
    }
  }, 30000);
  beat.unref?.();

  function handleUpgrade(req, socket, head, { boardId, canEdit = false, name = 'Guest', userKey = null }) {
    wss.handleUpgrade(req, socket, head, async (ws) => {
      let r;
      try { r = await roomFor(boardId); } catch { ws.close(1011, 'board unavailable'); return; }
      const peer = { id: crypto.randomBytes(6).toString('base64url'), name: String(name).slice(0, 40) || 'Guest', color: '' };
      peer.color = colorOf(userKey ?? peer.id);
      const c = { ws, peer, canEdit: !!canEdit, alive: true };
      r.clients.add(c);
      const init = () => sendTo(c, { t: 'init', doc: docOf(r), canEdit: c.canEdit, you: peer, peers: peersOf(r) });
      init();
      broadcast(r, { t: 'peers', peers: peersOf(r) }, c);
      ws.on('pong', () => { c.alive = true; });
      ws.on('message', (data) => {
        c.alive = true;
        let m;
        try { m = JSON.parse(String(data)); } catch { return; }
        if (!m || typeof m !== 'object') return;
        if (m.t === 'sync') { init(); return; }
        if (m.t === 'cursor') {
          broadcast(r, { t: 'cursor', from: peer.id, x: finite(m.x) ? m.x : null, y: finite(m.y) ? m.y : null }, c);
          return;
        }
        if (m.t !== 'ops' || !Array.isArray(m.ops) || m.ops.length > 2000) return;
        if (!c.canEdit) { sendTo(c, { t: 'error', error: 'read_only' }); return; }
        const ok = [];
        const all = [];
        for (const op of m.ops) {
          if (!op || (op.k !== 'n' && op.k !== 'e') || typeof op.id !== 'string' || op.id.length > 64) continue;
          all.push({ k: op.k, id: op.id, v: null });
          const map = op.k === 'n' ? r.nodes : r.edges;
          if (op.v === null) { map.delete(op.id); ok.push({ k: op.k, id: op.id, v: null }); continue; }
          const v = op.v;
          if (!v || typeof v !== 'object' || v.id !== op.id || (op.k === 'n' ? checkNode(v) : checkEdge(v))) continue;
          if (!map.has(op.id) && map.size >= (op.k === 'n' ? maxNodes : maxEdges)) continue;
          map.set(op.id, v);
          ok.push({ k: op.k, id: op.id, v });
        }
        // the others: what was taken; the sender: every element it sent (its "done" — values aren't read)
        if (ok.length) { broadcast(r, { t: 'ops', from: peer.id, seq: m.seq, ops: ok }, c); changed(r); }
        sendTo(c, { t: 'ops', from: peer.id, seq: m.seq, ops: all });
      });
      ws.on('close', () => {
        r.clients.delete(c);
        broadcast(r, { t: 'cursor', from: peer.id, x: null, y: null });
        broadcast(r, { t: 'peers', peers: peersOf(r) });
        if (!r.clients.size) flush(r).finally(() => { if (!r.clients.size && rooms.get(r.id) === r && !r.dirty) rooms.delete(r.id); });
      });
    });
  }

  return {
    handleUpgrade,
    /** is someone editing it right now */
    isOpen: (id) => rooms.has(String(id)),
    /** a board saved another way (an import, an older tab) replaces the room's: everyone gets it, their unsent changes on top */
    replace(id, doc) {
      const r = rooms.get(String(id));
      if (!r) return false;
      r.nodes = new Map(doc.nodes.map((n) => [n.id, n]));
      r.edges = new Map(doc.edges.map((e) => [e.id, e]));
      for (const c of r.clients) sendTo(c, { t: 'init', doc: docOf(r), canEdit: c.canEdit, you: c.peer, peers: peersOf(r) });
      return true;
    },
    /** everyone out (a board deleted, rights taken away): saved first unless `discard` */
    async close(id, { discard = false } = {}) {
      const r = rooms.get(String(id));
      if (!r) return;
      if (discard) { clearTimeout(r.timer); r.dirty = false; } else await flush(r);
      for (const c of r.clients) c.ws.close(4001, 'closed');
      rooms.delete(String(id));
    },
    async flushAll() { await Promise.all([...rooms.values()].map(flush)); },
    stop() { clearInterval(beat); for (const r of rooms.values()) for (const c of r.clients) c.ws.terminate(); wss.close(); },
  };
}

module.exports = { createBoardLive, checkDoc, checkNode, checkEdge, safeUrl, NODE_TYPES };
