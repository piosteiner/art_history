// An account's exhibition plans (migration 270, owner 2026-12-12). Mounted under /site/exhibitions by
// routes/site-account.js — the site's origin only, form posts, the session's account in every query; `shared` under
// /site/shared/exhibitions (no login). The same shape as boards (routes/site-boards.js, 268):
//   GET  /site/exhibitions                     {exhibitions: [{id, title, work_count, visibility, share_code, created_at, updated_at, outline}]}
//                                              (outline = the walls as [ax, ay, bx, by] for a small floor plan; also in `editing` and shared)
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
// Editing together (271, as boards 269): the owner opens an invitation (edit_code); whoever accepts it is an editor —
// opens, saves and renames the plan (live through src/admin/exhibitions-live.js); sharing, the invitation, editors and
// deleting stay the owner's.
//   GET  /site/exhibitions                     + {editing: [plans others invited me to: …, owner]}
//   GET  /site/exhibitions/:id                 {exhibition: {…, role: owner | editor, edit_code (owner), owner}}
//   POST /site/exhibitions/:id/invite          on=1 → a new invitation {edit_code}; on=0 → none
//   GET  /site/exhibitions/:id/editors         {owner, editors: [{id, name}]}  (owner and editors)
//   POST /site/exhibitions/:id/editors/:uid/remove  (owner) → 204;  POST /site/exhibitions/:id/leave (editor) → 204
//   GET  /site/shared/exhibitions/join/:code   (logged in) {exhibition: {title, owner, work_count, id (when already in)}, role}
//   POST /site/shared/exhibitions/join/:code   (logged in) → {id}
// A floor plan image to trace over (272; owner and editors): the plan's `underlay` says where it lies, the bytes are here.
//   POST /site/exhibitions/:id/underlay        image = a data: URL (PNG, JPEG, WebP) → {underlay: {v, width, height}}; image empty → removed (204)
//   GET  /site/exhibitions/:id/underlay        the image (WebP)
// What is checked in a plan is its shape (numbers in metres within sensible bounds, known kinds) and what could harm a
// viewer of a shared plan: addresses only http(s) or the site's own paths, texts of a bounded length.
const crypto = require('crypto');
const express = require('express');
const { adminPool } = require('../../db');
const { fail, needLogin, ID } = require('../site-http');
const sharp = require('sharp');
const live = () => require('../exhibitions-live').live;   // required late: exhibitions-live requires readPlan from here

const router = express.Router();
const shared = express.Router();
const MAX_PLANS = 100;
const MAX_WALLS = 1500;   // several floors (2026-12-14)
const MAX_ITEMS = 3000;
const MAX_FLOORS = 12;
const MAX_PLAN = 1500000;   // characters of JSON
const WHO = new Set(['adult', 'child', 'wheelchair']);
const ITEM_KINDS = new Set(['work', 'text', 'label', 'plinth', 'vitrine', 'bench', 'barrier', 'skylight', 'light', 'visitor', 'stair']);   // light: a ceiling light (2026-12-13); stair (2026-12-14)
const STAIRS = new Set(['straight', 'quarter', 'half', 'imperial', 'curved', 'spiral']);
const FRAME_STYLES = new Set(['none', 'black', 'gold', 'wood', 'white', 'silver']);
const SENS = new Set(['high', 'medium', 'low']);
const OUTSIDE = new Set(['park', 'city', 'court', 'sky']);
const EMPTY = { v: 1, wallHeight: 5, walls: [], openings: [], rooms: [], items: [] };
const newCode = () => crypto.randomBytes(9).toString('base64url');
const title = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
const LIST = `id::text AS id, title, work_count, visibility, share_code, created_at, updated_at`;
// the walls alone, for the lists' small floor plans (2026-12-13): [[ax, ay, bx, by], …] in metres, to the centimetre —
// a few hundred bytes where the whole plan (works, texts, the image) can be hundreds of kB
const OUTLINE = `(SELECT coalesce(jsonb_agg(jsonb_build_array(round((w->'a'->>'x')::numeric, 2), round((w->'a'->>'y')::numeric, 2),
    round((w->'b'->>'x')::numeric, 2), round((w->'b'->>'y')::numeric, 2))), '[]'::jsonb)
  FROM jsonb_array_elements(CASE jsonb_typeof(x.plan->'walls') WHEN 'array' THEN x.plan->'walls' ELSE '[]'::jsonb END) w
  WHERE NOT w ? 'floor') AS outline`;   // the ground floor's walls (2026-12-14)

