// Exhibition plans edited together (migration 271): the WebSocket /site/exhibitions/live on the admin host, opened by the
// site's planner (frontend/src/views/exhibitions/live.ts). Same rules as boards (boards-live.js, 269):
//   ?plan=<id>     the owner or an editor, logged in: changes
//   ?code=<share>  anyone with a shared plan's link: watches, live (no login needed)
// Only from the site's own pages (Origin = config.corsOrigin; the admin host's own for local tests).
//
// One room per open plan: its walls, openings, rooms and items by id, and its settings (height, light, colours, route …).
// A change is one element (or one setting) put or removed: {c: 'walls' | 'openings' | 'rooms' | 'items' | 'set', id, v};
// each is checked with the same rules as a saved plan (routes/site-exhibitions.js readPlan), applied and sent to everyone
// — the sender too, so all apply the changes in one order (the last change of an element wins). Saved a moment after
// changes and when the last one leaves; a save bumps the version, so a window still saving over HTTP meets a 409.
//   server → {t: 'init', plan, canEdit, you, peers} · {t: 'ops', from, seq, ops} · {t: 'peers', peers} · {t: 'error', error}
//   client → {t: 'ops', seq, ops} · {t: 'sync'}
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const config = require('../config');
const { adminPool } = require('../db');
const { userFromRequest, adminOrigin } = require('./auth');
const { readPlan } = require('./routes/site-exhibitions');

const LISTS = ['walls', 'openings', 'rooms', 'items'];
const SETTINGS = new Set(['wallHeight', 'light', 'floorColor', 'ceilingColor', 'wallColor', 'gap', 'passage', 'narrow', 'route', 'showRoute', 'outside', 'underlay', 'open', 'days', 'roof', 'floors']);
const MAX = { walls: 1500, openings: 1500, rooms: 200, items: 3000 };
const COLORS = ['#d9480f', '#1971c2', '#2f9e44', '#9c36b5', '#e8590c', '#0c8599', '#c2255c', '#5f3dc4', '#66a80f', '#1864ab'];
const colorOf = (key) => COLORS[crypto.createHash('sha1').update(String(key)).digest()[0] % COLORS.length];
const ALIVE = `EXISTS (SELECT 1 FROM admin_users u WHERE u.id = x.owner_id AND u.deleted_at IS NULL AND u.disabled_at IS NULL)`;
const stubWall = (id) => ({ id, a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, t: 0.2 });

/** is this one change acceptable in the room as it is (the rules of a saved plan, on a plan holding just it) */
function checkOp(r, op) {
  if (!op || typeof op.id !== 'string' || op.id.length > 64 || op.id.length === 0) return false;
  if (op.c === 'set') {
    if (!SETTINGS.has(op.id)) return false;
    if (op.v === null) return op.id !== 'wallHeight';
    const p = { v: 1, wallHeight: 5, walls: [], openings: [], rooms: [], items: [], [op.id]: op.v };
    return !readPlan(JSON.stringify(p)).error;
  }
  if (!LISTS.includes(op.c)) return false;
  if (op.v === null) return true;
  const v = op.v;
  if (!v || typeof v !== 'object' || v.id !== op.id) return false;
  const p = { v: 1, wallHeight: 5, walls: [], openings: [], rooms: [], items: [] };
  if (op.c === 'walls') p.walls = [v];
  else {
    // what hangs on a wall needs that wall to be there
    const wall = op.c === 'openings' || ['work', 'text', 'label'].includes(v.kind) ? v.wall : null;
    if (wall !== null && !r.lists.walls.has(wall)) return false;
    if (wall !== null) p.walls = [stubWall(wall)];
    p[op.c] = [v];
  }
  return !readPlan(JSON.stringify(p)).error;
}

