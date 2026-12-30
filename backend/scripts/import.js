// Imports the git-tracked YAML in content/ into Postgres. Idempotent: re-running changes nothing
// unless a file changed (unchanged rows are not even touched, so updated_at stays meaningful).
// Runs as arthistory_admin, all in ONE transaction — any error and nothing is written.
//
//   npm run import                  # production DB
//   npm run import:dev              # arthistory_dev
//   npm run import -- --dry-run     # validate + report, then roll back
//   npm run import -- --verbose     # also name every entry inserted or updated
//   npm run import -- --dry-run --diff   # and show, field by field, what an update would change (from audit_log)
//   npm run import -- --prune       # also delete relationships (and images, provenance steps) of content entities that are no longer in the YAML
//
// Layout: content/<folder>/<slug>.yaml — one entity per file, the file name is its slug.
// Format and examples: content/README.md
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const { Client } = require('pg');
const config = require('../src/config');
const { parseFuzzyDate } = require('../src/fuzzy-date');
const { TYPES, REL_KEYS, toRow } = require('../src/content');
const { importCitations } = require('../src/citations-io');
const { saveExtras } = require('../src/admin/provenance');

const CONTENT_DIR = process.env.CONTENT_DIR || path.join(__dirname, '..', '..', 'content');
const DRY_RUN = process.argv.includes('--dry-run');
const PRUNE = process.argv.includes('--prune');
const VERBOSE = process.argv.includes('--verbose');  // also name every entry inserted or updated
const DIFF = process.argv.includes('--diff');  // with --dry-run: the changed fields of every updated row

// Collect every problem instead of stopping at the first one.
const errors = [];
const changed = []; // --verbose: "updated artists/…"
const fail = (file, msg) => errors.push(`${file}: ${msg}`);

function loadFiles() {
  const entities = [];
  for (const t of TYPES) {
    // patrons/ before migration 024 = people/ (their notes_md is now description_md)
    for (const folder of t.type === 'person' ? ['people', 'patrons'] : [t.folder]) {
    const dir = path.join(CONTENT_DIR, folder);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort()) {
      const file = `${folder}/${name}`;
      const slug = name.slice(0, -'.yaml'.length);
      let doc;
      try {
        // The 'core' schema (YAML 1.2) keeps 1853-03-30 a string instead of turning it into a JS Date.
        doc = YAML.parse(fs.readFileSync(path.join(dir, name), 'utf8'), { schema: 'core' });
      } catch (err) {
        fail(file, `YAML syntax: ${err.message}`);
        continue;
      }
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) { fail(file, 'must be a mapping'); continue; }
      if (folder === 'patrons' && doc.notes_md !== undefined && doc.description_md === undefined) { doc.description_md = doc.notes_md; delete doc.notes_md; }
      entities.push({ ...t, file, slug, doc });
    }
    }
  }
  return entities;
}

// YAML doc → row (shared with the admin panel: src/content.js), errors reported against the file.
function toRowOf(e) {
  const row = toRow(e.doc, e.fields);
  row.errors.forEach((msg) => fail(e.file, msg));
  if (e.doc.slug !== undefined && e.doc.slug !== e.slug) fail(e.file, `slug "${e.doc.slug}" differs from the file name`);
  return row;
}