const safeUrl = (u) => u === undefined || u === null || u === '' || (typeof u === 'string' && u.length <= 4000 && (/^https?:\/\/[^\s]+$/i.test(u) || /^\/(?!\/)[^\s]*$/.test(u)));
/** a number within [lo, hi] (metres, unless said otherwise) */
const num = (n, lo, hi) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
const id = (s) => typeof s === 'string' && s.length > 0 && s.length <= 64;
const text = (s, max) => s === undefined || s === null || (typeof s === 'string' && s.length <= max);
const pt = (p) => p && num(p.x, -1000, 1000) && num(p.y, -1000, 1000);
const color = (c) => c === undefined || c === null || (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c));
const flag = (b) => b === undefined || typeof b === 'boolean';
const oneOf = (set, v) => v === undefined || set.has(v);
const ALIGN = new Set(['left', 'center']);
/** the floor something is on (2026-12-14): a floor's id, none = the ground floor — not checked against `floors` here, as a
 *  live change comes alone (a floor removed meanwhile leaves its elements out of every floor's plan, never in the way) */
const floorOk = (f) => f === undefined || id(f);
/** what a placed entry keeps: label details (short texts), its size, how sensitive to light it is */
const metaOk = (m) => m === undefined || (m && typeof m === 'object' && !Array.isArray(m) && Object.keys(m).length <= 8
  && Object.entries(m).every(([k, v]) => ['artist', 'date', 'medium', 'dims', 'lender', 'inv'].includes(k) && text(v, 500)));
const sizeOk = (z) => z === undefined || (z && num(z.w, 0, 50) && num(z.h, 0, 50) && num(z.d ?? 0, 0, 50) && flag(z.guessed));
const entryOk = (e) => e === undefined || e === null || (typeof e === 'object' && text(e.ref, 200) && text(e.title, 500) && text(e.subtitle, 500)
  && safeUrl(e.image) && safeUrl(e.url) && metaOk(e.meta) && sizeOk(e.size) && oneOf(SENS, e.sens));
