// The numbers in the side menu (html.js): Quality errors, open cases, source notes waiting for "Proofread — publish",
// new feedback — and their sum, the Inbox (routes/inbox.js). Pages are drawn without a query of their own for them:
// kept here, refreshed every minute (the feedback count every 30 s by feedback-count.js), and before the first page
// drawn after any change (fresh(): a POST marks them stale — Mark as OK, a case opened or closed, notes released).
const { adminPool } = require('../db');
const feedback = require('./feedback-count');

let n = { errors: 0, cases: 0, notes: 0 };
async function refresh() {
  try {
    const { rows } = await adminPool.query(`SELECT
      (SELECT count(*)::int FROM quality_issues q
        WHERE q.severity = 'error'
          AND NOT EXISTS (SELECT 1 FROM quality_acks a WHERE a.check_id = q.check_id AND a.issue_key = q.issue_key)
          AND NOT EXISTS (SELECT 1 FROM open_cases oc WHERE oc.check_id = q.check_id AND oc.issue_key = q.issue_key AND oc.closed_at IS NULL)) AS errors,
      (SELECT count(*)::int FROM open_cases WHERE closed_at IS NULL) AS cases,
      (SELECT count(*)::int FROM source_notes WHERE released_at IS NULL) AS notes`);
    n = rows[0];
  } catch { /* the database away a moment: the last numbers stand */ }
}
refresh();
setInterval(refresh, 60000).unref();

// middleware: a change (any POST) marks the numbers stale; the next page asked for waits for one refresh
let stale = false;
function fresh(req, res, next) {
  if (req.method === 'POST') { res.on('finish', () => { stale = true; }); return next(); }
  if (!stale || req.method !== 'GET') return next();
  stale = false;
  return refresh().then(() => next(), next);
}

const counts = () => ({ ...n, feedback: feedback.newCount(), inbox: n.errors + n.cases + n.notes + feedback.newCount() });

module.exports = { counts, refresh, fresh };
