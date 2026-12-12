// Boards edited together (migration 269): the WebSocket /site/boards/live on the admin host, opened by the site's board
// page (frontend/src/views/boards.ts → piogino-board's live link). The rooms, the order of changes and saving are
// piogino-board's server module (./board-live.js — a copy of /var/www/piogino-shared/board/server/board-live.js; keep
// it equal); here: who may connect and where boards are kept.
//   ?board=<id>    the owner or an editor (269), logged in: changes
//   ?code=<share>  anyone with a shared board's link: looks, live (no login needed)
// Only from the site's own pages (Origin = config.corsOrigin; the admin host's own for local tests) — another site could
// otherwise open the socket with the visitor's cookie. Saves bump the version like the site's own saving does; a site
// window still saving over HTTP then meets a 409 and is asked, as before.
const config = require('../config');
const { adminPool } = require('../db');
const { userFromRequest, adminOrigin } = require('./auth');
const { createBoardLive } = require('./board-live');

const ALIVE = `EXISTS (SELECT 1 FROM admin_users u WHERE u.id = b.owner_id AND u.deleted_at IS NULL AND u.disabled_at IS NULL)`;

const live = createBoardLive({
  load: async (id) => {
    const { rows: [b] } = await adminPool.query('SELECT doc FROM account_boards WHERE id = $1', [id]);
    return b ? b.doc : null;
  },
  save: async (id, doc) => {
    await adminPool.query(`UPDATE account_boards SET doc = $2::jsonb, node_count = jsonb_array_length($2::jsonb -> 'nodes'),
      version = version + 1 WHERE id = $1`, [id, JSON.stringify(doc)]);
  },
});

/** the owner's or an editor's board: 'owner' | 'editor' | null */
async function roleOf(boardId, userId) {
  const { rows: [r] } = await adminPool.query(`SELECT CASE WHEN b.owner_id = $2 THEN 'owner'
      WHEN EXISTS (SELECT 1 FROM account_board_editors e WHERE e.board_id = b.id AND e.user_id = $2) THEN 'editor' END AS role
    FROM account_boards b WHERE b.id = $1 AND ${ALIVE}`, [boardId, userId]);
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
  const board = url.searchParams.get('board');
  const code = url.searchParams.get('code');
  if (board && /^\d{1,18}$/.test(board)) {
    if (!me) return reject(socket, 401, 'Unauthorized');
    if (!(await roleOf(board, me.id))) return reject(socket, 404, 'Not Found');
    return live.handleUpgrade(req, socket, head, { boardId: board, canEdit: true, name, userKey: `u${me.id}` });
  }
  if (code && /^[A-Za-z0-9_-]{12}$/.test(code)) {
    const { rows: [b] } = await adminPool.query(`SELECT b.id::text AS id FROM account_boards b
      WHERE b.share_code = $1 AND b.visibility <> 'private' AND ${ALIVE}`, [code]);
    if (!b) return reject(socket, 404, 'Not Found');
    return live.handleUpgrade(req, socket, head, { boardId: b.id, canEdit: false, name, userKey: me ? `u${me.id}` : null });
  }
  return reject(socket, 400, 'Bad Request');
}

module.exports = { upgrade, roleOf, live };
