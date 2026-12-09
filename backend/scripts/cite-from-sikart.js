// SIKART for many artists at once (owner 2026-12-09: "use sikart where possible"): for each entry with a SIKART number,
// the record read as on "Enrich" (src/admin/sikart.js — one record at a time, facts only) and
//   · dates of life and places of birth/death the record agrees with: cited with SIKART (scholarly) at once
//   · a place of birth/death we lack, when the record's place is one of ours: added as a relationship, cited
//   · everything else (other dates, places we don't have, differing places): listed for Enrich, nothing changed
//
//   node scripts/cite-from-sikart.js [--dry-run] [--user=pio] [--swiss] [artist/slug …]
//     --swiss   every artist born in or of Swiss nationality (relation_subjects, 264) with a SIKART number
// Prints one line per entry and, at the end, what is left for Enrich.
const { adminPool } = require('../src/db');
const { BY_TYPE } = require('../src/content');
const { findEntity, withTx } = require('../src/admin/core');
const authority = require('../src/admin/authority');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => (args.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1] || null;
const DRY = flag('dry-run');
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

(async () => {
  const user = (await adminPool.query('SELECT id, username FROM admin_users WHERE username = $1', [opt('user') || 'pio'])).rows[0];
  if (!user) throw new Error('no such admin user');
  let refs = args.filter((a) => !a.startsWith('--')).map((x) => x.split('/'));
  if (flag('swiss')) {
    const { rows } = await adminPool.query(`
      WITH sw AS (SELECT r AS id FROM relation_subjects('artist', 'born_in', false, 'place', (SELECT id FROM places WHERE slug = 'switzerland')) r
                  UNION SELECT r FROM relation_subjects('artist', 'nationality', false, 'polity', (SELECT id FROM polities WHERE slug = 'switzerland')) r)
      SELECT a.slug FROM artists a JOIN sw USING (id)
      WHERE EXISTS (SELECT 1 FROM entry_identifiers i WHERE i.authority = 'sikart' AND i.entity_type = 'artist' AND i.entity_id = a.id)
      ORDER BY a.slug`);
    refs = [...refs, ...rows.map((r) => ['artist', r.slug])];
  }
  const left = [];
  let cited = 0;
  let added = 0;
  for (const [type, slug] of refs) {
    const t = BY_TYPE[type];
    const e = t && await findEntity(t, slug);
    if (!e) { console.log(`${type}/${slug} ✗ not found`); continue; }
    const { plan, missing, error } = await authority.plan(t, e, 'sikart');
    if (missing) { console.log(`${type}/${slug} — no SIKART number`); continue; }
    if (error) { console.log(`${type}/${slug} ✗ ${error}`); await pause(2000); continue; }
    const choices = {};
    for (const row of plan.rows) if (row.status === 'same') choices[`cite.${row.key}`] = 'cite';
    for (const s of plan.rels) {
      if (s.already) choices[`citerel.${s.i}`] = 'cite';
      else if (s.target) choices[`rel.${s.i}`] = 'add';   // one of our places — never a new one by script
    }
    const todo = [
      ...plan.rows.filter((r) => r.status !== 'same').map((r) => `${r.key}: ours ${r.ours ?? '—'}, SIKART ${r.theirs}`),
      ...plan.rels.filter((s) => !s.already && !s.target).map((s) => `${s.label}: SIKART “${s.ref.label}” (not among our places)`),
    ];
    const what = `${Object.keys(choices).length} cited/added`;
    if (!DRY && Object.keys(choices).length) {
      // apply() of the Enrich page: agreeing values cited, relationships added at once (nothing goes into a working copy)
      await withTx(user, (db) => authority.apply(db, t, e, 'sikart', plan, choices, user), { source: 'enrich' });
    }
    cited += plan.rows.filter((r) => r.status === 'same').length + plan.rels.filter((s) => s.already).length;
    added += plan.rels.filter((s) => !s.already && s.target).length;
    console.log(`${type}/${slug} → ${what}${todo.length ? ` · for Enrich: ${todo.join('; ')}` : ''}`);
    if (todo.length) left.push(`${type}/${slug} (${plan.url}): ${todo.join('; ')}`);
    await pause(1500);   // one record at a time, gently
  }
  console.log(`\n${DRY ? '(dry run) ' : ''}${cited} values cited, ${added} places added`);
  if (left.length) console.log(`For Enrich (${left.length}):\n  ${left.join('\n  ')}`);
  await adminPool.end();
})().catch((err) => { console.error(err); process.exit(1); });