const frameOk = (f) => f === undefined || (f && FRAME_STYLES.has(f.style) && num(f.w, 0, 0.5) && (f.mat === undefined || num(f.mat, 0, 0.5)) && color(f.matColor));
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
    if (!w || !id(w.id) || !pt(w.a) || !pt(w.b) || !num(w.t, 0.02, 2) || (w.h !== undefined && !num(w.h, 0.3, 30)) || !color(w.color) || !color(w.color2)
      || !flag(w.free) || !flag(w.rail) || !floorOk(w.floor)) return bad;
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
  if (!color(p.floorColor) || !color(p.ceilingColor) || !color(p.wallColor)) return bad;   // wallColor: every wall side not painted on its own
  // the least space between works, the visitors' route (room ids in order), what the windows look out on
  // the floor plan image under the drawing (272): its top left corner, size in metres, how faint, which upload
  const U = p.underlay;
  if (U !== undefined && U !== null && (typeof U !== 'object' || !num(U.x, -1000, 1000) || !num(U.y, -1000, 1000) || !num(U.w, 0.5, 2000) || !num(U.h, 0.5, 2000)
    || (U.opacity !== undefined && !num(U.opacity, 0.05, 1)) || !id(U.v))) return bad;
  // opening hours (from, to) and days open a year: for the light a work gets in a year (lux hours)
  if ((p.open !== undefined && (!Array.isArray(p.open) || p.open.length !== 2 || !num(p.open[0], 0, 24) || !num(p.open[1], 0, 24) || p.open[0] >= p.open[1]))
    || (p.days !== undefined && !(Number.isInteger(p.days) && p.days >= 1 && p.days <= 366))
    || (p.roof !== undefined && !num(p.roof, 0, 3))) return bad;   // roof: its thickness above the ceilings
  if ((p.gap !== undefined && !num(p.gap, 0, 5)) || (p.passage !== undefined && !num(p.passage, 0.5, 10)) || (p.narrow !== undefined && !num(p.narrow, 0, 50)) || !flag(p.showRoute) || !oneOf(OUTSIDE, p.outside)
    || (p.route !== undefined && (!Array.isArray(p.route) || p.route.length > 200 || !p.route.every(id)))) return bad;
  for (const r of rooms) if (!r || !id(r.id) || !text(r.name, 120) || !num(r.x, -1000, 1000) || !num(r.y, -1000, 1000) || (r.h !== undefined && !num(r.h, 1.5, 30)) || !floorOk(r.floor)) return bad;
  // the floors above the ground floor, lowest first: a name, their rooms' height when not the plan's
  if (p.floors !== undefined && (!Array.isArray(p.floors) || p.floors.length > MAX_FLOORS
    || !p.floors.every((f) => f && id(f.id) && typeof f.name === 'string' && f.name.trim() && f.name.length <= 60 && (f.h === undefined || num(f.h, 1.5, 30)))
    || new Set(p.floors.map((f) => f.id)).size !== p.floors.length)) return bad;
  let works = 0;
  for (const it of items) {
    if (!it || !id(it.id) || !ITEM_KINDS.has(it.kind) || !entryOk(it.entry) || !text(it.title, 300) || !text(it.text, 8000) || !color(it.color)
      || !flag(it.spot) || !flag(it.guessed) || !oneOf(SENS, it.sens) || (it.lux !== undefined && !num(it.lux, 0, 5000))
      || !oneOf(WHO, it.who) || !flag(it.draft) || (it.power !== undefined && !num(it.power, 0.1, 5))
      || !color(it.ink) || (it.size !== undefined && !num(it.size, 0.4, 3)) || !oneOf(ALIGN, it.align)) return bad;   // a text's lettering: colour, size (× the usual), alignment   // power: a ceiling light's brightness (× a room's own lamp); who: a visitor's kind (adult when absent); draft: a room text written from the records, not yet checked
    if (['work', 'text', 'label'].includes(it.kind)) {
      if (!wallIds.has(it.wall) || ![1, -1].includes(it.side) || !num(it.at, -1000, 2000) || !num(it.y, -5, 30) || !num(it.w, 0.02, 50) || !num(it.h, 0.02, 30) || !frameOk(it.frame)) return bad;
    } else {
      // a stair: its kind, the flight's clear width, mirrored; its footprint (w × d) and rise (h) follow from them and the floors
      const stair = it.kind === 'stair';
      if (!num(it.x, -1000, 1000) || !num(it.y, -1000, 1000) || !num(it.rot ?? 0, -720, 720) || !num(it.w, 0.05, stair ? 150 : 30) || !num(it.d, 0.05, stair ? 150 : 30)
        || !num(it.h, 0.05, stair ? 40 : 10) || !floorOk(it.floor)) return bad;
      if (stair ? !(oneOf(STAIRS, it.stair) && (it.flight === undefined || num(it.flight, 0.8, 8)) && flag(it.flip)) : (it.stair !== undefined || it.flight !== undefined || it.flip !== undefined)) return bad;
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
  const { rows } = await adminPool.query(`SELECT ${LIST}, ${OUTLINE} FROM account_exhibitions x WHERE owner_id = $1 ORDER BY updated_at DESC, id DESC`, [req.user.id]);
  const { rows: editing } = await adminPool.query(`SELECT x.id::text AS id, x.title, x.work_count, x.updated_at, ${OUTLINE},
      (SELECT u.public_name FROM admin_users u WHERE u.id = x.owner_id) AS owner
    FROM account_exhibitions x JOIN account_exhibition_editors e ON e.exhibition_id = x.id AND e.user_id = $1
    WHERE EXISTS (SELECT 1 FROM admin_users u WHERE u.id = x.owner_id AND u.deleted_at IS NULL AND u.disabled_at IS NULL)
    ORDER BY x.updated_at DESC, x.id DESC`, [req.user.id]);
  res.json({ exhibitions: rows, editing });
});

async function create(req, res, name, plan = null, works = 0, from = null) {
  const { rows: [{ n }] } = await adminPool.query('SELECT count(*)::int AS n FROM account_exhibitions WHERE owner_id = $1', [req.user.id]);
  if (n >= MAX_PLANS) return fail(res, 422, `at most ${MAX_PLANS} exhibition plans`);
  const { rows: [x] } = await adminPool.query(`INSERT INTO account_exhibitions (owner_id, title, plan, work_count, copied_from)
    VALUES ($1, $2, coalesce($3::jsonb, $5::jsonb), $4, $6) RETURNING ${LIST}, plan, version`,
  [req.user.id, name, plan, works, JSON.stringify(EMPTY), from]);
  // a copy keeps its floor plan image (272)
  if (from) await adminPool.query(`INSERT INTO account_exhibition_underlays (exhibition_id, image, mime, width, height)
    SELECT $1, image, mime, width, height FROM account_exhibition_underlays WHERE exhibition_id = $2`, [x.id, from]);
  return res.status(201).json({ exhibition: x });
}

router.post('/', async (req, res) => {
  const name = title(req.body.title);
  if (!name) return fail(res, 422, 'an exhibition needs a name');
  return create(req, res, name);
});


