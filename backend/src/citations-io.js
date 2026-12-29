// Citations (migrations 049/050) in the YAML snapshot (content/README.md) — read back by `npm run import`.
//   free text:  "Letter 577"
//   a source:   { source: <bibliography slug>, locator: "S. 45", url: https://…, accessed: 2026-10-08, note: … }
//   Wikidata:   { wikidata: Q45585, property: P2048, accessed: 2026-10-08 }
//   our own assumption (255): { assumption: <the reasoning>, by: <account id> }
// Existing citations stay; listed ones that are missing are added (free text: the lines replace the old lines). A source
// listed twice for one target (two passages) becomes one citation with both notes and pages (143).
async function importCitations(db, target, list) {
  if (!Array.isArray(list)) return;
  const [col, id, field] = target.relationship ? ['relationship_id', target.relationship, null]
    : target.provenance ? ['provenance_id', target.provenance, null]
    : target.number ? ['number_id', target.number, null] : target.name ? ['name_id', target.name, null]
    : target.attribution ? ['attribution_id', target.attribution, null] : [null, target.id, target.field];
  const where = col ? `${col} = $1` : 'entity_type = $1::entity_type AND entity_id = $2 AND field = $3';
  const key = col ? [id] : [target.type, id, field];
  const lines = list.filter((c) => typeof c === 'string').map((s) => s.trim()).filter(Boolean);
  await db.query(`DELETE FROM citations WHERE ${where} AND text IS NOT NULL AND text <> ALL ($${key.length + 1}::text[])`, [...key, lines]);
  const cols = col ? [col] : ['entity_type', 'entity_id', 'field'];
  const value = col ? 'NULL' : `(SELECT field_value(er.r, f.cols) FROM entity_rows er JOIN citable_fields f ON f.entity_type = er.type
      WHERE er.type = $1::entity_type AND er.id = $2 AND f.field = $3)`;
  for (const c of list) {
    let sourceId = null;
    if (c && typeof c === 'object' && c.source) {
      sourceId = (await db.query("SELECT entity_id('source', $1) AS id", [c.source])).rows[0].id;
      if (sourceId === null) throw new Error(`source "${c.source}" does not exist`);
    }
    const v = typeof c === 'string' ? { text: c.trim() }
      : c && c.assumption ? { assumed_by: Number(c.by) || 1, note: String(c.assumption) }
      : { source_id: sourceId, wikidata_item: c.wikidata || null, wikidata_property: c.property || null,
        locator: c.locator ?? null, url: c.url ?? null, accessed: c.accessed ? String(c.accessed) : null, note: c.note ?? null };
    if (typeof c === 'string' && !v.text) continue;
    if (v.assumed_by) {   // one assumption per account and target (255): the reasoning as listed
      const { rowCount } = await db.query(`UPDATE citations SET note = $${key.length + 2} WHERE ${where} AND assumed_by = $${key.length + 1}`, [...key, v.assumed_by, v.note]);
      if (rowCount) continue;
    }
    // a source cites a target once (143): listed again (another passage), its page and note join the citation there
    if (sourceId !== null) {
      const { rows: [had] } = await db.query(`SELECT id, locator, note, url FROM citations WHERE ${where} AND source_id = $${key.length + 1}`, [...key, sourceId]);
      if (had) {
        // already there (the whole passage — a note may itself contain the separator: "Öl auf Leinwand · B 58/0")
        const join = (old, add, sep) => (!add || (old || '') === add || (old || '').split(sep).includes(add) || (old || '').includes(`${sep}${add}`) || (old || '').startsWith(`${add}${sep}`) ? old : old ? `${old}${sep}${add}` : add);
        const note = join(had.note, v.note, ' · ');
        const locator = join(had.locator, v.locator, '; ');
        if (note !== had.note || locator !== had.locator || (!had.url && v.url)) {
          await db.query('UPDATE citations SET note = $2, locator = $3, url = coalesce(url, $4) WHERE id = $1', [had.id, note, locator, v.url]);
        }
        continue;
      }
    }
    const names = Object.keys(v);
    const params = [...key, ...names.map((n) => v[n])];
    const same = names.map((n, i) => `${n} IS NOT DISTINCT FROM $${key.length + i + 1}${n === 'accessed' ? '::date' : ''}`).join(' AND ');
    await db.query(`INSERT INTO citations (${[...cols, ...names, ...(col ? [] : ['cited_value'])].join(', ')})
      SELECT ${[...key.map((_, i) => `$${i + 1}${!col && i === 0 ? '::entity_type' : ''}`), ...names.map((n, i) => `$${key.length + i + 1}${n === 'accessed' ? '::date' : ''}`), ...(col ? [] : [value])].join(', ')}
      WHERE NOT EXISTS (SELECT 1 FROM citations WHERE ${where} AND ${same})`, params);
  }
}

module.exports = { importCitations };
