// Lists filtered by relationships (migration 264, owner 2026-12-07):
//   GET /v1/relations/<plural>/options                       the relationships its entries have, each direction apart
//   GET /v1/relations/<plural>/options?rel=born_in[&inverse=1] the entries at the other end, with how many each finds —
//                                                             places also as what they lie within (Switzerland 117)
//   GET /v1/relations/<plural>?has=<cond>,<cond>&not=<cond>&match=all|any   the slugs of the entries that match
// A condition is <rel>:<plural>/<slug or number> — `born_in:places/switzerland`; `~` before the relationship reads it
// from the other end (`~student_of:artists/hodler` = Hodler's students), `*` is any relationship. `has`: every condition
// (match=all, the default) or any of them; `not`: none of them. A place stands for every place within it.
const express = require('express');
const { apiPool } = require('../db');
const { badRequest, notFound } = require('../http');
const cache = require('../cache');
const { ENTITIES } = require('./entities');

const router = express.Router();
const PLURAL = Object.fromEntries(Object.entries(ENTITIES).map(([k, v]) => [v.type, k]));
const MAX = 8;
const cached = cache.versioned(64);

const entityOf = (plural) => {
  const e = ENTITIES[plural];
  if (!e) throw notFound(`no list "${plural}"`);
  return e;
};

// "~student_of:artists/hodler" → { rel, inverse, plural, key }
function parseCondition(s) {
  const m = /^(~?)(\*|[a-z]+(?:_[a-z]+)*):([a-z-]+)\/([^/,]+)$/.exec(s.trim());
  if (!m || !ENTITIES[m[3]]) throw badRequest(`condition "${s}": <relationship>:<plural>/<slug> — born_in:places/switzerland, ~student_of:artists/<slug>, *:places/<slug>`);
  return { inverse: m[1] === '~', rel: m[2] === '*' ? null : m[2], plural: m[3], key: decodeURIComponent(m[4]) };
}
const conditionsOf = (query, name) => {
  const v = query[name];
  if (v == null || v === '') return [];
  if (typeof v !== 'string') throw badRequest(`${name}: conditions separated by commas`);
  return v.split(',').filter(Boolean).map(parseCondition);
};

// how a relationship reads from this side: born in / birthplace of; any relationship = connected to
const LABELS = `SELECT code, label, inverse_label, category, is_symmetric FROM relationship_types`;
const reads = (t, rel, inverse) => (!rel ? 'connected to' : !t ? rel.replace(/_/g, ' ') : inverse && !t.is_symmetric ? t.inverse_label : t.label);

router.get('/:plural/options', async (req, res) => {
  const { type } = entityOf(req.params.plural);
  const rel = typeof req.query.rel === 'string' && req.query.rel ? req.query.rel : null;
  if (rel && rel !== '*' && !/^[a-z]+(_[a-z]+)*$/.test(rel)) throw badRequest('rel: a relationship type');
  const inverse = req.query.inverse === '1';
  const body = await cached(`${type}:${rel}:${inverse}`, async () => {
    const types = new Map((await apiPool.query(LABELS)).rows.map((t) => [t.code, t]));
    if (!rel) {
      // the relationships, most entries first (how many entries of this type have one)
      const { rows } = await apiPool.query(`
        SELECT o.rel, o.inverse, array_agg(DISTINCT o.target_type::text ORDER BY o.target_type::text) AS targets
        FROM relation_options($1) o GROUP BY o.rel, o.inverse`, [type]);
      const counts = (await apiPool.query(`
        SELECT g.relationship_type AS rel, false AS inverse, count(DISTINCT g.subject_id) AS n FROM graph_links g WHERE g.subject_type = $1 GROUP BY 1
        UNION ALL
        SELECT g.relationship_type, NOT rt.is_symmetric, count(DISTINCT g.object_id) FROM graph_links g
        JOIN relationship_types rt ON rt.code = g.relationship_type WHERE g.object_type = $1 GROUP BY 1, 2`, [type])).rows;
      const n = new Map();
      for (const c of counts) n.set(`${c.rel}:${c.inverse}`, (n.get(`${c.rel}:${c.inverse}`) ?? 0) + Number(c.n));
      return {
        data: rows.map((r) => {
          const t = types.get(r.rel);
          return { rel: r.rel, inverse: r.inverse, label: reads(t, r.rel, r.inverse), category: t?.category ?? null,
            targets: r.targets.map((x) => PLURAL[x]).filter(Boolean), n: n.get(`${r.rel}:${r.inverse}`) ?? 0 };
        }).filter((r) => r.targets.length).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)),
      };
    }
    // the entries at the other end of one relationship (any: of every relationship, merged), most found first
    const { rows } = await apiPool.query(`
      SELECT e.type::text AS type, e.slug, e.public_id, e.name, e.kind, max(o.n) AS n
      FROM relation_options($1) o JOIN entity_index e ON (e.type, e.id) = (o.target_type, o.target_id)
      WHERE ($2::text IS NULL OR (o.rel = $2 AND o.inverse = $3))
      GROUP BY e.type, e.slug, e.public_id, e.name, e.kind`, [type, rel === '*' ? null : rel, inverse]);
    return {
      rel: rel === '*' ? null : rel, inverse, label: reads(types.get(rel), rel === '*' ? null : rel, inverse),
      data: rows.map((r) => ({ type: r.type, plural: PLURAL[r.type], slug: r.slug, public_id: Number(r.public_id), name: r.name,
        kind: r.kind, n: Number(r.n) })).filter((r) => r.plural)
        .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
    };
  });
  res.type('json').send(body);
});