/** the owner's or an editor's (271): the plan with `role` */
const mine = async (req, cols = `x.id::text AS id, x.title, x.work_count, x.visibility, x.share_code, x.created_at, x.updated_at, x.plan, x.version`) => {
  if (!ID.test(req.params.id)) return null;
  const { rows: [x] } = await adminPool.query(`SELECT ${cols}, CASE WHEN x.owner_id = $2 THEN 'owner' ELSE 'editor' END AS role,
      CASE WHEN x.owner_id = $2 THEN x.edit_code END AS edit_code,
      (SELECT u.public_name FROM admin_users u WHERE u.id = x.owner_id) AS owner
    FROM account_exhibitions x WHERE x.id = $1
      AND (x.owner_id = $2 OR EXISTS (SELECT 1 FROM account_exhibition_editors e WHERE e.exhibition_id = x.id AND e.user_id = $2))
      AND EXISTS (SELECT 1 FROM admin_users u WHERE u.id = x.owner_id AND u.deleted_at IS NULL AND u.disabled_at IS NULL)`, [req.params.id, req.user.id]);
  return x ?? null;
};

router.get('/:id', async (req, res) => {
  const x = await mine(req);
  return x ? res.json({ exhibition: x }) : fail(res, 404, 'not_found');
});

router.post('/:id', async (req, res) => {
  const x = await mine(req, 'x.id::text AS id, x.title, x.version, x.updated_at');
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
  const { rows: [u] } = await adminPool.query(`UPDATE account_exhibitions SET title = $2,
      plan = coalesce($3::jsonb, plan), work_count = coalesce($4, work_count),
      version = version + CASE WHEN $3::jsonb IS NULL THEN 0 ELSE 1 END
    WHERE id = $1 RETURNING id::text AS id, title, version, updated_at, work_count`,
  [x.id, name, plan === null ? null : JSON.stringify(plan), works]);
  if (plan) live().replace(x.id, plan);   // others editing it live get this version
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
  const x = await mine(req);
  if (!x) return fail(res, 404, 'not_found');
  return create(req, res, title(`${x.title} (copy)`), JSON.stringify(x.plan), x.work_count, x.id);
});

