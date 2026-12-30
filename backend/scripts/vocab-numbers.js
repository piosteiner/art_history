// Vocabulary numbers (280, ontology step 2 — owner 2026-12-30): AAT numbers for the glossary's terms and the
// movements, TGN numbers for places and polities, Iconclass notations for terms — taken only where they are certain:
//
//   1. wikidata  the number Wikidata gives the entry's item (P1014 AAT, P1667 TGN, P1256 Iconclass), checked against
//                the vocabulary itself: the record must exist; a TGN place must lie within 25 km of our point (its
//                name may differ — TGN names places in their own language, "București"); an AAT concept or an
//                Iconclass notation must have our name as its preferred name (Wikidata links "Supper at Emmaus" to
//                Iconclass's "journey to Emmaus", "Ganymede" to "Ganymede – death"). Several numbers: review.
//   2. search    for terms (materials, object types, techniques …), movements and places still without one: Getty's
//                own name search (its OpenRefine reconciliation service). Taken only when exactly one of the hits
//                has a preferred name equal to one of our English names (accents and case folded, the bracketed
//                qualifier left off; singular or plural for object types) — a TGN place within 10 km. Alternative
//                names are not enough: AAT lists "ivory" under "elephant ivory", TGN "Guben" under Gubin across the river.
//
// Every number taken is an exact match (the same concept). What is not certain goes to vocabulary_candidates (281)
// and is decided on the CMS page /quality/batch/vocabulary — exact, close, broader, narrower, related or none.
// Decided candidates are not offered again.
//
//   node scripts/vocab-numbers.js [--dry-run] [--only=aat,tgn,iconclass] [--steps=wikidata,search] [--user=pio]
const { adminPool } = require('../src/db');
const { withTx } = require('../src/admin/core');
const { getJson, UA } = require('../src/admin/http');
const { fold } = require('../src/fold');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => (args.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1] || null;
const DRY = flag('dry-run');
const ONLY = opt('only') ? opt('only').split(',') : ['aat', 'tgn', 'iconclass'];
const STEPS = opt('steps') ? opt('steps').split(',') : ['wikidata', 'search'];
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

const PROPERTY = { aat: 'P1014', tgn: 'P1667', iconclass: 'P1256' };
// the glossary's categories whose terms AAT has (mythology, era names, religion … it hasn't, or not as terms of ours)
const AAT_CATEGORIES = ['material', 'object type', 'technique', 'format', 'mounting', 'art style', 'architecture',
  'group of works', 'heritage designation'];
// singular/plural only for kinds of things, which AAT names in the plural ("censers") — a material's plural is another
// concept ("glasses" = eyeglasses)
const PLURAL_CATEGORIES = ['object type', 'architecture', 'format', 'mounting', 'group of works'];
const TABLE = { term: 'glossary', movement: 'movements', place: 'places', polity: 'polities' };

// ---- the vocabularies' records ---------------------------------------------------------------------------------
// {label, parent (AAT's broader concept / TGN's preferred parent), kinds (TGN's place types), point, guide}
const records = new Map();
async function record(code, value) {
  const key = `${code}/${value}`;
  if (records.has(key)) return records.get(key);
  await pause(250);
  let r = null;
  try {
    if (code === 'iconclass') {
      const d = await getJson(`https://iconclass.org/${encodeURIComponent(value)}.json`, { name: 'Iconclass', missing: null, timeout: 30000 });
      r = d && d.n === value ? { label: (d.txt && (d.txt.en || d.txt.de)) || value } : null;
    } else {
      const d = await getJson(`https://data.getty.edu/vocab/${code}/${value}`, { name: 'Getty', missing: null, timeout: 30000 });
      if (d && d._label) {
        const preferred = (list) => (list || []).find((p) => (p.classified_as || []).some((c) => c._label === 'preferred parent')) || (list || [])[0];
        const parent = preferred(code === 'tgn' ? d.part_of : d.broader);
        const point = /POINT\(([-0-9.]+) ([-0-9.]+)\)/.exec(JSON.stringify(d.defined_by || ''));
        r = { label: d._label, parent: parent ? parent._label : null,
          kinds: code === 'tgn' ? (d.classified_as || []).map((c) => c._label).filter(Boolean).slice(0, 3) : [],
          point: point ? [Number(point[1]), Number(point[2])] : null,
          guide: /^</.test(d._label) };  // a guide term ("<materials by form>") only orders the hierarchy
      }
    }
  } catch (err) { r = { error: err.message }; }
  records.set(key, r);
  return r;
}

