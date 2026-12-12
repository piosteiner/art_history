// An account's exhibition plans (migration 270, owner 2026-12-12). Mounted under /site/exhibitions by
// routes/site-account.js — the site's origin only, form posts, the session's account in every query; `shared` under
// /site/shared/exhibitions (no login). The same shape as boards (routes/site-boards.js, 268):
//   GET  /site/exhibitions                     {exhibitions: [{id, title, work_count, visibility, share_code, created_at, updated_at}]}
//   POST /site/exhibitions                     title → 201 {exhibition}  (an empty floor)
//   GET  /site/exhibitions/:id                 {exhibition: {…, plan, version}}
//   POST /site/exhibitions/:id                 title and/or plan (JSON) + version → {exhibition: {id, title, version, updated_at, work_count}};
//                                              409 {error: 'changed_elsewhere', exhibition: {version, updated_at}} when version isn't the stored one
//   POST /site/exhibitions/:id/share           visibility private | link | public → {visibility, share_code}
//   POST /site/exhibitions/:id/copy            → 201 {exhibition}
//   POST /site/exhibitions/:id/delete          → 204
//   GET  /site/shared/exhibitions              {exhibitions: [public ones: {title, owner, work_count, updated_at, share_code}]}
//   GET  /site/shared/exhibitions/:code        {exhibition: {title, owner, plan, updated_at, mine, id (owner only)}}
//   POST /site/shared/exhibitions/:code/copy   (logged in) → 201 {exhibition}
// What is checked in a plan is its shape (numbers in metres within sensible bounds, known kinds) and what could harm a
// viewer of a shared plan: addresses only http(s) or the site's own paths, texts of a bounded length.
const crypto = require('crypto');
const express = require('express');
const { adminPool } = require('../../db');
const { fail, needLogin, ID } = require('../site-http');

const router = express.Router();
const shared = express.Router();
const MAX_PLANS = 100;
const MAX_WALLS = 600;
const MAX_ITEMS = 2000;
const MAX_PLAN = 1500000;   // characters of JSON
const ITEM_KINDS = new Set(['work', 'text', 'label', 'plinth', 'vitrine']);
const EMPTY = { v: 1, wallHeight: 4, walls: [], openings: [], rooms: [], items: [] };
const newCode = () => crypto.randomBytes(9).toString('base64url');
const title = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
const LIST = `id::text AS id, title, work_count, visibility, share_code, created_at, updated_at`;

const safeUrl = (u) => u === undefined || u === null || u === '' || (typeof u === 'string' && u.length <= 4000 && (/^https?:\/\/[^\s]+$/i.test(u) || /^\/(?!\/)[^\s]*$/.test(u)));
/** a number within [lo, hi] (metres, unless said otherwise) */
const num = (n, lo, hi) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
const id = (s) => typeof s === 'string' && s.length > 0 && s.length <= 64;
const text = (s, max) => s === undefined || s === null || (typeof s === 'string' && s.length <= max);
const pt = (p) => p && num(p.x, -1000, 1000) && num(p.y, -1000, 1000);
const color = (c) => c === undefined || c === null || (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c));
const entryOk = (e) => e === undefined || e === null || (typeof e === 'object' && text(e.ref, 200) && text(e.title, 500) && text(e.subtitle, 500)
  && safeUrl(e.image) && safeUrl(e.url));
const worksIn = (it) => (it.kind === 'work' ? 1 : it.kind === 'plinth' ? (it.entry ? 1 : 0) : it.kind === 'vitrine' ? (Array.isArray(it.entries) ? it.entries.length : 0) : 0);

