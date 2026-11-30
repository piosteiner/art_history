// GET /v1/family/<people|artists>/:slug?up=2&down=2
//
// The family tree around one person or artist (migration 261): who is in it — family_tree(), ancestors `up`
// generations, descendants `down`, their spouses and the centre's siblings — and every family link between them,
// with the kind of tie (kinship_kinds). `more_up` / `more_down` mark the edge of the tree: someone whose recorded
// parents or children are not shown yet (the site offers to open those branches); `parents` = how many parents are
// recorded at all (the site marks a gap where there are none).
const express = require('express');
const { apiPool } = require('../db');
const { notFound, intParam } = require('../http');
const { ENTITIES } = require('./entities');

const MAX_PEOPLE = 400;
const FAMILY_TYPES = ['child_of', 'married_to', 'sibling_of', 'relative_of'];
const router = express.Router();

router.get('/:plural/:slug', async (req, res) => {
  const e = ENTITIES[req.params.plural];
  if (!e || !['person', 'artist'].includes(e.type)) throw notFound();
  const up = intParam(req.query, 'up', { min: 0, max: 8, fallback: 2 });
  const down = intParam(req.query, 'down', { min: 0, max: 8, fallback: 2 });
  const key = /^\d+$/.test(req.params.slug) ? 'public_id' : 'slug';   // by number too (085)
  const found = await apiPool.query(`SELECT id, slug FROM ${e.table} WHERE ${key} = $1`, [req.params.slug]);
  if (!found.rows.length) throw notFound(`no ${e.type} "${req.params.slug}"`);

  const { rows: [tree] } = await apiPool.query(`
    WITH members AS (
      SELECT f.entity_type AS type, f.entity_id AS id, f.generation FROM family_tree($1, $2, $3, $4) f
      ORDER BY abs(f.generation), f.generation LIMIT ${MAX_PEOPLE}
    ),
    links AS (
      SELECT r.* FROM relationships r
      WHERE r.relationship_type = ANY ($5)
        AND (r.subject_type, r.subject_id) IN (SELECT type, id FROM members)
        AND (r.object_type, r.object_id) IN (SELECT type, id FROM members)
    )
    SELECT
      (SELECT jsonb_agg(jsonb_build_object(
                'id', ei.type || '/' || ei.slug, 'type', ei.type, 'slug', ei.slug, 'public_id', ei.public_id,
                'name', ei.name, 'generation', m.generation,
                'born', coalesce(pe.birth_label, ar.birth_label), 'died', coalesce(pe.death_label, ar.death_label),
                'active', coalesce(pe.active_label, ar.active_label),
                'parents', (SELECT count(*) FROM relationships r WHERE r.relationship_type = 'child_of'
                             AND (r.subject_type, r.subject_id) = (m.type, m.id)),
                'more_up', EXISTS (SELECT 1 FROM relationships r WHERE r.relationship_type = 'child_of'
                             AND (r.subject_type, r.subject_id) = (m.type, m.id)
                             AND (r.object_type, r.object_id) NOT IN (SELECT type, id FROM members)),
                'more_down', EXISTS (SELECT 1 FROM relationships r WHERE r.relationship_type = 'child_of'
                             AND (r.object_type, r.object_id) = (m.type, m.id)
                             AND (r.subject_type, r.subject_id) NOT IN (SELECT type, id FROM members)))
              ORDER BY m.generation, ei.sort_key COLLATE sort_natural)
         FROM members m JOIN entity_index ei ON (ei.type, ei.id) = (m.type, m.id)
         LEFT JOIN people pe ON m.type = 'person' AND pe.id = m.id
         LEFT JOIN artists ar ON m.type = 'artist' AND ar.id = m.id) AS people,
      (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id', l.id, 'type', l.relationship_type,
                'from', s.type || '/' || s.slug, 'to', o.type || '/' || o.slug,
                'kinship', CASE WHEN k.code IS NOT NULL THEN jsonb_build_object('code', k.code, 'tag', k.tag,
                             'label', k.label, 'inverse_label', k.inverse_label, 'description', k.description, 'line', k.line) END,
                'certainty', l.certainty, 'note', l.label, 'period', range_json(l.period, l.period_label),
                'ended_by', l.ended_by) ORDER BY l.relationship_type, lower(l.period) NULLS LAST), '[]')
         FROM links l
         JOIN entity_index s ON (s.type, s.id) = (l.subject_type, l.subject_id)
         JOIN entity_index o ON (o.type, o.id) = (l.object_type, l.object_id)
         LEFT JOIN kinship_kinds k ON (k.relationship_type, k.code) = (l.relationship_type, l.kinship)) AS links`,
  [e.type, found.rows[0].id, up, down, FAMILY_TYPES]);

  res.json({ root: `${e.type}/${found.rows[0].slug}`, up, down, people: tree.people ?? [], links: tree.links,
    truncated: (tree.people ?? []).length >= MAX_PEOPLE });
});

module.exports = router;