const km = ([lon1, lat1], [lon2, lat2]) => {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
};
// a candidate as the review page shows it
const shown = (code, value, r, e) => ({ value, label: r && r.label, ...(r && r.parent ? { parent: r.parent } : {}),
  ...(r && r.kinds && r.kinds.length ? { kinds: r.kinds } : {}),
  ...(code === 'tgn' && r && r.point && e.lon !== null ? { km: Math.round(km([e.lon, e.lat], r.point)) } : {}) });

// ---- names -------------------------------------------------------------------------------------------------------
// our English names (the name, names without another language, English translations), folded
const englishNames = (e) => new Set([e.name, ...(e.names || []).filter((n) => !n.lang || n.lang === 'en').map((n) => n.text)]
  .filter(Boolean).map((s) => fold(s).trim()));
// a preferred name compared with ours: "paintings (visual works)" → "paintings", for object types also "painting"
const plain = (label) => fold(label).replace(/\s*\([^)]*\)\s*$/, '').trim();
const forms = (n) => [n, `${n}s`, `${n}es`, n.replace(/y$/, 'ies'), n.replace(/ies$/, 'y'), n.replace(/e?s$/, '')];
const sameName = (label, e) => {
  const ours = englishNames(e);
  return (PLURAL_CATEGORIES.includes(e.category) ? forms(plain(label)) : [plain(label)]).some((f) => ours.has(f));
};

// ---- our entries -----------------------------------------------------------------------------------------------
// those without a number of this vocabulary and without a decided candidate for it
async function entries(code) {
  const types = { aat: ['term', 'movement'], tgn: ['place', 'polity'], iconclass: ['term'] }[code];
  const out = [];
  for (const type of types) {
    const geo = type === 'place' ? 'ST_X(x.location::geometry) AS lon, ST_Y(x.location::geometry) AS lat' : 'NULL::float AS lon, NULL::float AS lat';
    const cat = type === 'term' ? 'x.category::text' : 'NULL::text';
    const { rows } = await adminPool.query(`
      SELECT x.id, x.slug, x.name, x.names, x.wikidata_id, ${cat} AS category, ${geo}
      FROM ${TABLE[type]} x
      WHERE NOT EXISTS (SELECT 1 FROM entry_identifiers i WHERE i.entity_type = $1 AND i.entity_id = x.id AND i.authority = $2)
        AND NOT EXISTS (SELECT 1 FROM vocabulary_candidates c WHERE (c.entity_type, c.entity_id, c.authority) = ($1, x.id, $2) AND c.decided_at IS NOT NULL)
      ORDER BY x.slug`, [type, code]);
    for (const r of rows) out.push({ type, ...r });
  }
  return out;
}

// ---- Wikidata --------------------------------------------------------------------------------------------------
async function fromWikidata(code, list) {
  const withItem = list.filter((e) => e.wikidata_id);
  const found = new Map();
  for (let i = 0; i < withItem.length; i += 250) {
    const ids = withItem.slice(i, i + 250).map((e) => `wd:${e.wikidata_id}`).join(' ');
    const q = `SELECT ?i ?v WHERE { VALUES ?i { ${ids} } ?i wdt:${PROPERTY[code]} ?v }`;
    const d = await getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { name: 'Wikidata', timeout: 60000 });
    for (const b of d.results.bindings) {
      const item = b.i.value.split('/').pop();
      found.set(item, [...(found.get(item) || []), b.v.value]);
    }
    await pause(1000);
  }
  const take = []; const review = [];
  for (const e of withItem) {
    const values = [...new Set(found.get(e.wikidata_id) || [])];
    if (!values.length) continue;
    const recs = [];
    for (const v of values) recs.push(await record(code, v));
    const cands = values.map((v, i) => shown(code, v, recs[i], e)).filter((c) => c.label);
    const unsure = (why) => review.push({ e, code, why, candidates: cands });
    if (values.length > 1) { unsure(`Wikidata (${e.wikidata_id}) gives ${values.length} numbers`); continue; }
    const r = recs[0];
    if (!r || r.error) { console.log(`  ${code} ${e.type}/${e.slug}: ${values[0]} ${r ? r.error : 'not in the vocabulary'}`); continue; }
    if (code === 'tgn') {
      if (e.lon !== null && r.point && km([e.lon, e.lat], r.point) > 25) { unsure(`Wikidata's number lies ${Math.round(km([e.lon, e.lat], r.point))} km from our point`); continue; }
    } else if (!sameName(r.label, e)) { unsure(`Wikidata's number (${e.wikidata_id}) — its name is not ours`); continue; }
    take.push({ e, value: values[0], label: r.label, how: `Wikidata ${e.wikidata_id}` });
  }
  return { take, review };
}

