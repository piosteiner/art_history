// An account's boards (migration 268, owner 2026-12-11). Mounted under /site/boards by routes/site-account.js — the
// site's origin only, form posts, the session's account in every query; `shared` under /site/shared/boards (no login).
//   GET  /site/boards                     {boards: [{id, title, node_count, visibility, share_code, created_at, updated_at}]}
//   POST /site/boards                     title → 201 {board}  (empty)
//   GET  /site/boards/:id                 {board: {…, doc, version}}
//   POST /site/boards/:id                 title and/or doc (JSON) + version → {board: {id, title, version, updated_at, node_count}};
//                                         409 {error: 'changed_elsewhere', board: {version, updated_at}} when version isn't the stored one
//   POST /site/boards/:id/share           visibility private | link | public → {visibility, share_code}
//   POST /site/boards/:id/copy            → 201 {board}  (a copy of one's own)
//   POST /site/boards/:id/delete          → 204
//   GET  /site/shared/boards              {boards: [public ones: {title, owner, node_count, updated_at, share_code}]}
//   GET  /site/shared/boards/:code        {board: {title, owner, doc, updated_at, mine}}  (link or public)
//   POST /site/shared/boards/:code/copy   (logged in) → 201 {board}
// The doc is the piogino-board's JSON ({v: 1, nodes, edges, viewport, grid}); what is checked here is what could harm
// another viewer of a shared board: addresses (only http(s) or the site's own paths — no javascript:, no data:) and size.
const crypto = require('crypto');
const express = require('express');
const { adminPool } = require('../../db');
const { fail, needLogin, ID } = require('../site-http');

const router = express.Router();
const shared = express.Router();
const MAX_BOARDS = 200;
const MAX_NODES = 3000;
const MAX_EDGES = 6000;
const MAX_DOC = 1500000;   // characters of JSON (the form parser takes 2 MB)
const NODE_TYPES = new Set(['entry', 'text', 'note', 'shape', 'image', 'frame', 'timeline']);
const newCode = () => crypto.randomBytes(9).toString('base64url');   // 12 characters, 72 bits: not guessed
const title = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
const LIST = `id::text AS id, title, node_count, visibility, share_code, created_at, updated_at`;

/** An address a board may show or link: http(s) anywhere, or a path of the site itself. */
const safeUrl = (u) => u === undefined || u === null || u === '' || (typeof u === 'string' && u.length <= 4000 && (/^https?:\/\/[^\s]+$/i.test(u) || /^\/(?!\/)[^\s]*$/.test(u)));
const finite = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e7;

/** The doc as text → the doc, or the reason it is refused. */
function readDoc(text) {
  if (typeof text !== 'string' || text.length > MAX_DOC) return { error: 'this board is too large to save' };
  let d;
  try { d = JSON.parse(text); } catch { return { error: 'not a board' }; }
  if (!d || typeof d !== 'object' || d.v !== 1 || !Array.isArray(d.nodes) || !Array.isArray(d.edges)) return { error: 'not a board' };
  if (d.nodes.length > MAX_NODES || d.edges.length > MAX_EDGES) return { error: `a board holds at most ${MAX_NODES} elements and ${MAX_EDGES} lines` };
  const ids = new Set();
  for (const n of d.nodes) {
    if (!n || typeof n.id !== 'string' || n.id.length > 64 || !NODE_TYPES.has(n.type) || !n.position || !finite(n.position.x) || !finite(n.position.y)
      || typeof n.data !== 'object' || n.data === null) return { error: 'not a board' };
    if (n.type === 'image' && !safeUrl(n.data.src)) return { error: 'a picture\'s address must begin with https://' };
    if (n.type === 'timeline' && (!finite(n.data.from) || !finite(n.data.to) || (n.data.lanes !== undefined && !Array.isArray(n.data.lanes)))) return { error: 'not a board' };
    if (n.type === 'entry' && (typeof n.data.entry !== 'object' || n.data.entry === null || !safeUrl(n.data.entry.url) || !safeUrl(n.data.entry.image))) return { error: 'not a board' };
    ids.add(n.id);
  }
  for (const e of d.edges) {
    if (!e || typeof e.id !== 'string' || e.id.length > 64 || !ids.has(e.source) || !ids.has(e.target)) return { error: 'not a board' };
  }
  return { doc: d };
}

// ---- the account's own ----------------------------------------------------------------------------------------
router.use((req, res, next) => (req.user ? (res.set('Cache-Control', 'no-store'), next()) : fail(res, 401, 'not_logged_in')));

router.get('/', async (req, res) => {
  const { rows } = await adminPool.query(`SELECT ${LIST} FROM account_boards WHERE owner_id = $1 ORDER BY updated_at DESC, id DESC`, [req.user.id]);
  res.json({ boards: rows });
});

async function create(req, res, name, doc = null, from = null) {
  const { rows: [{ n }] } = await adminPool.query('SELECT count(*)::int AS n FROM account_boards WHERE owner_id = $1', [req.user.id]);
  if (n >= MAX_BOARDS) return fail(res, 422, `at most ${MAX_BOARDS} boards`);
  const { rows: [b] } = await adminPool.query(`INSERT INTO account_boards (owner_id, title, doc, node_count, copied_from)
    VALUES ($1, $2, coalesce($3::jsonb, '{"v": 1, "nodes": [], "edges": []}'), coalesce(jsonb_array_length($3::jsonb -> 'nodes'), 0), $4)
    RETURNING ${LIST}, doc, version`, [req.user.id, name, doc, from]);
  return res.status(201).json({ board: b });
}

