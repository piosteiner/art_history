// "Data model and ontology" (/ontology, API /v1/ontology, migration 277 — owner 2026-12-28, after the Kunsthaus Zürich
// asked for a clear and reliable ontology): for every entry type, relationship, provenance option and field, the
// concept of CIDOC CRM / LRMoo / SKOS / Linked Art / the BAK categories it corresponds to, and how closely — or that
// it is our own, with the reason. Nothing is computed here; the page lays the API's list out by kind.
import { BASE, getOntology, type OntologyElement, type OntologyMatch, type OntologyVocabulary } from '../api';
import { html, render, TYPE_LABEL, type Html } from '../html';
import type { EntityType } from '../types';
import { showError } from './common';

const KINDS: [string, string, string][] = [
  ['entry_type', 'Kinds of entries', 'What each page of the site describes.'],
  ['relationship', 'Relationships', 'The links between entries. Where ours is a shortcut, the path gives the chain CIDOC CRM uses (born in = a birth event that took place at a place).'],
  ['acquisition_method', 'Provenance: how a work changed hands', 'The method of each provenance step.'],
  ['holder_role', 'Provenance: in what role it was held', 'Owner, dealer, custodian … of each step.'],
  ['movement_kind', 'Kinds of periods and movements', ''],
  ['provenance_status', 'Provenance 1933–1945', 'The categories A–D of the Swiss Federal Office of Culture.'],
  ['field', 'Fields and how facts are recorded', 'Dates, measurements, numbers, names, sources and assumptions.'],
];

export const MATCH: Record<OntologyMatch, { sign: string; label: string; text: string }> = {
  exact: { sign: '✓', label: 'exact', text: 'the same concept' },
  close: { sign: '≈', label: 'close', text: 'nearly the same; the note says where they differ' },
  broader: { sign: '⊃', label: 'broader', text: 'the standard’s concept is broader than ours' },
  narrower: { sign: '⊂', label: 'narrower', text: 'the standard’s concept is narrower than ours' },
  related: { sign: '~', label: 'related', text: 'related, but not the same kind of thing' },
  own: { sign: '◆', label: 'own', text: 'no standard has it: our own concept, with the reason' },
};

const name = (e: OntologyElement) => (e.kind === 'entry_type' ? TYPE_LABEL[e.element as EntityType] ?? e.element
  : e.label ?? e.element.replace(/_/g, ' ').replace(/^([a-d]) /, (_, l: string) => `${l.toUpperCase()} — `));

const badge = (m: OntologyMatch) => html`<span class="onto-match onto-${m}" title="${MATCH[m].text}">${MATCH[m].sign} ${MATCH[m].label}</span>`;

