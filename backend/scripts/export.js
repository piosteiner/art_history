// Exports the database to YAML in content/ — the reverse of import.js. Since Phase 5 the database is the source
// of truth (edited in the admin panel); export when you want a readable snapshot in git:
//
//   npm run export                  # production DB → content/   then review `git diff content/` and commit
//   npm run export:dev              # arthistory_dev → content/
//   CONTENT_DIR=/tmp/x npm run export
//
// One file per entity (content/<folder>/<slug>.yaml), relationships in the subject's file. Files of entities that
// no longer exist are deleted. Import of an export changes nothing (tested: export → import --dry-run → all unchanged).
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const { Client } = require('pg');
const config = require('../src/config');
const { TYPES, IMAGE_KEYS, readDocs, readRelationships, readImages, readProvenance, readNumbers } = require('../src/content');

const CONTENT_DIR = process.env.CONTENT_DIR || path.join(__dirname, '..', '..', 'content');

// Years are written as numbers (1853, not "1853"); everything else as the fuzzy-date text.
const yearsAsNumbers = (doc, keys) => {
  for (const k of keys) if (typeof doc[k] === 'string' && /^-?\d+$/.test(doc[k])) doc[k] = Number(doc[k]);
};

async function main() {
  const client = new Client({ connectionString: config.db.apiUrl, application_name: 'arthistory-export' });
  await client.connect();
  const stats = {};
  try {
    // One snapshot for the whole export, even if someone edits in the admin panel meanwhile.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    for (const t of TYPES) {
      const dir = path.join(CONTENT_DIR, t.folder);
      fs.mkdirSync(dir, { recursive: true });
      const keep = new Set();
      const dateKeys = Object.entries(t.fields).filter(([, k]) => k === 'date' || k === 'period').map(([k]) => k);
      for (const { id, public_id: publicId, slug, doc } of await readDocs(client, t)) {
        yearsAsNumbers(doc, dateKeys);
        // places of birth / death are their relationships (born_in, died_in), written below — not twice
        for (const [k, kind] of Object.entries(t.fields)) if (kind.startsWith('life:')) delete doc[k];
        const rels = (await readRelationships(client, t.type, id)).map((r) => r.rel);
        rels.forEach((rel) => yearsAsNumbers(rel, ['period']));
        if (rels.length) doc.relationships = rels;
        const imgs = (await readImages(client, t.type, id)).map((img) => Object.fromEntries(IMAGE_KEYS.filter((k) => img[k] !== null).map((k) => [k, img[k]])));
        if (imgs.length) doc.images = imgs;
        if (t.type === 'artwork') {
          const steps = await readProvenance(client, id);
          steps.forEach((st) => yearsAsNumbers(st, ['acquired', 'ended']));
          if (steps.length) doc.provenance = steps;
          const nums = await readNumbers(client, id);
          if (nums.length) doc.numbers = nums;
          const atts = (await client.query('SELECT attribution_docs($1) AS d', [id])).rows[0].d;   // attributions (278)
          if (atts.length) doc.attributions = atts;
          const history = await require('../src/phases').docs(client, id);  // the building history (169)
          if (history.length) doc.phases = history;
        }
        // other names (152): the period as written, and each name's sources
        if (Array.isArray(doc.names) && doc.names.length) {
          const rows = (await client.query('SELECT position, name_citation_docs(id) AS s FROM entry_names WHERE entity_type = $1 AND entity_id = $2', [t.type, id])).rows;
          doc.names = doc.names.map((name, i) => {
            const cited = (rows.find((r) => r.position === i) || {}).s;
            if (typeof name === 'string') return cited ? { text: name, sources: cited } : name;  // a plain alternative name
            const { period, period_label: label, note, ...n } = name;
            return { ...n, ...(label ? { period: label } : {}), ...(note ? { note } : {}), ...(cited ? { sources: cited } : {}) };
          });
        }
        // its numbers in authority files (053)
        // a vocabulary number that is not an exact match (280) as {value, match}
        const ids = (await client.query('SELECT authority, value, match::text FROM entry_identifiers WHERE entity_type = $1 AND entity_id = $2 ORDER BY authority', [t.type, id])).rows;
        if (ids.length) doc.identifiers = Object.fromEntries(ids.map((r) => [r.authority, r.match === 'exact' ? r.value : { value: r.value, match: r.match }]));
        // where its facts come from (citations, 049/050): {field: [line | {source, locator …} | {wikidata …}]}
        const cited = (await client.query('SELECT field_citation_docs($1, $2) AS s', [t.type, id])).rows[0].s;
        if (cited) doc.sources = cited;
        const file = path.join(dir, `${slug}.yaml`);
        // Lists of plain values inline ([a, b]) like the hand-written files; relationships stay one per block.
        const yaml = new YAML.Document({ public_id: Number(publicId), ...doc }, { schema: 'core' });  // a number (pg reads bigint as text)   // the public number first (085)
        YAML.visit(yaml, { Seq(_, seq) { if (seq.items.every((i) => YAML.isScalar(i))) seq.flow = true; } });
        const text = yaml.toString({ lineWidth: 0, flowCollectionPadding: false });
        const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
        if (old !== text) {
          fs.writeFileSync(file, text);
          const what = `${t.folder} ${old === null ? 'new' : 'changed'}`;
          stats[what] = (stats[what] || 0) + 1;
        }
        keep.add(`${slug}.yaml`);
      }
      for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.yaml') && !keep.has(f))) {
        fs.unlinkSync(path.join(dir, name));
        stats[`${t.folder} deleted`] = (stats[`${t.folder} deleted`] || 0) + 1;
      }
    }
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
  console.log(`✓ exported ${config.db.name} → ${CONTENT_DIR}`);
  const lines = Object.entries(stats).sort();
  if (!lines.length) console.log('  no changes');
  lines.forEach(([k, v]) => console.log(`  ${String(v).padStart(4)} ${k}`));
}

main().catch((err) => { console.error(`✗ ${err.message}`); process.exit(1); });
