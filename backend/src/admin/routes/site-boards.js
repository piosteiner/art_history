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
// Editing together (269): the owner opens an invitation (edit_code); whoever accepts it is an editor — opens, saves and
// renames the board (live through src/admin/boards-live.js); sharing, the invitation, editors and deleting stay the owner's.
//   GET  /site/boards                     + {editing: [boards others invited me to: …, owner]}
//   GET  /site/boards/:id                 {board: {…, role: owner | editor, edit_code (owner)}}
//   POST /site/boards/:id/invite          on=1 → a new invitation {edit_code}; on=0 → none
//   GET  /site/boards/:id/editors         {owner, editors: [{id, name}]}  (owner and editors)
//   POST /site/boards/:id/editors/:uid/remove  (owner) → 204;  POST /site/boards/:id/leave (editor) → 204
//   GET  /site/shared/boards/join/:code   (logged in) {board: {title, owner, node_count}, role: owner | editor | null}
//   POST /site/shared/boards/join/:code   (logged in) → {id}  (now an editor)
// The doc is the piogino-board's JSON ({v: 1, nodes, edges, viewport, grid}); what is checked here is what could harm
// another viewer of a shared board: addresses (only http(s) or the site's own paths — no javascript:, no data:) and size.
const crypto = require('crypto');
const express = require('express');
const { adminPool } = require('../../db');
const { fail, needLogin, ID } = require('../site-http');
const { live } = require('../boards-live');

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
  const { rows: editing } = await adminPool.query(`SELECT b.id::text AS id, b.title, b.node_count, b.updated_at,
      (SELECT u.public_name FROM admin_users u WHERE u.id = b.owner_id) AS owner
    FROM account_boards b JOIN account_board_editors e ON e.board_id = b.id AND e.user_id = $1
    WHERE EXISTS (SELECT 1 FROM admin_users u WHERE u.id = b.owner_id AND u.deleted_at IS NULL AND u.disabled_at IS NULL)
    ORDER BY b.updated_at DESC, b.id DESC`, [req.user.id]);
  res.json({ boards: rows, editing });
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
/** the owner's or an editor's (269): the board with `role` */
const mine = async (req, cols = `${LIST}, doc, version`) => {
  if (!ID.test(req.params.id)) return null;
  const { rows: [b] } = await adminPool.query(`SELECT ${cols}, CASE WHEN b.owner_id = $2 THEN 'owner' ELSE 'editor' END AS role,
      CASE WHEN b.owner_id = $2 THEN b.edit_code END AS edit_code,
      (SELECT u.public_name FROM admin_users u WHERE u.id = b.owner_id) AS owner
    FROM account_boards b WHERE b.id = $1 AND (b.owner_id = $2 OR EXISTS (SELECT 1 FROM account_board_editors e WHERE e.board_id = b.id AND e.user_id = $2))
      AND EXISTS (SELECT 1 FROM admin_users u WHERE u.id = b.owner_id AND u.deleted_at IS NULL AND u.disabled_at IS NULL)`, [req.params.id, req.user.id]);
  return b ?? null;
};

router.get('/:id', async (req, res) => {
  const b = await mine(req);
  return b ? res.json({ board: b }) : fail(res, 404, 'not_found');
});

router.post('/:id', async (req, res) => {
  const b = await mine(req, `b.id::text AS id, b.title, b.version`);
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
  const { rows: [u] } = await adminPool.query(`UPDATE account_boards SET title = $2,
      doc = coalesce($3::jsonb, doc), node_count = coalesce(jsonb_array_length($3::jsonb -> 'nodes'), node_count),
      version = version + CASE WHEN $3::jsonb IS NULL THEN 0 ELSE 1 END
    WHERE id = $1 RETURNING id::text AS id, title, version, updated_at, node_count`,
  [b.id, name, doc === null ? null : JSON.stringify(doc)]);
  if (doc) live.replace(b.id, doc);   // others editing it live get this version, their unsent changes on top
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
  const b = await mine(req);
  if (!b) return fail(res, 404, 'not_found');
  return create(req, res, title(`${b.title} (copy)`), JSON.stringify(b.doc), b.id);
});