/** The plan as text → {plan, works}, or the reason it is refused. */
function readPlan(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_PLAN) return { error: 'this plan is too large to save' };
  let p;
  try { p = JSON.parse(raw); } catch { return { error: 'not a plan' }; }
  const bad = { error: 'not a plan' };
  if (!p || typeof p !== 'object' || p.v !== 1 || !num(p.wallHeight, 1.5, 30)) return bad;
  for (const k of ['walls', 'openings', 'rooms', 'items']) if (!Array.isArray(p[k] ?? [])) return bad;
  const { walls = [], openings = [], rooms = [], items = [] } = p;
  if (walls.length > MAX_WALLS || openings.length > MAX_WALLS || rooms.length > 200 || items.length > MAX_ITEMS) {
    return { error: `a plan holds at most ${MAX_WALLS} walls and ${MAX_ITEMS} objects` };
  }
  const wallIds = new Set();
  for (const w of walls) {
    // color = the wall's left side seen from a to b, color2 = its right side (each side painted on its own)
    if (!w || !id(w.id) || !pt(w.a) || !pt(w.b) || !num(w.t, 0.02, 2) || (w.h !== undefined && !num(w.h, 0.3, 30)) || !color(w.color) || !color(w.color2)) return bad;
    wallIds.add(w.id);
  }
  for (const o of openings) {
    // a window: its sill above the floor (doors and openings start at the floor)
    if (!o || !id(o.id) || !wallIds.has(o.wall) || !num(o.at, -1000, 2000) || !num(o.w, 0.2, 50) || !num(o.h, 0.2, 30) || !['door', 'opening', 'window'].includes(o.kind)
      || (o.sill !== undefined && !num(o.sill, 0, 20))) return bad;
  }
  // the light: overall brightness, warmth (kelvin), daylight through the windows (and the hour it falls in), spotlights on
  // the works; the floor's and the ceiling's colour
  const L = p.light;
  if (L !== undefined && (typeof L !== 'object' || L === null || (L.ambient !== undefined && !num(L.ambient, 0, 3)) || (L.kelvin !== undefined && !num(L.kelvin, 1800, 9000))
    || (L.daylight !== undefined && !num(L.daylight, 0, 3)) || (L.hour !== undefined && !num(L.hour, 0, 24)) || (L.spots !== undefined && !num(L.spots, 0, 3)))) return bad;
  if (!color(p.floorColor) || !color(p.ceilingColor)) return bad;
  for (const r of rooms) if (!r || !id(r.id) || !text(r.name, 120) || !num(r.x, -1000, 1000) || !num(r.y, -1000, 1000)) return bad;
  let works = 0;
  for (const it of items) {
    if (!it || !id(it.id) || !ITEM_KINDS.has(it.kind) || !entryOk(it.entry) || !text(it.title, 300) || !text(it.text, 8000) || !color(it.color)
      || (it.spot !== undefined && typeof it.spot !== 'boolean')) return bad;
    if (['work', 'text', 'label'].includes(it.kind)) {
      if (!wallIds.has(it.wall) || ![1, -1].includes(it.side) || !num(it.at, -1000, 2000) || !num(it.y, -5, 30) || !num(it.w, 0.02, 50) || !num(it.h, 0.02, 30)) return bad;
    } else {
      if (!num(it.x, -1000, 1000) || !num(it.y, -1000, 1000) || !num(it.rot ?? 0, -720, 720) || !num(it.w, 0.05, 30) || !num(it.d, 0.05, 30) || !num(it.h, 0.05, 10)) return bad;
      if (it.kind === 'vitrine' && it.entries !== undefined && (!Array.isArray(it.entries) || it.entries.length > 40 || !it.entries.every(entryOk))) return bad;
      if (it.kind === 'plinth' && it.work && !(num(it.work.w, 0.02, 30) && num(it.work.h, 0.02, 30) && num(it.work.d ?? 0.1, 0, 30))) return bad;
    }
    works += worksIn(it);
  }
  return { plan: { ...EMPTY, ...p }, works };
}

// ---- the account's own ----------------------------------------------------------------------------------------
router.use((req, res, next) => (req.user ? (res.set('Cache-Control', 'no-store'), next()) : fail(res, 401, 'not_logged_in')));

router.get('/', async (req, res) => {
  const { rows } = await adminPool.query(`SELECT ${LIST} FROM account_exhibitions WHERE owner_id = $1 ORDER BY updated_at DESC, id DESC`, [req.user.id]);
  res.json({ exhibitions: rows });
});

async function create(req, res, name, plan = null, works = 0, from = null) {
  const { rows: [{ n }] } = await adminPool.query('SELECT count(*)::int AS n FROM account_exhibitions WHERE owner_id = $1', [req.user.id]);
  if (n >= MAX_PLANS) return fail(res, 422, `at most ${MAX_PLANS} exhibition plans`);
  const { rows: [x] } = await adminPool.query(`INSERT INTO account_exhibitions (owner_id, title, plan, work_count, copied_from)
    VALUES ($1, $2, coalesce($3::jsonb, $5::jsonb), $4, $6) RETURNING ${LIST}, plan, version`,
  [req.user.id, name, plan, works, JSON.stringify(EMPTY), from]);
  return res.status(201).json({ exhibition: x });
}

router.post('/', async (req, res) => {
  const name = title(req.body.title);
  if (!name) return fail(res, 422, 'an exhibition needs a name');
  return create(req, res, name);
});

const own = async (req, cols = `${LIST}, plan, version`) => {
  if (!ID.test(req.params.id)) return null;
  const { rows: [x] } = await adminPool.query(`SELECT ${cols} FROM account_exhibitions WHERE id = $1 AND owner_id = $2`, [req.params.id, req.user.id]);
  return x ?? null;
};