router.post('/', async (req, res) => {
  const name = title(req.body.title);
  if (!name) return fail(res, 422, 'a board needs a name');
  return create(req, res, name);
});

const own = async (req, cols = `${LIST}, doc, version`) => {
  if (!ID.test(req.params.id)) return null;
  const { rows: [b] } = await adminPool.query(`SELECT ${cols} FROM account_boards WHERE id = $1 AND owner_id = $2`, [req.params.id, req.user.id]);
  return b ?? null;
};

router.get('/:id', async (req, res) => {
  const b = await own(req);
  return b ? res.json({ board: b }) : fail(res, 404, 'not_found');
});

router.post('/:id', async (req, res) => {
  const b = await own(req, `${LIST}, version`);
  if (!b) return fail(res, 404, 'not_found');
  const name = req.body.title === undefined ? b.title : title(req.body.title);
  if (!name) return fail(res, 422, 'a board needs a name');
  let doc = null;
  if (req.body.doc !== undefined) {
    const r = readDoc(req.body.doc);
    if (r.error) return fail(res, 422, r.error);
    doc = r.doc;
    // the version the window started from: another window (or tab) may have saved meanwhile
    if (String(req.body.version ?? '') !== String(b.version)) {
      return res.status(409).json({ error: 'changed_elsewhere', board: { version: b.version, updated_at: b.updated_at } });
    }
  }
  const { rows: [u] } = await adminPool.query(`UPDATE account_boards SET title = $3,
      doc = coalesce($4::jsonb, doc), node_count = coalesce(jsonb_array_length($4::jsonb -> 'nodes'), node_count),
      version = version + CASE WHEN $4::jsonb IS NULL THEN 0 ELSE 1 END
    WHERE id = $1 AND owner_id = $2 RETURNING id::text AS id, title, version, updated_at, node_count`,
  [b.id, req.user.id, name, doc === null ? null : JSON.stringify(doc)]);
  res.json({ board: u });
});

router.post('/:id/share', async (req, res) => {
  const visibility = String(req.body.visibility ?? '');
  if (!['private', 'link', 'public'].includes(visibility)) return fail(res, 422, 'visibility is private, link or public');
  if (!ID.test(req.params.id)) return fail(res, 404, 'not_found');
  // private ends the link for good (as with sets): sharing again makes a new one
  const { rows: [b] } = await adminPool.query(`UPDATE account_boards SET visibility = $3,
      share_code = CASE WHEN $3 = 'private' THEN NULL ELSE coalesce(share_code, $4) END
    WHERE id = $1 AND owner_id = $2 RETURNING visibility, share_code`, [req.params.id, req.user.id, visibility, newCode()]);
  return b ? res.json(b) : fail(res, 404, 'not_found');
});

router.post('/:id/copy', async (req, res) => {
  const b = await own(req);
  if (!b) return fail(res, 404, 'not_found');
  return create(req, res, title(`${b.title} (copy)`), JSON.stringify(b.doc), b.id);
});

router.post('/:id/delete', async (req, res) => {
  if (ID.test(req.params.id)) await adminPool.query('DELETE FROM account_boards WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
  res.status(204).end();
});

// ---- shared ones: anyone with the link, no login ----------------------------------------------------------------
const CODE = /^[A-Za-z0-9_-]{12}$/;
shared.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
// owners whose account is gone or disabled: their boards are no longer shown
const ALIVE = `EXISTS (SELECT 1 FROM admin_users u WHERE u.id = b.owner_id AND u.deleted_at IS NULL AND u.disabled_at IS NULL)`;
const OWNER = `(SELECT u.public_name FROM admin_users u WHERE u.id = b.owner_id)`;

shared.get('/', async (req, res) => {
  const { rows } = await adminPool.query(`SELECT b.title, ${OWNER} AS owner, b.node_count, b.updated_at, b.share_code
    FROM account_boards b WHERE b.visibility = 'public' AND ${ALIVE} ORDER BY b.updated_at DESC LIMIT 200`);
  res.json({ boards: rows });
});

const byCode = async (code, viewer) => {
  if (!CODE.test(code)) return null;
  const { rows: [b] } = await adminPool.query(`SELECT b.id::text AS id, b.title, ${OWNER} AS owner, b.doc, b.node_count, b.updated_at,
      coalesce(b.owner_id = $2, false) AS mine FROM account_boards b WHERE b.share_code = $1 AND b.visibility <> 'private' AND ${ALIVE}`, [code, viewer]);
  return b ?? null;
};

shared.get('/:code', async (req, res) => {
  const b = await byCode(req.params.code, req.user ? req.user.id : null);
  if (!b) return fail(res, 404, 'not_found');
  const { id, ...rest } = b;
  res.json({ board: { ...rest, id: b.mine ? id : undefined } });   // the board's own id only for its owner
});

shared.post('/:code/copy', needLogin, async (req, res) => {
  const b = await byCode(req.params.code, req.user.id);
  if (!b) return fail(res, 404, 'not_found');
  return create(req, res, title(`${b.title} (copy)`), JSON.stringify(b.doc), b.id);
});

module.exports = router;
module.exports.shared = shared;
module.exports.readDoc = readDoc;