router.post('/:id/delete', async (req, res) => {
  if (ID.test(req.params.id)) {
    const { rowCount } = await adminPool.query('DELETE FROM account_boards WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
    if (rowCount) await live.close(req.params.id, { discard: true });
  }
  res.status(204).end();
});

// ---- editing together (269) -----------------------------------------------------------------------------------
const newEditCode = () => crypto.randomBytes(12).toString('base64url');   // 16 characters, 96 bits

router.post('/:id/invite', async (req, res) => {
  if (!ID.test(req.params.id)) return fail(res, 404, 'not_found');
  const on = String(req.body.on ?? '1') === '1';
  const { rows: [b] } = await adminPool.query(`UPDATE account_boards SET edit_code = $3 WHERE id = $1 AND owner_id = $2 RETURNING edit_code`,
    [req.params.id, req.user.id, on ? newEditCode() : null]);
  return b ? res.json(b) : fail(res, 404, 'not_found');
});

router.get('/:id/editors', async (req, res) => {
  const b = await mine(req, 'b.id::text AS id');
  if (!b) return fail(res, 404, 'not_found');
  const { rows } = await adminPool.query(`SELECT u.id::text AS id, coalesce(u.public_name, 'Someone') AS name, e.added_at
    FROM account_board_editors e JOIN admin_users u ON u.id = e.user_id
    WHERE e.board_id = $1 AND u.deleted_at IS NULL AND u.disabled_at IS NULL ORDER BY e.added_at`, [b.id]);
  res.json({ owner: b.owner, editors: rows });
});

router.post('/:id/editors/:uid/remove', async (req, res) => {
  if (!ID.test(req.params.id) || !ID.test(req.params.uid)) return fail(res, 404, 'not_found');
  const { rowCount } = await adminPool.query(`DELETE FROM account_board_editors e USING account_boards b
    WHERE e.board_id = b.id AND b.id = $1 AND b.owner_id = $2 AND e.user_id = $3`, [req.params.id, req.user.id, req.params.uid]);
  if (rowCount) await live.close(req.params.id);   // everyone reconnects; the one removed can't any more
  res.status(204).end();
});

router.post('/:id/leave', async (req, res) => {
  if (ID.test(req.params.id)) await adminPool.query('DELETE FROM account_board_editors WHERE board_id = $1 AND user_id = $2', [req.params.id, req.user.id]);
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

// an invitation to edit: what it is, then joining (logged in)
const EDIT_CODE = /^[A-Za-z0-9_-]{16}$/;
const byEditCode = async (code, userId) => {
  if (!EDIT_CODE.test(code)) return null;
  const { rows: [b] } = await adminPool.query(`SELECT b.id::text AS id, b.title, ${OWNER} AS owner, b.node_count,
      CASE WHEN b.owner_id = $2 THEN 'owner' WHEN EXISTS (SELECT 1 FROM account_board_editors e WHERE e.board_id = b.id AND e.user_id = $2) THEN 'editor' END AS role
    FROM account_boards b WHERE b.edit_code = $1 AND ${ALIVE}`, [code, userId]);
  return b ?? null;
};
shared.get('/join/:code', needLogin, async (req, res) => {
  const b = await byEditCode(req.params.code, req.user.id);
  if (!b) return fail(res, 404, 'not_found');
  res.json({ board: { title: b.title, owner: b.owner, node_count: b.node_count, id: b.role ? b.id : undefined }, role: b.role });
});
shared.post('/join/:code', needLogin, async (req, res) => {
  const b = await byEditCode(req.params.code, req.user.id);
  if (!b) return fail(res, 404, 'not_found');
  if (!b.role) await adminPool.query('INSERT INTO account_board_editors (board_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [b.id, req.user.id]);
  res.json({ id: b.id });
});

shared.post('/:code/copy', needLogin, async (req, res) => {
  const b = await byCode(req.params.code, req.user.id);
  if (!b) return fail(res, 404, 'not_found');
  return create(req, res, title(`${b.title} (copy)`), JSON.stringify(b.doc), b.id);
});

module.exports = router;
module.exports.shared = shared;
module.exports.readDoc = readDoc;