function createExhibitionLive({ load, save, saveDelay = 1500, log = console } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const rooms = new Map();

  const fill = (r, plan) => {
    r.lists = Object.fromEntries(LISTS.map((k) => [k, new Map((plan[k] ?? []).map((e) => [e.id, e]))]));
    r.settings = Object.fromEntries(Object.entries(plan).filter(([k]) => SETTINGS.has(k)));
  };
  async function roomFor(id) {
    const key = String(id);
    let r = rooms.get(key);
    if (!r) {
      r = { id: key, lists: null, settings: {}, clients: new Set(), dirty: false, timer: null };
      r.ready = (async () => {
        const plan = await load(id);
        if (!plan) throw new Error('no such plan');
        fill(r, plan);
      })();
      rooms.set(key, r);
    }
    try { await r.ready; } catch (err) { if (rooms.get(key) === r) rooms.delete(key); throw err; }
    return r;
  }
  /** the plan as it stands: what hangs on a wall that is gone is left out */
  const planOf = (r) => {
    const walls = r.lists.walls;
    const onWall = (e) => !e.wall || walls.has(e.wall) || !['work', 'text', 'label'].includes(e.kind);
    return {
      v: 1, wallHeight: 5, ...r.settings,
      walls: [...walls.values()],
      openings: [...r.lists.openings.values()].filter((o) => walls.has(o.wall)),
      rooms: [...r.lists.rooms.values()],
      items: [...r.lists.items.values()].filter(onWall),
    };
  };
  async function flush(r) {
    clearTimeout(r.timer); r.timer = null;
    if (!r.dirty) return;
    r.dirty = false;
    try { await save(r.id, planOf(r)); } catch (err) {
      r.dirty = true;
      log.error('exhibitions-live: saving plan', r.id, 'failed:', err.message);
      if (!r.timer) r.timer = setTimeout(() => flush(r), 10000);
    }
  }
  const changed = (r) => { r.dirty = true; if (!r.timer) r.timer = setTimeout(() => flush(r), saveDelay); };
  const peersOf = (r) => [...r.clients].map((c) => c.peer);
  const sendTo = (c, msg) => { if (c.ws.readyState === 1) c.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); };
  const broadcast = (r, msg, except) => { const s = JSON.stringify(msg); for (const c of r.clients) if (c !== except) sendTo(c, s); };

  const beat = setInterval(() => {
    for (const r of rooms.values()) for (const c of r.clients) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      try { c.ws.ping(); } catch { /* closing */ }
    }
  }, 30000);
  beat.unref?.();

  function handleUpgrade(req, socket, head, { planId, canEdit = false, name = 'Guest', userKey = null }) {
    wss.handleUpgrade(req, socket, head, async (ws) => {
      let r;
      try { r = await roomFor(planId); } catch { ws.close(1011, 'plan unavailable'); return; }
      const peer = { id: crypto.randomBytes(6).toString('base64url'), name: String(name).slice(0, 40) || 'Guest', color: '' };
      peer.color = colorOf(userKey ?? peer.id);
      const c = { ws, peer, canEdit: !!canEdit, alive: true };
      r.clients.add(c);
      const init = () => sendTo(c, { t: 'init', plan: planOf(r), canEdit: c.canEdit, you: peer, peers: peersOf(r) });
      init();
      broadcast(r, { t: 'peers', peers: peersOf(r) }, c);
      ws.on('pong', () => { c.alive = true; });
      ws.on('message', (data) => {
        c.alive = true;
        let m;
        try { m = JSON.parse(String(data)); } catch { return; }
        if (!m || typeof m !== 'object') return;
        if (m.t === 'sync') { init(); return; }
        if (m.t !== 'ops' || !Array.isArray(m.ops) || m.ops.length > 3000) return;
        if (!c.canEdit) { sendTo(c, { t: 'error', error: 'read_only' }); return; }
        const ok = [];
        // walls first: what hangs on a new wall comes in the same batch
        const ordered = [...m.ops].sort((a, b) => (a?.c === 'walls' ? 0 : 1) - (b?.c === 'walls' ? 0 : 1));
        for (const op of ordered) {
          if (!checkOp(r, op)) continue;
          if (op.c === 'set') { if (op.v === null) delete r.settings[op.id]; else r.settings[op.id] = op.v; ok.push(op); continue; }
          const list = r.lists[op.c];
          if (op.v === null) { list.delete(op.id); ok.push({ c: op.c, id: op.id, v: null }); continue; }
          if (!list.has(op.id) && list.size >= MAX[op.c]) continue;
          list.set(op.id, op.v);
          ok.push({ c: op.c, id: op.id, v: op.v });
        }
        if (ok.length) { broadcast(r, { t: 'ops', from: peer.id, seq: m.seq, ops: ok }, c); changed(r); }
        // the sender: which of its changes were taken (refused ones it gets back as they are here)
        const refused = m.ops.filter((op) => op && typeof op.id === 'string' && !ok.some((x) => x.c === op.c && x.id === op.id))
          .map((op) => (op.c === 'set' ? { c: 'set', id: op.id, v: r.settings[op.id] ?? null } : LISTS.includes(op.c) ? { c: op.c, id: op.id, v: r.lists[op.c].get(op.id) ?? null } : null))
          .filter(Boolean);
        sendTo(c, { t: 'done', seq: m.seq, refused });
      });
      ws.on('close', () => {
        r.clients.delete(c);
        broadcast(r, { t: 'peers', peers: peersOf(r) });
        if (!r.clients.size) flush(r).finally(() => { if (!r.clients.size && rooms.get(r.id) === r && !r.dirty) rooms.delete(r.id); });
      });
    });
  }

  return {
    handleUpgrade,
    isOpen: (id) => rooms.has(String(id)),
    /** a plan saved another way (an older tab over HTTP): everyone gets it */
    replace(id, plan) {
      const r = rooms.get(String(id));
      if (!r || !r.lists) return false;
      fill(r, plan);
      for (const c of r.clients) sendTo(c, { t: 'init', plan: planOf(r), canEdit: c.canEdit, you: c.peer, peers: peersOf(r) });
      return true;
    },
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

const live = createExhibitionLive({
  load: async (id) => {
    const { rows: [x] } = await adminPool.query('SELECT plan FROM account_exhibitions WHERE id = $1', [id]);
    return x ? x.plan : null;
  },
  save: async (id, plan) => {
    const r = readPlan(JSON.stringify(plan));
    if (r.error) throw new Error(`plan refused: ${r.error}`);
    await adminPool.query('UPDATE account_exhibitions SET plan = $2::jsonb, work_count = $3, version = version + 1 WHERE id = $1', [id, JSON.stringify(r.plan), r.works]);
  },
});

/** the owner's or an editor's plan: 'owner' | 'editor' | null */
async function roleOf(planId, userId) {
  const { rows: [r] } = await adminPool.query(`SELECT CASE WHEN x.owner_id = $2 THEN 'owner'
      WHEN EXISTS (SELECT 1 FROM account_exhibition_editors e WHERE e.exhibition_id = x.id AND e.user_id = $2) THEN 'editor' END AS role
    FROM account_exhibitions x WHERE x.id = $1 AND ${ALIVE}`, [planId, userId]);
  return r?.role ?? null;
}

function reject(socket, status, text) {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

async function upgrade(req, socket, head, url) {
  const origin = req.headers.origin;
  if (origin !== config.corsOrigin && origin !== adminOrigin(req)) return reject(socket, 403, 'Forbidden');
  const user = await userFromRequest(req);
  const me = user && !user.must_change_password ? user : null;
  const name = me?.public_name || (me ? 'Someone' : 'Visitor');   // never the login name
  const plan = url.searchParams.get('plan');
  const code = url.searchParams.get('code');
  if (plan && /^\d{1,18}$/.test(plan)) {
    if (!me) return reject(socket, 401, 'Unauthorized');
    if (!(await roleOf(plan, me.id))) return reject(socket, 404, 'Not Found');
    return live.handleUpgrade(req, socket, head, { planId: plan, canEdit: true, name, userKey: `u${me.id}` });
  }
  if (code && /^[A-Za-z0-9_-]{12}$/.test(code)) {
    const { rows: [x] } = await adminPool.query(`SELECT x.id::text AS id FROM account_exhibitions x
      WHERE x.share_code = $1 AND x.visibility <> 'private' AND ${ALIVE}`, [code]);
    if (!x) return reject(socket, 404, 'Not Found');
    return live.handleUpgrade(req, socket, head, { planId: x.id, canEdit: false, name, userKey: me ? `u${me.id}` : null });
  }
  return reject(socket, 400, 'Bad Request');
}

module.exports = { upgrade, roleOf, live, checkOp, createExhibitionLive };