// The vocabulary numbers (280): for each vocabulary and kind of entry, how many have a number — exact or only close
const TYPE_NAMES: Record<string, string> = { movement: 'movements', place: 'places', polity: 'states and territories' };
function vocabularies(rows: OntologyVocabulary[]): Html {
  if (!rows.length) return html``;
  const percent = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)} %` : '—');
  return html`<section class="onto-kind" id="vocabularies"><h2>Vocabularies</h2>
    <p class="muted">The model says what kind of thing an entry is; a vocabulary says which thing. Terms, movements and
      places carry their numbers in the Getty <i>Art &amp; Architecture Thesaurus</i> (AAT), the Getty <i>Thesaurus of
      Geographic Names</i> (TGN) and Iconclass, the classification of subjects. A number is an exact match (the same
      concept) or a close, broader, narrower or related one — shown on the entry under “Reference records”. Numbers are
      taken only where they are certain: from the entry's Wikidata item and checked against the vocabulary, or found by
      name in the Getty vocabularies with a single fitting record.</p>
    <table class="onto-table onto-vocab"><thead><tr><th>Vocabulary</th><th>Entries</th><th class="num">With a number</th><th class="num">Exact</th><th class="num">Share</th></tr></thead><tbody>
    ${rows.map((r, i) => html`<tr class="${i && rows[i - 1].authority === r.authority ? 'onto-more' : ''}">
      <td>${i && rows[i - 1].authority === r.authority ? '' : html`<b>${r.name}</b>`}</td>
      <td>${r.category ? `${r.category} (glossary)` : TYPE_NAMES[r.type] ?? r.type}</td>
      <td class="num">${r.numbered} of ${r.entries}</td><td class="num">${r.exact}</td>
      <td class="num"><span class="onto-share" style="--share:${r.entries ? r.numbered / r.entries : 0}"></span> ${percent(r.numbered, r.entries)}</td></tr>`)}
    </tbody></table></section>`;
}

// Linked Art (API /v1/linked-art/…): every entry as a JSON-LD document built on this model
const linkedArt = (): Html => html`<section class="onto-kind" id="linked-art"><h2>Linked Art</h2>
  <p class="muted">Every entry can also be read as a <a href="https://linked.art/" rel="noopener" target="_blank">Linked Art</a>
    document: JSON-LD after CIDOC CRM, the format museums such as the Getty, the Rijksmuseum and Yale exchange their
    collections in. It is built from the same record as the entry's page and says no more than the page: names, makers and
    dates, materials and sizes, the holder and its number, the recorded changes of ownership, what a work shows, a place's
    position, a term's broader terms. Other entries are linked by their own documents, terms with an exact AAT number by
    the AAT, equivalents by Wikidata and the authority files. Each entry's page links its document under “Reference records”.</p>
  <table class="onto-table"><thead><tr><th>Entries</th><th>Linked Art</th><th>Address</th></tr></thead><tbody>
    ${[['Artworks', 'HumanMadeObject (a group of works: Set; what it shows: VisualItem)', 'object/…, set/…, visual/…'],
      ['Artists and people', 'Person (a group of artists: Group)', 'person/…, group/…'], ['Institutions, states', 'Group', 'group/…'],
      ['Places', 'Place', 'place/…'], ['Glossary terms, periods and movements', 'Type (materials: Material)', 'concept/…'],
      ['Events', 'Activity', 'event/…'], ['Literary works, sources', 'LinguisticObject', 'text/…']]
      .map(([a, b, c]) => html`<tr><td>${a}</td><td>${b}</td><td><code>${BASE}/linked-art/${c}</code></td></tr>`)}
  </tbody></table></section>`;

export function ontologyPage(main: HTMLElement) {
  document.title = 'Data model and ontology · Art History';
  render(main, html`<section class="page ontology"><h1>Data model and ontology</h1><p class="muted">Loading…</p></section>`);
  getOntology().then((o) => {
    const scheme = Object.fromEntries(o.schemes.map((s) => [s.code, s]));
    const total = o.elements.length;
    const order: OntologyMatch[] = ['exact', 'close', 'broader', 'narrower', 'related', 'own'];
    const section = ([kind, title, intro]: [string, string, string]): Html => {
      const rows = o.elements.filter((e) => e.kind === kind);
      if (kind !== 'provenance_status') rows.sort((a, b) => name(a).localeCompare(name(b), 'en'));   // by the name shown, not the code
      if (!rows.length) return html``;
      return html`<section class="onto-kind" id="${kind.replace(/_/g, '-')}"><h2>${title} <span class="muted">(${rows.length})</span></h2>
        ${intro ? html`<p class="muted">${intro}</p>` : ''}
        <table class="onto-table"><thead><tr><th>Here</th><th>Match</th><th>Standard</th><th>Note</th></tr></thead><tbody>
        ${rows.flatMap((e) => e.mappings.map((m, i) => html`<tr class="${i ? 'onto-more' : ''}">
          <td>${i ? '' : html`<b>${name(e)}</b>`}</td>
          <td>${badge(m.match)}</td>
          <td>${m.target ? html`<span class="onto-scheme">${scheme[m.scheme]?.name ?? m.scheme}</span>
              ${m.uri ? html`<a href="${m.uri}" rel="noopener" target="_blank">${m.target}</a>` : m.target}
              ${m.path ? html`<div class="onto-path">${m.path}</div>` : ''}` : html`<span class="muted">—</span>`}</td>
          <td>${m.note ?? ''}</td></tr>`))}
        </tbody></table></section>`;
    };
    render(main, html`<section class="page ontology">
      <h1>Data model and ontology</h1>
      <p class="lead">The database has its own model: kinds of entries, relationships and value lists that grew with the
        project. This page says, for each of them, which concept of an established standard it corresponds to and how
        closely, and where there is none. Data exchanged with museums and archives can be translated through it.</p>
      <div class="onto-summary">
        <div class="onto-bar" role="img" aria-label="${order.filter((m) => o.counts[m]).map((m) => `${o.counts[m]} ${MATCH[m].label}`).join(', ')}">
          ${order.filter((m) => o.counts[m]).map((m) => html`<span class="onto-${m}" style="flex:${o.counts[m]}"></span>`)}</div>
        <p>${total} elements, each counted by its best match:
          ${order.filter((m) => o.counts[m]).map((m, i) => html`${i ? ' · ' : ''}${badge(m)} ${o.counts[m]}`)}</p>
        <ul class="onto-legend">${order.map((m) => html`<li>${badge(m)} ${MATCH[m].text}</li>`)}</ul>
      </div>
      ${o.unmapped.length ? html`<p class="onto-unmapped">Not mapped yet: ${o.unmapped.map((u) => `${u.element} (${u.kind.replace(/_/g, ' ')})`).join(', ')}</p>` : ''}
      <nav class="onto-toc">${KINDS.filter(([k]) => o.elements.some((e) => e.kind === k)).map(([k, t]) => html`<a href="#${k.replace(/_/g, '-')}">${t}</a>`)}${o.vocabularies?.length ? html`<a href="#vocabularies">Vocabularies</a>` : ''}<a href="#linked-art">Linked Art</a></nav>
      ${KINDS.map(section)}
      ${vocabularies(o.vocabularies ?? [])}
      ${linkedArt()}
      <section class="onto-kind" id="standards"><h2>The standards</h2><dl class="onto-schemes">
        ${o.schemes.map((s) => html`<dt><a href="${s.url}" rel="noopener" target="_blank">${s.name}</a>${s.version ? ` ${s.version}` : ''}</dt><dd>${s.note ?? ''}</dd>`)}
      </dl></section>
    </section>`);
  }).catch((err) => showError(main, err));
}