router.get('/:plural', async (req, res) => {
  const { type } = entityOf(req.params.plural);
  const has = conditionsOf(req.query, 'has');
  const not = conditionsOf(req.query, 'not');
  if (!has.length && !not.length) throw badRequest('has / not: at least one condition');
  if (has.length + not.length > MAX) throw badRequest(`at most ${MAX} conditions`);
  const match = req.query.match === 'any' ? 'any' : 'all';
  const all = [...has.map((c) => ({ ...c, not: false })), ...not.map((c) => ({ ...c, not: true }))];
  const types = new Map((await apiPool.query(LABELS)).rows.map((t) => [t.code, t]));
  const unknown = all.find((c) => c.rel && !types.has(c.rel));
  if (unknown) throw badRequest(`no relationship "${unknown.rel}"`);
  // the target entries: by slug, a slug it had before (041) or the public number
  const { rows: found } = await apiPool.query(`
    SELECT k.i, e.type::text AS type, e.id, e.slug, e.public_id, e.name
    FROM unnest($1::entity_type[], $2::text[]) WITH ORDINALITY k(t, s, i)
    CROSS JOIN LATERAL (SELECT x.* FROM entity_index x WHERE x.type = k.t
      AND (x.slug = k.s OR x.public_id = CASE WHEN k.s ~ '^\\d{1,15}$' THEN k.s::bigint END)  -- a CASE: AND does not guard the cast
      ORDER BY x.slug = k.s DESC LIMIT 1) e`,
  [all.map((c) => ENTITIES[c.plural].type), all.map((c) => c.key)]);
  const byIndex = new Map(found.map((f) => [Number(f.i) - 1, f]));
  const missing = all.find((c, i) => !byIndex.has(i));
  if (missing) throw notFound(`no entry ${missing.plural}/${missing.key}`);
  // one query: each condition's matches (relation_subjects), then all / any of `has`, none of `not`
  const { rows } = await apiPool.query(`
    WITH c AS (SELECT * FROM unnest($2::text[], $3::boolean[], $4::entity_type[], $5::bigint[], $6::boolean[]) WITH ORDINALITY
                 c(rel, inverse, target_type, target_id, excluded, i)),
    hits AS (SELECT c.i, c.excluded, s.id FROM c CROSS JOIN LATERAL relation_subjects($1, c.rel, c.inverse, c.target_type, c.target_id) s(id)),
    counts AS (SELECT i, count(DISTINCT id) AS n FROM hits GROUP BY i),
    chosen AS (
      SELECT id FROM hits WHERE NOT excluded GROUP BY id
      HAVING $7 = 'any' OR count(DISTINCT i) = (SELECT count(*) FROM c WHERE NOT excluded)
      UNION ALL
      -- only exclusions: everything of the type to start from
      SELECT id FROM entity_index WHERE type = $1 AND NOT EXISTS (SELECT 1 FROM c WHERE NOT excluded)
    )
    SELECT 'hit' AS kind, e.slug, NULL::bigint AS i, NULL::bigint AS n FROM chosen ch JOIN entity_index e ON (e.type, e.id) = ($1, ch.id)
    WHERE NOT EXISTS (SELECT 1 FROM hits h WHERE h.excluded AND h.id = ch.id)
    UNION ALL
    SELECT 'count', NULL, c.i, coalesce(n.n, 0) FROM c LEFT JOIN counts n USING (i)`,
  [type, all.map((c) => c.rel), all.map((c) => c.inverse), all.map((c, i) => byIndex.get(i).type), all.map((c, i) => byIndex.get(i).id),
    all.map((c) => c.not), match]);
  const n = new Map(rows.filter((r) => r.kind === 'count').map((r) => [Number(r.i) - 1, Number(r.n)]));
  const slugs = rows.filter((r) => r.kind === 'hit').map((r) => r.slug).sort();
  res.json({
    data: slugs,
    total: slugs.length,
    match,
    conditions: all.map((c, i) => {
      const t = byIndex.get(i);
      return { rel: c.rel, inverse: c.inverse, not: c.not, label: reads(types.get(c.rel), c.rel, c.inverse),
        target: { type: t.type, plural: PLURAL[t.type], slug: t.slug, public_id: Number(t.public_id), name: t.name }, n: n.get(i) ?? 0 };
    }),
  });
});

module.exports = router;