router.get('/:id', async (req, res) => {
  const x = await own(req);
  return x ? res.json({ exhibition: x }) : fail(res, 404, 'not_found');
});

router.post('/:id', async (req, res) => {
  const x = await own(req, `${LIST}, version`);
  if (!x) return fail(res, 404, 'not_found');
  const name = req.body.title === undefined ? x.title : title(req.body.title);
  if (!name) return fail(res, 422, 'an exhibition needs a name');
  let plan = null; let works = null;
  if (req.body.plan !== undefined) {
    const r = readPlan(req.body.plan);
    if (r.error) return fail(res, 422, r.error);
    ({ plan, works } = r);
    if (String(req.body.version ?? '') !== String(x.version)) {
      return res.status(409).json({ error: 'changed_elsewhere', exhibition: { version: x.version, updated_at: x.updated_at } });
    }
  }
  const { rows: [u] } = await adminPool.query(`UPDATE account_exhibitions SET title = $3,
      plan = coalesce($4::jsonb, plan), work_count = coalesce($5, work_count),
      version = version + CASE WHEN $4::jsonb IS NULL THEN 0 ELSE 1 END
    WHERE id = $1 AND owner_id = $2 RETURNING id::text AS id, title, version, updated_at, work_count`,
  [x.id, req.user.id, name, plan === null ? null : JSON.stringify(plan), works]);
  res.json({ exhibition: u });
});

router.post('/:id/share', async (req, res) => {
  const visibility = String(req.body.visibility ?? '');
  if (!['private', 'link', 'public'].includes(visibility)) return fail(res, 422, 'visibility is private, link or public');
  if (!ID.test(req.params.id)) return fail(res, 404, 'not_found');
  const { rows: [x] } = await adminPool.query(`UPDATE account_exhibitions SET visibility = $3,
      share_code = CASE WHEN $3 = 'private' THEN NULL ELSE coalesce(share_code, $4) END
    WHERE id = $1 AND owner_id = $2 RETURNING visibility, share_code`, [req.params.id, req.user.id, visibility, newCode()]);
  return x ? res.json(x) : fail(res, 404, 'not_found');
});

router.post('/:id/copy', async (req, res) => {
  const x = await own(req);
  if (!x) return fail(res, 404, 'not_found');
  return create(req, res, title(`${x.title} (copy)`), JSON.stringify(x.plan), x.work_count, x.id);
});

router.post('/:id/delete', async (req, res) => {
  if (ID.test(req.params.id)) await adminPool.query('DELETE FROM account_exhibitions WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
  res.status(204).end();
});

// ---- shared ones: anyone with the link, no login ----------------------------------------------------------------
const CODE = /^[A-Za-z0-9_-]{12}$/;
shared.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const ALIVE = `EXISTS (SELECT 1 FROM admin_users u WHERE u.id = x.owner_id AND u.deleted_at IS NULL AND u.disabled_at IS NULL)`;
const OWNER = `(SELECT u.public_name FROM admin_users u WHERE u.id = x.owner_id)`;

shared.get('/', async (req, res) => {
  const { rows } = await adminPool.query(`SELECT x.title, ${OWNER} AS owner, x.work_count, x.updated_at, x.share_code
    FROM account_exhibitions x WHERE x.visibility = 'public' AND ${ALIVE} ORDER BY x.updated_at DESC LIMIT 200`);
  res.json({ exhibitions: rows });
});

const byCode = async (code, viewer) => {
  if (!CODE.test(code)) return null;
  const { rows: [x] } = await adminPool.query(`SELECT x.id::text AS id, x.title, ${OWNER} AS owner, x.plan, x.work_count, x.updated_at,
      coalesce(x.owner_id = $2, false) AS mine FROM account_exhibitions x WHERE x.share_code = $1 AND x.visibility <> 'private' AND ${ALIVE}`, [code, viewer]);
  return x ?? null;
};

shared.get('/:code', async (req, res) => {
  const x = await byCode(req.params.code, req.user ? req.user.id : null);
  if (!x) return fail(res, 404, 'not_found');
  const { id: own, ...rest } = x;
  res.json({ exhibition: { ...rest, id: x.mine ? own : undefined } });
});

shared.post('/:code/copy', needLogin, async (req, res) => {
  const x = await byCode(req.params.code, req.user.id);
  if (!x) return fail(res, 404, 'not_found');
  return create(req, res, title(`${x.title} (copy)`), JSON.stringify(x.plan), x.work_count, x.id);
});

module.exports = router;
module.exports.shared = shared;
module.exports.readPlan = readPlan;
