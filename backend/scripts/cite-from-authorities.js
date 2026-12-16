// Authority files for the facts resting only on Wikidata or Wikipedia (274; owner 2026-12-16: "can you try and find
// for all wiki") — like scripts/cite-from-sikart.js, for every source of the Enrich page that compares a record
// (src/admin/authority.js: GND, SIKART, RKD, LC, BnF, KulturNav, NLK):
//   · values the record gives exactly as we have them: cited with that record
//   · relationships we have that the record names too (place of birth/death …): cited with it
//   · nothing added, nothing changed — differing or new values are listed for Enrich
//
//   node scripts/cite-from-authorities.js [--dry-run] [--user=pio] [--only=gnd,rkd] [--all] [type/slug …]
//     without entries: every entry of the check wiki_sourced that has a number of one of the sources
//     --all     every entry with such a number (not only the flagged ones)
// One record at a time, a pause between requests. Prints one line per entry and, at the end, what is left.
const { adminPool } = require('../src/db');
const { BY_TYPE } = require('../src/content');
const { findEntity, withTx } = require('../src/admin/core');
const authority = require('../src/admin/authority');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => (args.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1] || null;
const DRY = flag('dry-run');
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const CODES = (opt('only') ? opt('only').split(',') : Object.keys(authority.SOURCES)).filter((c) => authority.SOURCES[c]);

(async () => {
  const user = (await adminPool.query('SELECT id, username FROM admin_users WHERE username = $1', [opt('user') || 'pio'])).rows[0];
  if (!user) throw new Error('no such admin user');
  let refs = args.filter((a) => !a.startsWith('--')).map((x) => x.split('/'));
  if (!refs.length) {
    const types = [...new Set(CODES.flatMap((c) => authority.SOURCES[c].types))];
    const { rows } = await adminPool.query(`
      SELECT DISTINCT e.type, e.slug FROM entity_index e
      JOIN entry_identifiers i ON i.entity_type = e.type AND i.entity_id = e.id AND i.authority = ANY ($2)
      WHERE e.type = ANY ($1::entity_type[])
        AND ($3 OR EXISTS (SELECT 1 FROM quality_issues q WHERE q.check_id = 'wiki_sourced' AND q.entity_type = e.type AND q.entity_id = e.id))
      ORDER BY 1, 2`, [types, CODES, flag('all')]);
    refs = rows.map((r) => [r.type, r.slug]);
  }
  console.log(`${refs.length} entries · sources ${CODES.join(', ')}${DRY ? ' · dry run' : ''}`);
  const left = [];
  const tally = {};
  for (const [type, slug] of refs) {
    const t = BY_TYPE[type];
    const e = t && await findEntity(t, slug);
    if (!e) { console.log(`${type}/${slug} ✗ not found`); continue; }
    const parts = [];
    for (const code of CODES) {
      if (!authority.SOURCES[code].types.includes(type)) continue;
      const { plan, missing, error } = await authority.plan(t, e, code);
      if (missing) continue;
      const short = authority.SOURCES[code].short;
      if (error) { parts.push(`${short} ✗ ${error}`); await pause(2000); continue; }
      const choices = {};
      for (const row of plan.rows) if (row.status === 'same') choices[`cite.${row.key}`] = 'cite';
      for (const s of plan.rels) if (s.already) choices[`citerel.${s.i}`] = 'cite';
      const n = Object.keys(choices).length;
      if (!DRY && n) await withTx(user, (db) => authority.apply(db, t, e, code, plan, choices, user), { source: 'enrich' });
      tally[short] = (tally[short] || 0) + n;
      const todo = [
        ...plan.rows.filter((r) => r.status !== 'same').map((r) => `${r.key}: ours ${r.ours ?? '—'}, ${short} ${r.theirs}`),
        ...plan.rels.filter((s) => !s.already).map((s) => `${s.label}: ${short} “${s.ref.label}”`),
      ];
      parts.push(`${short} ${n}`);
      if (todo.length) left.push(`${type}/${slug} (${plan.url}): ${todo.join('; ')}`);
      await pause(1200);   // gently
    }
    console.log(`${type}/${slug} → ${parts.join(' · ') || 'no record'}`);
  }
  console.log(`\n${DRY ? '(dry run) ' : ''}cited: ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing'}`);
  if (left.length) console.log(`For Enrich (${left.length}):\n  ${left.join('\n  ')}`);
  await adminPool.end();
})().catch((err) => { console.error(err); process.exit(1); });
