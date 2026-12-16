// The holder's own record for artworks whose facts rest only on Wikidata or Wikipedia (274; owner 2026-12-16) — for
// museums with open data: the Art Institute of Chicago (API), the Cleveland Museum of Art (Open Access API), the Met
// (Collection API) and the National Gallery of Art, Washington (open data on GitHub: --nga=<objects.csv>).
// For each work held by that museum whose museum page (web_url) is that museum's record:
//   · inventory number, holder, date, dimensions, materials and creator — each cited with the museum's collection
//     (its bibliography row, the work's page as the address) only when the record says exactly what we have
//     (numbers equal, the same years, sizes within 1 mm, every material named, the creator by name and not as
//     "workshop of / follower of / attributed to …")
//   · nothing changed; what differs is listed at the end
//
//   node scripts/cite-from-museums.js [--dry-run] [--user=pio] [--all] [--only=aic,cma,met,nga] [--nga=objects.csv]
//     --all  every work of these museums (not only the flagged ones)
const fs = require('fs');
const { adminPool } = require('../src/db');
const { withTx } = require('../src/admin/core');
const citations = require('../src/admin/citations');
const { getJson } = require('../src/admin/http');
const { fold } = require('../src/fold');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => (args.find((a) => a.startsWith(`--${name}=`)) || '').split('=').slice(1).join('=') || null;
const DRY = flag('dry-run');
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---- the museums: host pattern, our holder, the bibliography row, the record by the page's address --------------
const MUSEUMS = {
  aic: { host: /artic\.edu\/artworks\/(\d+)/, holder: 'art-institute-of-chicago', source: 'art-institute-of-chicago-collection',
    async read(id) {
      const r = await getJson(`https://api.artic.edu/api/v1/artworks/${id}?fields=id,main_reference_number,artist_display,date_display,date_start,date_end,medium_display,dimensions`, { missing: null });
      const d = r && r.data;
      return d && { inv: d.main_reference_number, creator: d.artist_display, date: d.date_display, medium: d.medium_display, dims: d.dimensions };
    } },
  cma: { host: /clevelandart\.org\/art\/([^/?#]+)/, holder: 'cleveland-museum-of-art', source: 'cleveland-museum-of-art-collection',
    row: ['Collection Online', 'Cleveland Museum of Art', 'Cleveland Museum of Art, Collection', 'https://www.clevelandart.org/art/collection/search'],
    async read(id) {
      const r = await getJson(`https://openaccess-api.clevelandart.org/api/artworks/${encodeURIComponent(id)}`, { missing: null });
      const d = r && r.data;
      return d && { inv: d.accession_number, creator: (d.creators || []).map((c) => c.description).join('; '), date: d.creation_date,
        medium: d.technique, dims: d.measurements };
    } },
  met: { host: /metmuseum\.org\/art\/collection\/search\/(\d+)/, holder: 'metropolitan-museum-of-art', source: 'metropolitan-museum-collection',
    async read(id) {
      const d = await getJson(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`, { missing: null });
      return d && d.objectID && { inv: d.accessionNumber, creator: [d.artistPrefix, d.artistDisplayName].filter(Boolean).join(' '), date: d.objectDate,
        medium: d.medium, dims: d.dimensions };
    } },
  nga: { host: /nga\.gov\/collection\/art-object-page\.(\d+)/, holder: 'national-gallery-of-art', source: 'national-gallery-of-art-collection',
    row: ['Collection', 'National Gallery of Art', 'National Gallery of Art, Collection', 'https://www.nga.gov/collection-search-result.html'],
    table: null,
    async read(id) { return this.table.get(String(id)) || null; } },
};

// a minimal CSV reader (quoted fields with newlines and "")
function* csvRows(text) {
  let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); yield row; row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); yield row; }
}
function loadNga(file, wanted) {
  const map = new Map();
  let head = null;
  for (const r of csvRows(fs.readFileSync(file, 'utf8'))) {
    if (!head) { head = r; continue; }
    const o = Object.fromEntries(head.map((h, i) => [h, r[i]]));
    if (wanted.has(o.objectid)) map.set(o.objectid, { inv: o.accessionnum, creator: o.attribution, date: o.displaydate, medium: o.medium, dims: o.dimensions });
  }
  return map;
}

// ---- comparisons ------------------------------------------------------------------------------------------------
const norm = (s) => fold(String(s || '')).toLowerCase().replace(/\s+/g, ' ').trim();
// the years a date names: "ca. 1830–32" → [1830, 1832]; "1639" → [1639]
function yearsOf(s) {
  const out = [];
  const re = /(\d{3,4})(?:\s*[–-]\s*(\d{1,4}))?/g;
  let m;
  while ((m = re.exec(String(s || '')))) {
    const a = Number(m[1]);
    out.push(a);
    if (m[2]) {
      const b = m[2].length < m[1].length ? Number(m[1].slice(0, m[1].length - m[2].length) + m[2]) : Number(m[2]);
      if (b > a) out.push(b);
    }
  }
  return [...new Set(out)].sort((x, y) => x - y);
}
// "62.7 × 49.5 cm", "H. 10 in. (25.6 cm); W. … (37.1 cm)", "Unframed: 62.7 x 49.5 cm" → [[62.7, 49.5], …]
function sizesOf(s) {
  const t = String(s || '');
  const out = [];
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*[×x]\s*(\d+(?:[.,]\d+)?)(?:\s*[×x]\s*(\d+(?:[.,]\d+)?))?\s*cm/g)) {
    out.push([m[1], m[2], m[3]].filter(Boolean).map((v) => Number(v.replace(',', '.'))));
  }
  // the Met's "H. … (25.6 cm); W. … (37.1 cm)"
  const h = /H\.[^;(]*\((\d+(?:\.\d+)?) cm\)/.exec(t); const w = /W\.[^;(]*\((\d+(?:\.\d+)?) cm\)/.exec(t);
  const d = /D\.[^;(]*\((\d+(?:\.\d+)?) cm\)/.exec(t);
  if (h && w) out.push([Number(h[1]), Number(w[1]), ...(d ? [Number(d[1])] : [])]);
  return out;
}
// what a date says besides its years: circa, probably, after, before, a decade — the same on both sides
const qualOf = (s) => {
  const t = norm(s);
  return [/\b(c|ca|circa|about|um)\b\.?/.test(t) && 'circa', /\b(probably|possibly|perhaps)\b/.test(t) && 'probably',
    /\b(after|nach)\b/.test(t) && 'after', /\b(before|vor)\b/.test(t) && 'before', /\d0s\b/.test(t) && 'decade',
    /\/\d/.test(t) && 'or'].filter(Boolean).join();
};
// the words left (months, seasons …): "September 1889" is more than "1889"
const wordsOf = (s) => norm(s).replace(/\b(c|ca|circa|about|um|probably|possibly|perhaps|after|nach|before|vor)\b\.?/g, '').replace(/[^a-z]+/g, ' ').replace(/\b(s)\b/g, '').trim();
const near = (a, b) => Math.abs(a - b) < 0.1001;
function sameSize(ours, theirs) {
  const o = [ours.height_cm, ours.width_cm, ours.depth_cm].map((v) => (v == null ? null : Number(v)));
  if (o[0] == null || o[1] == null) return false;
  return sizesOf(theirs).some((s) => near(s[0], o[0]) && near(s[1], o[1]) && (o[2] == null ? true : s[2] != null && near(s[2], o[2])));
}
// a material of ours → the words a museum uses for it (any one is enough; the support "panel" is "wood" or "panel")
const MATERIAL_WORDS = {
  'oil paint': ['oil'], panel: ['panel', 'wood'], 'poplar panel': ['poplar'], 'oak panel': ['oak'], 'walnut wood': ['walnut'],
  'transferred on canvas': ['transferred'], watercolor: ['watercolor', 'watercolour'], 'laid paper': ['laid paper'],
  'gilt copper': ['gilt copper', 'gilded copper'], terracotta: ['terracotta', 'terra cotta'],
};
function sameMaterials(ours, medium) {
  const m = norm(medium);
  if (!ours || !ours.length || !m) return false;
  return ours.every((x) => (MATERIAL_WORDS[x] || [x]).some((w) => new RegExp(`\\b${norm(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(m)));
}
// the creator named as such — not "workshop of", "follower of", "attributed to", "after" …
const NOT_THE_HAND = /\b(workshop|studio|atelier|circle|follower|followers|school|manner|style|attributed|attribution|after|copy|imitator|possibly|probably|and assistants?|with assistance)\b/i;
// and the same person: where the record gives dates of life ("(Dutch, 1628/29–1682)"), ours agree within a year —
// "Frans Pourbus" the Elder is not the Younger, Toyokuni I not II; a record naming several makers is not cited for one
function sameLife(life, text) {
  const ys = [...String(text).matchAll(/\b(1[0-9]{3}|[5-9][0-9]{2})\b/g)].map((m) => Number(m[1]));
  if (!ys.length) return true;   // no dates of life in the record — the name alone
  const near1 = (y) => y != null && ys.some((x) => Math.abs(x - y) <= 1);
  if (life.born == null && life.died == null) return false;   // we can't tell which one
  return (life.born == null || near1(life.born)) && (life.died == null || near1(life.died));
}
function sameCreator(names, text, life) {
  const t = norm(text);
  if (!t || NOT_THE_HAND.test(String(text)) || /;|\band\b|&/.test(String(text))) return false;
  if (!sameLife(life, text)) return false;
  return names.some((n) => {
    const words = norm(n).split(/[\s,.'’-]+/).filter((w) => w.length >= 3);
    // "the Younger", "II" in the record: our name says so too
    const quals = (t.match(/\b(younger|elder|ii|iii|iv|jr|sr)\b/g) || []).every((q) => new RegExp(`\\b${q}\\b`).test(norm(n)));
    return quals && words.length && words.every((w) => new RegExp(`\\b${w}\\b`).test(t));
  });
}

(async () => {
  const user = (await adminPool.query('SELECT id, username FROM admin_users WHERE username = $1', [opt('user') || 'pio'])).rows[0];
  if (!user) throw new Error('no such admin user');
  const codes = (opt('only') ? opt('only').split(',') : Object.keys(MUSEUMS)).filter((c) => MUSEUMS[c]);
  const tally = {}; const left = [];
  for (const code of codes) {
    const mu = MUSEUMS[code];
    const { rows } = await adminPool.query(`
      SELECT a.id, a.slug, a.web_url, a.inventory_number, a.created_label, a.height_cm, a.width_cm, a.depth_cm, a.materials,
             i.slug AS holder, extract(year FROM lower(c.birth))::int AS born, extract(year FROM lower(c.death))::int AS died,
             (SELECT array_agg(DISTINCT x) FROM (SELECT c.name AS x UNION ALL SELECT n->>'text' FROM jsonb_array_elements(c.names) n) z WHERE x IS NOT NULL) AS creator_names
      FROM artworks a JOIN institutions i ON i.id = a.current_institution_id
      LEFT JOIN artists c ON c.id = a.creator_id
      WHERE i.slug = $1 AND a.web_url ~ $2
        AND ($3 OR EXISTS (SELECT 1 FROM quality_issues q WHERE q.check_id = 'wiki_sourced' AND q.entity_type = 'artwork' AND q.entity_id = a.id))
      ORDER BY a.slug`, [mu.holder, mu.host.source, flag('all')]);
    if (!rows.length) continue;
    if (code === 'nga') {
      if (!opt('nga')) { console.log('nga: --nga=<objects.csv> not given — skipped'); continue; }
      mu.table = loadNga(opt('nga'), new Set(rows.map((r) => mu.host.exec(r.web_url)[1])));
    }
    if (mu.row && !DRY) {
      await adminPool.query(`INSERT INTO bibliography (slug, kind, name, container, siglum, url, reliability)
        VALUES ($1, 'web', $2, $3, $4, $5, 'institution') ON CONFLICT (slug) DO NOTHING`, [mu.source, ...mu.row]);
    }
    console.log(`${code}: ${rows.length} works`);
    for (const a of rows) {
      let rec;
      try { rec = await mu.read(mu.host.exec(a.web_url)[1]); } catch (err) { console.log(`  ${a.slug} ✗ ${err.message}`); await pause(2000); continue; }
      if (code !== 'nga') await pause(700);
      if (!rec) { console.log(`  ${a.slug} — no record`); left.push(`${a.slug}: no record at ${a.web_url}`); continue; }
      const agree = []; const differ = [];
      const check = (key, ok, ours, theirs) => { if (ours == null || ours === '' || (Array.isArray(ours) && !ours.length)) return; (ok ? agree : differ).push(ok ? key : `${key}: ours ${ours}, theirs ${theirs ?? '—'}`); if (ok && flag('verbose') && key !== 'institution') console.log(`    = ${key}: ours ${ours} | theirs ${theirs}`); };
      check('inventory_number', a.inventory_number && norm(a.inventory_number) === norm(rec.inv), a.inventory_number, rec.inv);
      agree.push('institution');   // the holder's own record of the work
      const oy = yearsOf(a.created_label); const ty = yearsOf(rec.date);
      check('created', oy.length && oy.join() === ty.join() && qualOf(a.created_label) === qualOf(rec.date) && wordsOf(a.created_label) === wordsOf(rec.date), a.created_label, rec.date);
      check('dimensions', sameSize(a, rec.dims), a.height_cm != null ? `${a.height_cm} × ${a.width_cm}${a.depth_cm != null ? ` × ${a.depth_cm}` : ''} cm` : null, (rec.dims || '').replace(/\s+/g, ' ').slice(0, 120));
      check('materials', sameMaterials(a.materials, rec.medium), a.materials && a.materials.join(', '), rec.medium);
      if (a.creator_names) check('creator', sameCreator(a.creator_names, rec.creator, { born: a.born, died: a.died }), a.creator_names[0], rec.creator);
      if (!DRY) {
        await withTx(user, (db) => citations.citeAgreeingSource(db, 'artwork', a.id, mu.source, a.web_url, agree, user.id), { source: 'enrich' });
      }
      tally[code] = (tally[code] || 0) + agree.length;
      console.log(`  ${a.slug} → ${agree.join(', ')}${differ.length ? ` · differs: ${differ.map((d) => d.split(':')[0]).join(', ')}` : ''}`);
      if (differ.length) left.push(`${a.slug} (${a.web_url}): ${differ.join('; ')}`);
    }
  }
  console.log(`\n${DRY ? '(dry run) ' : ''}cited: ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing'}`);
  if (left.length) console.log(`Differing (${left.length}):\n  ${left.join('\n  ')}`);
  await adminPool.end();
})().catch((err) => { console.error(err); process.exit(1); });