async function main() {
  if (!fs.existsSync(CONTENT_DIR)) throw new Error(`content directory not found: ${CONTENT_DIR}`);
  const entities = loadFiles();
  for (const e of entities) Object.assign(e, toRowOf(e));

  const seen = new Set();
  for (const e of entities) {
    const key = `${e.type}/${e.slug}`;
    if (seen.has(key)) fail(e.file, 'duplicate slug');
    seen.add(key);
  }
  if (errors.length) return report();

  const client = new Client({ connectionString: config.db.adminUrl, application_name: 'arthistory-import' });
  await client.connect();
  const stats = {};
  const count = (what) => { stats[what] = (stats[what] || 0) + 1; };
  const ids = new Map(); // 'artist/vincent-van-gogh' → id

  // Resolve a slug to an id: imported in this run, or already in the database.
  async function idOf(type, slug) {
    const key = `${type}/${slug}`;
    if (!ids.has(key)) {
      const { rows } = await client.query('SELECT entity_id($1, $2) AS id', [type, slug]);
      if (rows[0].id !== null) ids.set(key, rows[0].id);
    }
    return ids.get(key) ?? null;
  }

  try {
    await client.query('BEGIN');
    // Recorded in audit_log.source for every row this transaction changes (migration 006).
    await client.query("SELECT set_config('arthistory.source', 'import', true)");

    // 1. Entities, in dependency order. A single statement per row:
    //    INSERT … ON CONFLICT (slug) DO UPDATE … WHERE <something changed> RETURNING (xmax = 0) AS inserted
    //    xmax = 0 means "this row version was freshly inserted" — a common Postgres idiom to tell insert from update.
    //    No row returned = identical row already existed = untouched.
    for (const e of entities) {
      for (const r of e.refs) {
        let id = null;
        if (r.slug !== null) {
          id = await idOf(r.type, r.slug);
          if (id === null) { fail(e.file, `unknown ${r.type} "${r.slug}"`); continue; }
        }
        e.cols[r.col] = ['$', id];
      }
      const names = Object.keys(e.cols);
      const values = [e.slug];
      const exprs = names.map((c) => { values.push(e.cols[c][1]); return e.cols[c][0].replace('$', () => `$${values.length}`); });
      // geography has no exact "=" operator, so compare those columns by their binary text form.
      const cmp = (prefix) => names.map((c) => (/^(location|area)$/.test(c) ? `${prefix}.${c}::text` : `${prefix}.${c}`)).join(', ');
      const sql = `
        INSERT INTO ${e.table} AS t (slug, ${names.join(', ')}) VALUES ($1, ${exprs.join(', ')})
        ON CONFLICT (slug) DO UPDATE SET ${names.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}
          WHERE (${cmp('t')}) IS DISTINCT FROM (${cmp('EXCLUDED')})
        RETURNING id, (xmax = 0) AS inserted`;
      try {
        await client.query('SAVEPOINT entity');
        const { rows } = await client.query(sql, values);
        await client.query('RELEASE SAVEPOINT entity');
        if (rows.length) {
          ids.set(`${e.type}/${e.slug}`, rows[0].id);
          count(`${e.folder} ${rows[0].inserted ? 'inserted' : 'updated'}`);
          if (VERBOSE) changed.push(`${rows[0].inserted ? 'inserted' : 'updated'} ${e.folder}/${e.slug}`);
        } else {
          await idOf(e.type, e.slug);
          count(`${e.folder} unchanged`);
        }
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT entity');
        fail(e.file, err.message);
      }
    }

    // 2. Same-table parents (Arles → Provence → France), now that every row exists.
    for (const e of entities.filter((x) => x.fields.parent)) {
      if (!ids.has(`${e.type}/${e.slug}`)) continue;
      const parentId = e.parent === null ? null : await idOf(e.type, e.parent);
      if (e.parent !== null && parentId === null) { fail(e.file, `unknown parent ${e.type} "${e.parent}"`); continue; }
      const { rowCount } = await client.query(
        `UPDATE ${e.table} SET parent_id = $2 WHERE id = $1 AND parent_id IS DISTINCT FROM $2`,
        [ids.get(`${e.type}/${e.slug}`), parentId]);
      if (rowCount) count('parents set');
    }

    // 3. Relationships, declared in the subject's file.
    const keep = new Set();
    const vocab = new Map((await client.query('SELECT code, is_symmetric FROM relationship_types')).rows.map((r) => [r.code, r]));
    for (const e of entities) {
      const subjectId = ids.get(`${e.type}/${e.slug}`);
      if (subjectId === undefined) continue;
      for (const [i, rel] of e.relationships.entries()) {
        const where = `relationships[${i}]`;
        if (!rel || typeof rel !== 'object') { fail(e.file, `${where}: must be a mapping`); continue; }
        const extra = Object.keys(rel).filter((k) => !REL_KEYS.has(k));
        if (extra.length) { fail(e.file, `${where}: unknown field(s) ${extra.join(', ')}`); continue; }
        if (!vocab.has(rel.type)) { fail(e.file, `${where}: unknown relationship type "${rel.type}"`); continue; }
        const m = /^([a-z]+)\/([a-z0-9-]+)$/.exec(rel.to || '');
        if (!m) { fail(e.file, `${where}: "to" must look like place/paris`); continue; }
        const [, objectType, objectSlug] = m;
        if (!TYPES.some((t) => t.type === objectType)) { fail(e.file, `${where}: unknown entity type "${objectType}"`); continue; }
        const objectId = await idOf(objectType, objectSlug);
        if (objectId === null) { fail(e.file, `${where}: ${rel.to} does not exist`); continue; }
        let period;
        try { period = parseFuzzyDate(rel.period, { openEnd: true }); } catch (err) { fail(e.file, `${where}: period: ${err.message}`); continue; }
        const metadata = { ...(rel.metadata || {}) };  // its sources are citations (050), added below

        const params = [e.type, subjectId, rel.type, objectType, objectId, period && period.range,
          rel.period_label ?? (period && period.label), rel.label ?? null, rel.certainty ?? 'attested',
          rel.notes_md ?? null, JSON.stringify(metadata), rel.kinship ?? null, rel.ended_by ?? null];
        try {
          await client.query('SAVEPOINT rel');
          // The unique key (subject, type, object, period) is the edge's identity; everything else is updatable.
          // Symmetric edges are flipped into canonical order by the BEFORE trigger, before the conflict check.
          const { rows } = await client.query(`
            INSERT INTO relationships AS r (subject_type, subject_id, relationship_type, object_type, object_id, period,
                                            period_label, label, certainty, notes_md, metadata, kinship, ended_by)
            VALUES ($1, $2, $3, $4, $5, $6::daterange, $7, $8, $9, $10, $11::jsonb, $12, $13)
            ON CONFLICT (subject_type, subject_id, relationship_type, object_type, object_id, period) DO UPDATE
              SET period_label = EXCLUDED.period_label, label = EXCLUDED.label, certainty = EXCLUDED.certainty,
                  notes_md = EXCLUDED.notes_md, metadata = EXCLUDED.metadata, kinship = EXCLUDED.kinship, ended_by = EXCLUDED.ended_by
              WHERE (r.period_label, r.label, r.certainty, r.notes_md, r.metadata, r.kinship, r.ended_by)
                    IS DISTINCT FROM (EXCLUDED.period_label, EXCLUDED.label, EXCLUDED.certainty, EXCLUDED.notes_md, EXCLUDED.metadata, EXCLUDED.kinship, EXCLUDED.ended_by)
            RETURNING id, (xmax = 0) AS inserted`, params);
          let relId = rows.length ? rows[0].id : null;
          if (rows.length) {
            keep.add(rows[0].id);
            count(`relationships ${rows[0].inserted ? 'inserted' : 'updated'}`);
          } else {
            // Unchanged: look the id up (either direction, in case the trigger flipped a symmetric edge).
            const found = await client.query(`
              SELECT id FROM relationships
              WHERE relationship_type = $3 AND period IS NOT DISTINCT FROM $6::daterange
                AND ((subject_type, subject_id, object_type, object_id) = ($1, $2, $4, $5)
                  OR (subject_type, subject_id, object_type, object_id) = ($4, $5, $1, $2))`, params.slice(0, 6));
            found.rows.forEach((r) => keep.add(r.id));
            relId = found.rows.length ? found.rows[0].id : null;
            count('relationships unchanged');
          }
          if (relId && rel.sources !== undefined) await importCitations(client, { relationship: relId }, rel.sources);
          // released only now: a failing lookup or citation rolls back to it too (released earlier, the rollback below
          // failed with "savepoint does not exist" and hid the real error)
          await client.query('RELEASE SAVEPOINT rel');
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT rel');
          fail(e.file, `${where} (${rel.type} → ${rel.to}): ${err.message}`);
        }
      }
    }

    // 3b. Images, for files that have an images: list. Identified by (entry, url) — the unique partial indexes of
    //     migration 017; ON CONFLICT names the index by its columns + predicate. The list order becomes position.
    for (const e of entities.filter((x) => x.images !== null)) {
      const entityId = ids.get(`${e.type}/${e.slug}`);
      if (entityId === undefined) continue;
      if (!e.imageFk) { fail(e.file, `images: ${e.folder} have no images`); continue; }
      const fk = e.imageFk;
      for (const [i, img] of e.images.entries()) {
        const params = [entityId, i, img.url, img.source_url ?? null, img.license ?? null, img.credit ?? null, img.caption ?? null];
        try {
          await client.query('SAVEPOINT img');
          const { rows } = await client.query(`
            INSERT INTO images AS x (${fk}, position, url, source_url, license, credit, caption) VALUES ($1, $2, $3, $4, $5, $6, $7)
            ON CONFLICT (${fk}, url) WHERE ${fk} IS NOT NULL DO UPDATE
              SET position = EXCLUDED.position, source_url = EXCLUDED.source_url, license = EXCLUDED.license,
                  credit = EXCLUDED.credit, caption = EXCLUDED.caption
              WHERE (x.position, x.source_url, x.license, x.credit, x.caption)
                    IS DISTINCT FROM (EXCLUDED.position, EXCLUDED.source_url, EXCLUDED.license, EXCLUDED.credit, EXCLUDED.caption)
            RETURNING (xmax = 0) AS inserted`, params);
          await client.query('RELEASE SAVEPOINT img');
          count(`images ${!rows.length ? 'unchanged' : rows[0].inserted ? 'inserted' : 'updated'}`);
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT img');
          fail(e.file, `images[${i}]: ${err.message}`);
        }
      }
      if (PRUNE) {
        const { rowCount } = await client.query(`DELETE FROM images WHERE ${fk} = $1 AND url <> ALL ($2::text[])`,
          [entityId, e.images.map((img) => img.url)]);
        if (rowCount) stats['images pruned'] = (stats['images pruned'] || 0) + rowCount;
      }
    }

    // 3c. Provenance (migration 031), for artwork files with a provenance: list. A step is identified by its
    //     position in the chain; a changed step is updated in place (only when something differs, so an unchanged
    //     import writes nothing to the history).
    const PROV_COLS = ['owner_artist_id', 'owner_person_id', 'owner_institution_id', 'owner_place_id', 'owner_label',
      'acquired', 'acquired_label', 'ended', 'ended_label', 'method', 'direct', 'location_id', 'label', 'certainty', 'notes_md', 'metadata',
      'role', 'price', 'price_currency', 'price_note', 'not_sold', 'exchanged_for_artwork_id', 'exchanged_for_text',
      'check_after'];
    const PROV_CASTS = { acquired: '::daterange', ended: '::daterange', method: '::acquisition_method', certainty: '::certainty', metadata: '::jsonb',
      role: '::holder_role', price: '::numeric', check_after: '::date' };
    for (const e of entities.filter((x) => x.provenance !== null && x.provenance !== undefined)) {
      const artworkId = ids.get(`${e.type}/${e.slug}`);
      if (artworkId === undefined) continue;
      for (const [i, st] of e.provenance.entries()) {
        const where = `provenance[${i}]`;
        const v = Object.fromEntries(PROV_COLS.map((c) => [c, null]));
        if (st.owner) {
          const [type, slug] = st.owner.split('/');
          const id = await idOf(type, slug);
          if (id === null) { fail(e.file, `${where}: ${st.owner} does not exist`); continue; }
          v[`owner_${type}_id`] = id;
        }
        if (st.place) {
          v.location_id = await idOf('place', String(st.place));
          if (v.location_id === null) { fail(e.file, `${where}: place ${st.place} does not exist`); continue; }
        }
        for (const k of ['acquired', 'ended']) {
          const d = parseFuzzyDate(st[k] ?? null);
          v[k] = d && d.range;
          v[`${k}_label`] = d ? st[`${k}_label`] ?? d.label : null;
        }
        Object.assign(v, { owner_label: st.owner_label ?? null, method: st.method ?? 'unknown', direct: st.direct === true,
          label: st.label ?? null, certainty: st.certainty ?? 'attested', notes_md: st.notes_md ?? null,
          metadata: '{}',  // its sources are citations (050), added below
          role: st.role ?? 'owner', price: st.price ? st.price.amount : null, price_currency: st.price ? st.price.currency : null,
          price_note: st.price ? st.price.note ?? null : null, not_sold: st.not_sold === true, exchanged_for_text: st.exchanged_for_text ?? null,
          check_after: /^\d{4}-\d{2}-\d{2}$/.test(String(st.check_after ?? '')) ? String(st.check_after) : null });
        if (st.exchanged_for) {
          v.exchanged_for_artwork_id = await idOf('artwork', String(st.exchanged_for));
          if (v.exchanged_for_artwork_id === null) { fail(e.file, `${where}: exchanged_for ${st.exchanged_for} does not exist`); continue; }
        }
        const params = [artworkId, i, ...PROV_COLS.map((c) => v[c])];
        const vals = PROV_COLS.map((c, j) => `$${j + 3}${PROV_CASTS[c] || ''}`);
        try {
          await client.query('SAVEPOINT prov');
          const upd = await client.query(`
            UPDATE provenance SET (${PROV_COLS.join(', ')}) = (${vals.join(', ')})
            WHERE artwork_id = $1 AND position = $2 AND (${PROV_COLS.join(', ')}) IS DISTINCT FROM (${vals.join(', ')})`, params);
          if (upd.rowCount) count('provenance updated');
          else if ((await client.query('SELECT 1 FROM provenance WHERE artwork_id = $1 AND position = $2', [artworkId, i])).rows.length) count('provenance unchanged');
          else {
            await client.query(`INSERT INTO provenance (artwork_id, position, ${PROV_COLS.join(', ')}) VALUES ($1, $2, ${vals.join(', ')})`, params);
            count('provenance inserted');
          }
          const step = (await client.query('SELECT id FROM provenance WHERE artwork_id = $1 AND position = $2', [artworkId, i])).rows[0];
          if (st.sources !== undefined) await importCitations(client, { provenance: step.id }, st.sources);
          // joint owners (063): as listed — replaced only when they differ
          const want = [];
          for (const ref of st.co_owners || []) {
            const [type, slug] = ref.split('/');
            const cid = await idOf(type, slug);
            if (cid === null) throw new Error(`co-owner ${ref} does not exist`);
            want.push({ type, id: cid });
          }
          // 077: further places, numbers (replaced as a whole when given), the event
          const extras = {};
          if (st.further_places !== undefined) {
            extras.places = [];
            for (const x of st.further_places) {
              const slug = typeof x === 'string' ? x : String(x.place);
              const pid = await idOf('place', slug);
              if (pid === null) throw new Error(`further place ${slug} does not exist`);
              const d = typeof x === 'string' ? null : parseFuzzyDate(x.date ?? null);
              extras.places.push({ place_id: pid, period: d && d.range, period_label: d && d.label });
            }
          }
          if (st.numbers !== undefined) extras.numbers = st.numbers.map((n) => ({ kind: String(n.kind), number: String(n.number) }));
          // only when they differ — an unchanged import writes nothing to the history
          const now = (await client.query(`SELECT
              (SELECT coalesce(jsonb_agg(jsonb_build_object('place_id', place_id, 'period', period::text, 'period_label', period_label) ORDER BY position), '[]') FROM provenance_places WHERE provenance_id = $1) AS places,
              (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'number', number) ORDER BY position), '[]') FROM provenance_numbers WHERE provenance_id = $1) AS numbers`, [step.id])).rows[0];
          const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
          const wantExtras = { places: extras.places && extras.places.map((x) => ({ place_id: Number(x.place_id), period: x.period || null, period_label: x.period_label || null })), numbers: extras.numbers };
          const changed = {};
          if (wantExtras.places && !same(wantExtras.places, now.places.map((x) => ({ ...x, place_id: Number(x.place_id) })))) changed.places = extras.places;
          if (wantExtras.numbers && !same(wantExtras.numbers, now.numbers)) changed.numbers = extras.numbers;
          if (changed.places || changed.numbers) await saveExtras(client, step.id, changed);
          // 104: the records, replaced as a whole when given and different
          if (st.records !== undefined) {
            const want = [];
            for (const rec of st.records) {
              const placeId = rec.place ? await idOf('place', String(rec.place)) : null;
              if (rec.place && placeId === null) throw new Error(`record place ${rec.place} does not exist`);
              const d = rec.date !== undefined && rec.date !== null ? parseFuzzyDate(String(rec.date)) : null;
              want.push({ kind: rec.kind || 'inventory', date: d && d.range, date_label: rec.date_label ?? (d && d.label) ?? null, place_id: placeId,
                room: rec.room ?? null, number: rec.number !== undefined && rec.number !== null ? String(rec.number) : null,
                number_certainty: rec.number_certainty || 'attested', document: rec.document ?? null, certainty: rec.certainty || 'attested', note: rec.note ?? null });
            }
            const have = (await client.query(`SELECT kind::text AS kind, date::text AS date, date_label, place_id, room, number,
                number_certainty::text AS number_certainty, document, certainty::text AS certainty, note
              FROM provenance_records WHERE provenance_id = $1 ORDER BY position`, [step.id])).rows.map((x) => ({ ...x, place_id: x.place_id === null ? null : Number(x.place_id) }));
            const norm = (list) => JSON.stringify(list.map((x) => ({ ...x, date: x.date || null })));
            if (norm(have) !== norm(want)) {
              await client.query('DELETE FROM provenance_records WHERE provenance_id = $1', [step.id]);
              for (const [j, x] of want.entries()) {
                await client.query(`INSERT INTO provenance_records (provenance_id, position, kind, date, date_label, place_id, room, number, number_certainty, document, certainty, note)
                  VALUES ($1, $2, $3, $4::daterange, $5, $6, $7, $8, $9, $10, $11, $12)`,
                [step.id, j, x.kind, x.date, x.date_label, x.place_id, x.room, x.number, x.number_certainty, x.document, x.certainty, x.note]);
              }
              count('provenance records replaced');
            }
          }
          if (st.event !== undefined) {
            const eid = await idOf('event', String(st.event));
            if (eid === null) throw new Error(`event ${st.event} does not exist`);
            await client.query('UPDATE provenance SET event_id = $2 WHERE id = $1 AND event_id IS DISTINCT FROM $2', [step.id, eid]);
          }
          const have = (await client.query('SELECT owner_type::text AS type, owner_id AS id FROM provenance_co_owners_x WHERE provenance_id = $1 ORDER BY position', [step.id])).rows;
          if (JSON.stringify(have) !== JSON.stringify(want)) {
            await client.query('DELETE FROM provenance_co_owners WHERE provenance_id = $1', [step.id]);
            for (const [k, c] of want.entries()) {
              await client.query(`INSERT INTO provenance_co_owners (provenance_id, position, owner_${c.type}_id) VALUES ($1, $2, $3)`, [step.id, k, c.id]);
            }
          }
          await client.query('RELEASE SAVEPOINT prov');
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT prov');
          fail(e.file, `${where}: ${err.message}`);
        }
      }
      // other sources' readings (084): by the index of their step in the list — set once all steps are in
      for (const [i, st] of e.provenance.entries()) {
        const { rowCount } = await client.query(`UPDATE provenance SET alternative_to = m.id
          FROM (SELECT (SELECT id FROM provenance WHERE artwork_id = $1 AND position = $3) AS id) m
          WHERE artwork_id = $1 AND position = $2 AND alternative_to IS DISTINCT FROM m.id`, [artworkId, i, st.alternative_of ?? -1]);
        if (rowCount) count('provenance updated');
      }
      if (PRUNE) {
        const { rowCount } = await client.query('DELETE FROM provenance WHERE artwork_id = $1 AND position >= $2', [artworkId, e.provenance.length]);
        if (rowCount) stats['provenance pruned'] = (stats['provenance pruned'] || 0) + rowCount;
      }
    }

    // 3f. Numbers in authority files (053), for files with an identifiers: mapping — set (or replaced) per authority.
    for (const e of entities.filter((x) => x.identifiers)) {
      const entityId = ids.get(`${e.type}/${e.slug}`);
      if (entityId === undefined) continue;
      for (const [authority, given] of Object.entries(e.identifiers)) {
        // a number, or {value, match} for a vocabulary concept that is not an exact match (280)
        const value = given && typeof given === 'object' ? given.value : given;
        const match = (given && typeof given === 'object' && given.match) || 'exact';
        try {
          await client.query('SAVEPOINT idf');
          const { rowCount } = await client.query(`INSERT INTO entry_identifiers (entity_type, entity_id, authority, value, match) VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (entity_type, entity_id, authority) DO UPDATE SET value = EXCLUDED.value, match = EXCLUDED.match
            WHERE (entry_identifiers.value, entry_identifiers.match) IS DISTINCT FROM (EXCLUDED.value, EXCLUDED.match)`,
          [e.type, entityId, authority, value, match]);
          await client.query('RELEASE SAVEPOINT idf');
          count(rowCount ? 'identifiers set' : 'identifiers unchanged');
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT idf');
          fail(e.file, `identifiers.${authority}: ${err.message}`);
        }
      }
    }

    // 3e. Sources of fields (citations, 049/050), for files with a sources: mapping field → list.
    for (const e of entities.filter((x) => x.sources)) {
      const entityId = ids.get(`${e.type}/${e.slug}`);
      if (entityId === undefined) continue;
      for (const [field, list] of Object.entries(e.sources)) {
        try {
          await client.query('SAVEPOINT cite');
          await importCitations(client, { type: e.type, id: entityId, field }, list);
          await client.query('RELEASE SAVEPOINT cite');
          count('sources imported');
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT cite');
          fail(e.file, `sources.${field}: ${err.message}`);
        }
      }
    }

    // 3f. Sources of other names (152): names[i].sources → the i-th row of entry_names (made by the trigger)
    for (const e of entities.filter((x) => (x.nameSources || []).some((list) => list !== undefined))) {
      const entityId = ids.get(`${e.type}/${e.slug}`);
      if (entityId === undefined) continue;
      for (const [i, list] of e.nameSources.entries()) {
        if (list === undefined) continue;
        try {
          await client.query('SAVEPOINT cite');
          const { rows } = await client.query('SELECT id FROM entry_names WHERE entity_type = $1 AND entity_id = $2 AND position = $3', [e.type, entityId, i]);
          if (!rows.length) throw new Error('no such name');
          await importCitations(client, { name: rows[0].id }, list);
          await client.query('RELEASE SAVEPOINT cite');
          count('sources imported');
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT cite');
          fail(e.file, `names[${i}].sources: ${err.message}`);
        }
      }
    }

    // 3d. Further numbers of artworks (migration 048), for files with a numbers: list. A number is identified by
    //     (number, institution / source); the list order becomes position. Unchanged ones write nothing.
    for (const e of entities.filter((x) => x.numbers !== null && x.numbers !== undefined)) {
      const artworkId = ids.get(`${e.type}/${e.slug}`);
      if (artworkId === undefined) continue;
      const kept = [];
      for (const [i, n] of e.numbers.entries()) {
        const where = `numbers[${i}]`;
        const instId = n.institution ? await idOf('institution', n.institution) : null;
        const srcId = n.source ? await idOf('source', n.source) : null;
        if ((n.institution && instId === null) || (n.source && srcId === null)) { fail(e.file, `${where}: ${n.institution || n.source} does not exist`); continue; }
        try {
          await client.query('SAVEPOINT num');
          const params = [artworkId, String(n.number), instId, srcId, n.label ?? null, i];
          const { rows } = await client.query(`SELECT id, label, position FROM artwork_numbers WHERE artwork_id = $1 AND number = $2
            AND institution_id IS NOT DISTINCT FROM $3 AND source_id IS NOT DISTINCT FROM $4`, params.slice(0, 4));
          if (rows.length) {
            kept.push(rows[0].id);
            if (rows[0].label !== params[4] || rows[0].position !== i) {
              await client.query('UPDATE artwork_numbers SET label = $2, position = $3 WHERE id = $1', [rows[0].id, params[4], i]);
              count('numbers updated');
            } else count('numbers unchanged');
          } else {
            const ins = await client.query(`INSERT INTO artwork_numbers (artwork_id, number, institution_id, source_id, label, position)
              VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, params);
            kept.push(ins.rows[0].id);
            count('numbers inserted');
          }
          if (n.sources !== undefined) await importCitations(client, { number: kept[kept.length - 1] }, n.sources);  // 081
          await client.query('RELEASE SAVEPOINT num');
        } catch (err) {
          await client.query('ROLLBACK TO SAVEPOINT num');
          fail(e.file, `${where}: ${err.message}`);
        }
      }
      if (PRUNE) {
        const { rowCount } = await client.query('DELETE FROM artwork_numbers WHERE artwork_id = $1 AND id <> ALL ($2::bigint[])', [artworkId, kept]);
        if (rowCount) stats['numbers pruned'] = (stats['numbers pruned'] || 0) + rowCount;
      }
    }

    // 3d'. Attributions of artworks (278), for files with an attributions: list. The current one follows the creator /
    //      attribution fields (a trigger, written above); the list gives its certainty, who, when, note and sources,
    //      and the other readings, former and rejected ones — replaced as a whole when they differ from what is stored.
    for (const e of entities.filter((x) => x.attributions !== null && x.attributions !== undefined)) {
      const artworkId = ids.get(`${e.type}/${e.slug}`);
      if (artworkId === undefined) continue;
      const now = (await client.query('SELECT attribution_docs($1) AS d', [artworkId])).rows[0].d;
      if (JSON.stringify(now) === JSON.stringify(e.attributions)) { count('attributions unchanged'); continue; }
      try {
        await client.query('SAVEPOINT att');
        const period = (x) => { if (!x.period) return [null, null]; const d = parseFuzzyDate(String(x.period)); return d ? [d.range, d.label] : [null, null]; };
        await client.query("DELETE FROM artwork_attributions WHERE artwork_id = $1 AND status <> 'current'", [artworkId]);
        const cur = (await client.query("SELECT id, coalesce(label, maker_text) AS wording FROM artwork_attributions WHERE artwork_id = $1 AND status = 'current'", [artworkId])).rows[0];
        const docCur = e.attributions.find((x) => x.status === 'current') || {};
        if (cur) {
          const [range, label] = period(docCur);
          await client.query(`UPDATE artwork_attributions SET certainty = coalesce($2::certainty, attribution_certainty_of($3)), attributed_by = $4,
            period = $5::daterange, period_label = $6, note_md = $7 WHERE id = $1`,
          [cur.id, docCur.certainty || null, cur.wording, docCur.attributed_by ?? null, range, label, docCur.note_md ?? null]);
          await importCitations(client, { attribution: cur.id }, docCur.sources || []);
        } else if (docCur.status) fail(e.file, 'attributions: a current attribution, but the work has no creator or attribution');
        for (const [i, x] of e.attributions.entries()) {
          if (x.status === 'current') continue;
          const artistId = x.artist ? await idOf('artist', x.artist) : null;
          if (x.artist && artistId === null) { fail(e.file, `attributions[${i}]: artist ${x.artist} does not exist`); continue; }
          const [range, label] = period(x);
          const ins = await client.query(`INSERT INTO artwork_attributions (artwork_id, artist_id, maker_text, qualifier, status, certainty, label,
              attributed_by, period, period_label, note_md, position) VALUES ($1, $2, $3, $4, $5::attribution_status, $6::certainty, $7, $8, $9::daterange, $10, $11, $12) RETURNING id`,
          [artworkId, artistId, artistId ? null : x.maker, x.qualifier || 'by', x.status, x.certainty || 'attested', x.label ?? null,
            x.attributed_by ?? null, range, label, x.note_md ?? null, i + 1]);
          if (x.sources) await importCitations(client, { attribution: ins.rows[0].id }, x.sources);
        }
        await client.query('RELEASE SAVEPOINT att');
        count('attributions replaced');
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT att');
        fail(e.file, `attributions: ${err.message}`);
      }
    }

    // 3e. The building history of artworks (169), for files with a phases: list: replaced as a whole when it differs
    //     from what is stored (compared in doc shape), else nothing written.
    const phaseUtil = require('../src/phases');
    for (const e of entities.filter((x) => x.phases !== null && x.phases !== undefined)) {
      const artworkId = ids.get(`${e.type}/${e.slug}`);
      if (artworkId === undefined) continue;
      const now = await phaseUtil.docs(client, artworkId);
      if (JSON.stringify(now) === JSON.stringify(e.doc.phases)) { count('phases unchanged'); continue; }
      try {
        await client.query('SAVEPOINT ph');
        await client.query('DELETE FROM artwork_phases WHERE artwork_id = $1', [artworkId]);
        for (const [i, ph] of e.phases.entries()) await phaseUtil.save(client, artworkId, { ...ph, position: (i + 1) * 10 });
        await client.query('RELEASE SAVEPOINT ph');
        count('phases replaced');
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT ph');
        fail(e.file, `phases: ${err.message}`);
      }
    }

    // 4. Optional: relationships a content entity used to declare but no longer does.
    //    (Edges whose subject is NOT in content/ — e.g. added via the admin panel — are never touched.)
    if (PRUNE && !errors.length) {
      const subjects = entities.filter((e) => ids.has(`${e.type}/${e.slug}`));
      const { rowCount } = await client.query(`
        DELETE FROM relationships r
        USING unnest($1::entity_type[], $2::bigint[]) AS s(type, id)
        WHERE r.subject_type = s.type AND r.subject_id = s.id AND r.id <> ALL ($3::bigint[])`,
        [subjects.map((e) => e.type), subjects.map((e) => ids.get(`${e.type}/${e.slug}`)), [...keep]]);
      if (rowCount) stats['relationships pruned'] = rowCount;
    }

    // Public numbers taken over from the files (085): the sequence continues after the highest one
    await client.query("SELECT setval('entity_public_id_seq', greatest((SELECT max(public_id) FROM entity_index), (SELECT last_value FROM entity_public_id_seq)))");

    // Entities in the database without a file (created elsewhere, or file deleted): report only, never delete.
    const orphans = await client.query(`
      SELECT type, slug FROM entity_index
      WHERE (type::text || '/' || slug) <> ALL ($1::text[]) ORDER BY type, slug`, [[...seen]]);

    if (errors.length) {
      await client.query('ROLLBACK');
    } else if (DRY_RUN) {
      // what an update would change: the history rows this transaction wrote (audit trigger, 006), field by field
      if (DIFF) {
        const { rows: diffs } = await client.query(`
          SELECT a.table_name, a.row_id, k AS field, a.old_row -> k AS was, a.new_row -> k AS would_be
          FROM audit_log a, jsonb_object_keys(a.new_row) k
          WHERE a.txid = pg_current_xact_id() AND a.action = 'update' AND k NOT IN ('updated_at', 'search_vector')
            AND a.old_row -> k IS DISTINCT FROM a.new_row -> k
          ORDER BY a.table_name, a.row_id, k`);
        for (const d of diffs) console.log(`  diff ${d.table_name} #${d.row_id} ${d.field}: ${JSON.stringify(d.was)} → ${JSON.stringify(d.would_be)}`);
      }
      await client.query('ROLLBACK');
    } else {
      await client.query('COMMIT');
    }
    report(stats, orphans.rows);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

function report(stats = {}, orphans = []) {
  if (errors.length) {
    console.error(`✗ import failed — nothing written (${errors.length} problem${errors.length > 1 ? 's' : ''}):`);
    errors.forEach((e) => console.error(`  ${e}`));
    process.exitCode = 1;
    return;
  }
  console.log(`${DRY_RUN ? 'dry run (rolled back)' : '✓ imported'} into ${config.db.name} from ${CONTENT_DIR}`);
  Object.entries(stats).sort().forEach(([k, v]) => console.log(`  ${String(v).padStart(4)} ${k}`));
  changed.forEach((c) => console.log(`    ${c}`));
  if (orphans.length) {
    console.log(`  note: ${orphans.length} entit${orphans.length > 1 ? 'ies' : 'y'} in the database have no file in content/:`);
    orphans.forEach((o) => console.log(`    ${o.type}/${o.slug}`));
  }
}

main().catch((err) => { console.error(`✗ ${err.message}`); process.exit(1); });