router.post('/:id/delete', async (req, res) => {
  if (ID.test(req.params.id)) {
    const { rowCount } = await adminPool.query('DELETE FROM account_exhibitions WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
    if (rowCount) await live().close(req.params.id, { discard: true });
  }
  res.status(204).end();
});

// ---- the floor plan image to trace over (272) -------------------------------------------------------------------
const UNDERLAY_PX = 2400;
router.post('/:id/underlay', async (req, res) => {
  const x = await mine(req, 'x.id::text AS id');
  if (!x) return fail(res, 404, 'not_found');
  const raw = String(req.body.image ?? '');
  if (!raw) {
    await adminPool.query('DELETE FROM account_exhibition_underlays WHERE exhibition_id = $1', [x.id]);
    return res.status(204).end();
  }
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!m) return fail(res, 422, 'a floor plan image is a PNG, JPEG or WebP picture');
  let out;
  try {
    // re-encoded, never kept as sent: at most 2400 px on its longer side, turned upright by its EXIF orientation
    out = await sharp(Buffer.from(m[2], 'base64'), { limitInputPixels: 80e6 }).rotate()
      .resize({ width: UNDERLAY_PX, height: UNDERLAY_PX, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
  } catch { return fail(res, 422, 'this picture could not be read'); }
  if (out.data.length > 4 * 1024 * 1024) return fail(res, 422, 'this picture is too large');
  await adminPool.query(`INSERT INTO account_exhibition_underlays (exhibition_id, image, mime, width, height) VALUES ($1, $2, 'image/webp', $3, $4)
    ON CONFLICT (exhibition_id) DO UPDATE SET image = EXCLUDED.image, mime = EXCLUDED.mime, width = EXCLUDED.width, height = EXCLUDED.height, updated_at = now()`,
  [x.id, out.data, out.info.width, out.info.height]);
  res.json({ underlay: { v: crypto.randomBytes(6).toString('base64url'), width: out.info.width, height: out.info.height } });
});
router.get('/:id/underlay', async (req, res) => {
  const x = await mine(req, 'x.id::text AS id');
  if (!x) return fail(res, 404, 'not_found');
  const { rows: [u] } = await adminPool.query('SELECT image, mime FROM account_exhibition_underlays WHERE exhibition_id = $1', [x.id]);
  if (!u) return fail(res, 404, 'not_found');
  res.set('Cache-Control', 'private, max-age=86400').type(u.mime).send(u.image);
});

// ---- editing together (271) -----------------------------------------------------------------------------------
const newEditCode = () => crypto.randomBytes(12).toString('base64url');   // 16 characters, 96 bits

router.post('/:id/invite', async (req, res) => {
  if (!ID.test(req.params.id)) return fail(res, 404, 'not_found');
  const on = String(req.body.on ?? '1') === '1';
  const { rows: [x] } = await adminPool.query('UPDATE account_exhibitions SET edit_code = $3 WHERE id = $1 AND owner_id = $2 RETURNING edit_code',
    [req.params.id, req.user.id, on ? newEditCode() : null]);
  return x ? res.json(x) : fail(res, 404, 'not_found');
});

router.get('/:id/editors', async (req, res) => {
  const x = await mine(req, 'x.id::text AS id');
  if (!x) return fail(res, 404, 'not_found');
  const { rows } = await adminPool.query(`SELECT u.id::text AS id, coalesce(u.public_name, 'Someone') AS name, e.added_at
    FROM account_exhibition_editors e JOIN admin_users u ON u.id = e.user_id
    WHERE e.exhibition_id = $1 AND u.deleted_at IS NULL AND u.disabled_at IS NULL ORDER BY e.added_at`, [x.id]);
  res.json({ owner: x.owner, editors: rows });
});

router.post('/:id/editors/:uid/remove', async (req, res) => {
  if (!ID.test(req.params.id) || !ID.test(req.params.uid)) return fail(res, 404, 'not_found');
  const { rowCount } = await adminPool.query(`DELETE FROM account_exhibition_editors e USING account_exhibitions x
    WHERE e.exhibition_id = x.id AND x.id = $1 AND x.owner_id = $2 AND e.user_id = $3`, [req.params.id, req.user.id, req.params.uid]);
  if (rowCount) await live().close(req.params.id);   // everyone reconnects; the one removed can't any more
  res.status(204).end();
});

router.post('/:id/leave', async (req, res) => {
  if (ID.test(req.params.id)) await adminPool.query('DELETE FROM account_exhibition_editors WHERE exhibition_id = $1 AND user_id = $2', [req.params.id, req.user.id]);
  res.status(204).end();
});

// ---- shared ones: anyone with the link, no login ----------------------------------------------------------------
const CODE = /^[A-Za-z0-9_-]{12}$/;
shared.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const ALIVE = `EXISTS (SELECT 1 FROM admin_users u WHERE u.id = x.owner_id AND u.deleted_at IS NULL AND u.disabled_at IS NULL)`;
const OWNER = `(SELECT u.public_name FROM admin_users u WHERE u.id = x.owner_id)`;

shared.get('/', async (req, res) => {
  const { rows } = await adminPool.query(`SELECT x.title, ${OWNER} AS owner, x.work_count, x.updated_at, x.share_code, ${OUTLINE}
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

// an invitation to edit: what it is, then joining (logged in)
const EDIT_CODE = /^[A-Za-z0-9_-]{16}$/;
const byEditCode = async (code, userId) => {
  if (!EDIT_CODE.test(code)) return null;
  const { rows: [x] } = await adminPool.query(`SELECT x.id::text AS id, x.title, ${OWNER} AS owner, x.work_count,
      CASE WHEN x.owner_id = $2 THEN 'owner' WHEN EXISTS (SELECT 1 FROM account_exhibition_editors e WHERE e.exhibition_id = x.id AND e.user_id = $2) THEN 'editor' END AS role
    FROM account_exhibitions x WHERE x.edit_code = $1 AND ${ALIVE}`, [code, userId]);
  return x ?? null;
};
shared.get('/join/:code', needLogin, async (req, res) => {
  const x = await byEditCode(req.params.code, req.user.id);
  if (!x) return fail(res, 404, 'not_found');
  res.json({ exhibition: { title: x.title, owner: x.owner, work_count: x.work_count, id: x.role ? x.id : undefined }, role: x.role });
});
shared.post('/join/:code', needLogin, async (req, res) => {
  const x = await byEditCode(req.params.code, req.user.id);
  if (!x) return fail(res, 404, 'not_found');
  if (!x.role) await adminPool.query('INSERT INTO account_exhibition_editors (exhibition_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [x.id, req.user.id]);
  res.json({ id: x.id });
});

shared.post('/:code/copy', needLogin, async (req, res) => {
  const x = await byCode(req.params.code, req.user.id);
  if (!x) return fail(res, 404, 'not_found');
  return create(req, res, title(`${x.title} (copy)`), JSON.stringify(x.plan), x.work_count, x.id);
});

module.exports = router;
module.exports.shared = shared;
module.exports.readPlan = readPlan;