// ---- Getty's name search -----------------------------------------------------------------------------------------
async function reconcile(code, names) {
  const queries = Object.fromEntries(names.map((n, i) => [`q${i}`, { query: n, type: `/${code}`, limit: 6 }]));
  const res = await fetch('https://services.getty.edu/vocab/reconcile/', {
    method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ queries: JSON.stringify(queries) }), signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error(`Getty's name search answered ${res.status}`);
  const d = await res.json();
  return names.map((_, i) => ((d[`q${i}`] || {}).result || []).map((h) => String(h.id).split('/').pop()));
}

async function fromSearch(code, list, already) {
  const todo = list.filter((e) => !already.has(`${e.type}/${e.id}`)
    && (code === 'aat' ? e.type === 'movement' || AAT_CATEGORIES.includes(e.category) : e.type === 'place' && e.lon !== null));
  const take = []; const review = [];
  for (let i = 0; i < todo.length; i += 10) {
    const batch = todo.slice(i, i + 10);
    let hits;
    try { hits = await reconcile(code, batch.map((e) => e.name)); } catch (err) { console.log(`  ✗ ${err.message}`); await pause(5000); continue; }
    for (const [j, e] of batch.entries()) {
      const fitting = []; const seen = [];
      for (const id of hits[j]) {
        const r = await record(code, id);
        if (!r || r.error || r.guide) continue;
        const near = code !== 'tgn' || (r.point && km([e.lon, e.lat], r.point) <= 10);
        if (code === 'tgn' && !(r.point && km([e.lon, e.lat], r.point) <= 100)) continue;  // another place of the name: not offered
        seen.push(shown(code, id, r, e));
        if (near && sameName(r.label, e)) fitting.push({ id, r });
      }
      if (fitting.length === 1) take.push({ e, value: fitting[0].id, label: fitting[0].r.label, how: 'Getty name search' });
      else if (seen.length) review.push({ e, code, why: fitting.length ? `${fitting.length} records have this name` : 'Getty\'s name search: none has our name as its preferred name', candidates: seen });
    }
    await pause(1000);
  }
  return { take, review };
}

// ---- run ---------------------------------------------------------------------------------------------------------
(async () => {
  const user = (await adminPool.query('SELECT id FROM admin_users WHERE username = $1', [opt('user') || 'pio'])).rows[0];
  if (!user) throw new Error('no such admin user');
  const total = {};
  for (const code of ONLY) {
    const handled = new Set();  // taken or offered by Wikidata: not searched for again (a dry run writes nothing)
    for (const step of STEPS) {
      if (step === 'search' && code === 'iconclass') continue;  // no name search: Iconclass's names are descriptions
      const list = await entries(code);
      const { take, review } = step === 'wikidata' ? await fromWikidata(code, list) : await fromSearch(code, list, handled);
      let added = 0;
      for (const x of take) {
        handled.add(`${x.e.type}/${x.e.id}`);
        if (!DRY) {
          try {
            await withTx(user, (db) => db.query(`INSERT INTO entry_identifiers (entity_type, entity_id, authority, value, match)
              VALUES ($1, $2, $3, $4, 'exact') ON CONFLICT DO NOTHING`, [x.e.type, x.e.id, code, x.value]), { source: 'vocab-numbers' });
          } catch (err) {
            if (err.constraint !== 'entry_identifiers_unique') throw err;
            review.push({ e: x.e, code, why: `${x.value} is another entry's exact number already — the same concept twice?`, candidates: [{ value: x.value, label: x.label }] });
            continue;
          }
        }
        added++;
        console.log(`${code} ${x.e.type}/${x.e.slug} → ${x.value} “${x.label}” (${x.how})`);
      }
      for (const x of review) {
        handled.add(`${x.e.type}/${x.e.id}`);
        if (DRY) continue;
        await adminPool.query(`INSERT INTO vocabulary_candidates (entity_type, entity_id, authority, found_by, why, candidates)
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (entity_type, entity_id, authority) DO UPDATE SET found_by = EXCLUDED.found_by, why = EXCLUDED.why,
            candidates = EXCLUDED.candidates, found_at = now() WHERE vocabulary_candidates.decided_at IS NULL`,
        [x.e.type, x.e.id, code, step, x.why, JSON.stringify(x.candidates)]);
      }
      total[`${code} ${step}`] = { added, review: review.length };
      console.log(`== ${code} ${step}: ${added} added, ${review.length} to review${DRY ? ' (dry run — nothing written)' : ''}`);
    }
  }
  console.log(JSON.stringify(total));
  await adminPool.end();
})().catch((err) => { console.error(err); process.exit(1); });
