// Detail pages: the fact rows per type (dates, makers, collection, numbers …), their source markers, the work's web page.
import {
  countryLink, countryName, creatorsOf, dateLabel, displayName, href, personDates, personWhat, ROLE_LABEL, otherNames, html, link, nameSpan, polityWithToday, previewImg, trusted, type Html,
} from '../html';
import type {
  EraDate, EraPart,
  Artwork, ArtistGroup, Attribution, Citation, DateRange, GroupKind, GroupMember, CreatorRef, EntityType, ArtworkSummary, Country, Dimensions, Entity, Image, KindRef, Literature, PartDimensions, Phase, PolityLink, SourceNotes, Term,
} from '../types';
import { partsGrid } from '../series';
import { STATUS_LABEL } from '../catalog';
import { cite } from '../cite';
import { backlinks, lastRecordedStep, provenanceSection, uncertain } from './detail-sections';

/** API 253: a source's contents and summaries — written with AI, published by the owner after proofreading; in the
 *  source's language (lang on the section). Chapters fold, the contents too when long. */
function sourceNotesSection(n: SourceNotes): Html {
  const lang = n.lang === 'de' ? 'de' : 'en';
  return html`<section class="source-notes" lang="${lang}"><h2>${lang === 'de' ? 'Zusammenfassung' : 'Summary'}</h2>
    ${n.summary_html ? html`<div class="text">${trusted(n.summary_html)}</div>` : ''}
    ${n.toc.length ? html`<details class="source-toc"${n.toc.length <= 25 ? ' open' : ''}><summary>${lang === 'de' ? 'Inhalt' : 'Contents'}</summary>
      <ol>${n.toc.map((t) => html`<li class="toc-l${String(Math.min(t.level || 1, 4))}"><span>${t.title}</span>${t.page != null && t.page !== '' ? html`<span class="toc-page">${String(t.page)}</span>` : ''}</li>`)}</ol></details>` : ''}
    ${n.chapters.length ? html`<details class="source-chapters"><summary>${lang === 'de' ? 'Kapitel für Kapitel' : 'Chapter by chapter'} <span class="muted">${String(n.chapters.length)}</span></summary>
      ${n.chapters.map((c) => html`<h3>${c.title}${c.pages ? html` <span class="muted small">${c.pages}</span>` : ''}</h3>${c.summary_html ? html`<div class="text">${trusted(c.summary_html)}</div>` : ''}`)}</details>` : ''}
    <p class="muted small">${lang === 'de' ? `Mit KI verfasst, geprüft und veröffentlicht am ${n.released}.` : `Written with AI, proofread and published on ${n.released}.`}</p>
  </section>`;
}

export type Fact = [label: string, value: Html | string | null | undefined | false];

/**
 * An artwork's date; with a design earlier than the making (API 074: a print pulled, a cast made later) both —
 * "designed 1893–1894, printed 1921".
 */
/** "destroyed · May 1945 — burnt in the Friedrichshain flak tower" (API 103); null while extant. */
function fateFact(e: Artwork): Html | null {
  const f = e.fate;
  if (!f) return null;
  return html`<span class="tag tag-fate tag-fate-${f.status}">${f.label}</span>${f.date ? ` ${f.date.label}` : ''}${f.note ? html` — ${f.note}` : ''}`;
}

/** "unfinished · 1918 — at the artist's death" (API 172); null when finished as far as known. */
function completionFact(e: Artwork): Html | null {
  const c = e.completion;
  if (!c) return null;
  return html`<span class="tag tag-completion">${c.label}</span>${c.date ? ` ${c.date.label}` : ''}${c.note ? html` — ${c.note}` : ''}`;
}

/** "forgery · 2010 — exposed by pigment analysis" / "attribution disputed" (API 175); null when no doubts are known. */
function authenticityFact(e: Artwork): Html | null {
  const a = e.authenticity;
  if (!a) return null;
  return html`<span class="tag tag-authenticity tag-${a.status}">${a.label}</span>${a.date ? ` ${a.date.label}` : ''}${a.note ? html` — ${a.note}` : ''}`;
}
/** "stolen · 19 October 2025 — from the Galerie d'Apollon", linked to its provenance step (API 175). */
function stolenFact(e: Artwork): Html | null {
  const st = e.stolen;
  if (!st) return null;
  return html`<span class="tag tag-stolen">stolen</span>${st.date ? ` ${st.date.label}` : ''}${st.note ? html` — ${st.note}` : ''} · <a href="#provenance-${String(st.provenance_id)}">in the provenance</a>`;
}

// a span of years (API 135): worked on over the whole time, or made at some point in it — said only where the label
// itself doesn't ("c. 1882", "1880s" say it already)
function spanNote(e: Artwork): string {
  if (!e.created || e.created.from_year === e.created.to_year) return '';
  if (e.created_span === 'duration') return ' (worked on over these years)';
  return e.created_span === 'uncertain' && /^\d{3,4}\s*[–-]\s*\d{3,4}$/.test(e.created.label ?? '') ? ' (made at some point in these years)' : '';
}

// a date also in the calendar of the entry's country (API 185): "c. 1831 · Tenpō 2 天保2年 · 辛卯"
const ERA_LANG = { jp: 'ja', kr: 'ko', cn: 'zh-Hant' } as const;
const ERA_NAME = { jp: 'Japanese era', kr: 'Korean reign year', cn: 'Chinese reign era' } as const;
/** "Bunsei 13 – Tenpō 3" with each era name linked to its glossary entry (API 187). */
function eraNames(p: EraPart): Html {
  let rest = p.label;
  const out: (Html | string)[] = [];
  for (const x of p.eras ?? []) {
    const at = rest.indexOf(x.name);
    if (at < 0 || !x.term) continue;
    out.push(rest.slice(0, at), link('term', x.term, x.name));
    rest = rest.slice(at + x.name.length);
  }
  out.push(rest);
  return html`${out}`;
}
export function withEra(text: string | null | undefined, era: EraDate | undefined): Html | string | null | undefined {
  if (!text || !era) return text;
  const lang = ERA_LANG[era.calendar];
  const parts = era.parts.map((p, i) => html`${i ? ' · ' : ''}${eraNames(p)} <span lang="${lang}"${p.hangul ? html` title="${p.native}"` : ''}>${p.hangul ?? p.native}</span>${p.line ? html` <span class="muted">(${p.line})</span>` : ''}`);
  const title = `${ERA_NAME[era.calendar]}${era.approx ? ' — the day is close to the lunar new year: perhaps the year before' : ''}`;
  return html`${text}<span class="era" title="${title}"> · ${era.approx ? '≈ ' : ''}${parts}${era.sexagenary ? html` · <span lang="${lang}">${era.sexagenary}</span>` : ''}</span>`;
}

function dateFact(e: Artwork): string | null {
  if (!e.conceived) return e.created ? `${dateLabel(e.created)}${spanNote(e)}` : null;
  const kind = `${e.kind ?? ''} ${e.medium ?? ''}`.toLowerCase();
  const made = /print|woodcut|woodblock|engraving|etching|lithograph|aquatint|mezzotint|ukiyo|holzschnitt|radierung|druck/.test(kind) ? 'printed'
    : /bronze|cast|guss/.test(kind) ? 'cast' : 'made';
  return e.created ? `designed ${e.conceived.label}, ${made} ${e.created.label}` : `designed ${e.conceived.label}`;
}

/**
 * Polity rows ("Soviet Union 1922–1991 (today Ukraine)") for one kind of link; null when there are none.
 * Without polities, today's country stands on its own under `fallback`.
 */
function polityFacts(e: { country: Country | null; polities: PolityLink[] }, rel: PolityLink['relationship'], label: string, fallback: string): Fact[] {
  const links = e.polities.filter((p) => p.relationship === rel);
  if (links.length) return [[label, html`${links.map((p, i) => html`${i ? html`<br>` : ''}${polityWithToday(p, e.country)}`)}`]];
  return [[fallback, e.country ? html`${countryLink(e.country)}${e.country.place && e.country.source === 'place' ? html` <span class="muted">(${e.country.place.name})</span>` : ''}` : null]];
}

/** "24.5 × 36.8 cm (image)" for the work itself, then one line per further measured part ("Mount: 180 × 95.5 cm"). */
function dimensionsFact(main: Dimensions | null, parts: PartDimensions[]) {
  const first = main?.label ? html`${main.label}${main.note ? html` <span class="muted">(${main.note})</span>` : ''}` : null;
  const rest = parts.filter((p) => p.label);
  if (!first && !rest.length) return null;
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  // a part that is a glossary term (API 134: frame, mount …) links to it
  const part = (p: PartDimensions) => (p.term ? link('term', p.term.slug, cap(p.term.name)) : cap(p.part));
  return html`${first ?? ''}${rest.map((p, i) => html`${first || i ? html`<br>` : ''}<span class="dim-part">${part(p)}:</span> ${p.label}`)}`;
}

const refs = (type: Parameters<typeof link>[0], items: KindRef[]) =>
  items.length ? html`${items.map((r, i) => html`${i ? ', ' : ''}${link(type, r.slug, r.name)}`)}` : null;

// the terms directly under a glossary term (API 145), each with its short definition
const narrowerTerms = (terms: Term['narrower']) => (terms.length
  ? html`<section class="narrower-terms"><h2>Narrower terms</h2><ul class="plain-list">${terms.map((t) =>
    html`<li>${link('term', t.slug, t.name)}${t.definition ? html` <span class="muted">— ${t.definition}</span>` : ''}</li>`)}</ul></section>`
  : null);

// a building's history (API 169): its phases in order — when, what, which parts, who (role, patron), the text
const PHASE_LABEL: Record<Phase['kind'], string> = {
  construction: 'Construction', extension: 'Extension', alteration: 'Rebuilding', completion: 'Completion', restoration: 'Restoration',
  damage: 'Damage', destruction: 'Destruction', demolition: 'Demolition', reconstruction: 'Reconstruction', other: '',
};
const phasesSection = (phases: Phase[]) => (phases.length
  ? html`<section class="phases" id="building-history"><h2>Building history</h2><ol class="phase-list">${phases.map((p) => html`<li class="phase phase-${p.kind}">
      <div class="phase-when">${p.period ? p.period.label : ''}</div>
      <div class="phase-what"><b>${p.title}</b>${PHASE_LABEL[p.kind] ? html` <span class="tag">${PHASE_LABEL[p.kind]}</span>` : ''}
        ${p.part ? html`<div class="muted small">${p.part}</div>` : ''}
        ${p.people.length ? html`<div class="phase-people">${p.people.map((w, i) => html`${i ? ' · ' : ''}${link(w.type, w.slug, w.name)}${w.role || w.patron ? html` <span class="muted">(${[w.role, w.patron && !w.role ? 'patron' : null].filter(Boolean).join(', ')})</span>` : ''}`)}</div>` : ''}
        ${p.notes_html ? html`<div class="prose phase-text">${trusted(p.notes_html)}</div>` : ''}</div></li>`)}</ol></section>`
  : null);

/**
 * An artist's works, each with its picture at its own proportions (owner 2026-11-02: "really important to an artist"):
 * the picture beside its title, date and type; a very wide work (more than WIDE × as wide as high — Monet's Two Willows)
 * on a line of its own, the text below. The shape is known once the picture has loaded (wireWorkPictures in detail.ts).
 */
const worksGallery = (works: ArtworkSummary[], heading: Html | string = 'Artworks') => html`<section class="artist-works"><h2>${heading} <span class="muted small">${String(works.length)}</span></h2>
  <ul class="work-list">${works.map((w) => html`<li class="work-row${previewImg(w.image_url, w.slug, 500) ? '' : ' no-picture'}">
    ${previewImg(w.image_url, w.slug, 500) ? html`<a class="work-picture" href="${href('artwork', w.slug)}" tabindex="-1" aria-hidden="true">${previewImg(w.image_url, w.slug, 500)}</a>` : ''}
    <div class="work-text">${link('artwork', w.slug, w.title)}
      ${w.created || w.kind ? html`<div class="muted small">${[w.created?.label, w.kind].filter(Boolean).join(' · ')}</div>` : ''}
      ${w.co_creator ? html`<span class="tag">co-creator${w.role ? ` · ${w.role}` : ''}</span>` : ''}</div>
  </li>`)}</ul></section>`;

// Groups of artists (API 276): a group's members with their years; the groups a member belonged to, and their works
// under the group's name — the member is not credited with them
const GROUP_LABEL: Record<GroupKind, string> = { duo: 'Artist duo', collective: 'Artist collective', workshop: 'Workshop', family: 'Family of artists' };
const yearsOf = (p: { period: DateRange | null; role: string | null }) => [p.role, p.period?.label].filter(Boolean).join(', ');
const membersFact = (list: GroupMember[] | undefined) => (list && list.length
  ? html`${list.map((m, i) => html`${i ? ', ' : ''}${link(m.type, m.slug, m.name)}${yearsOf(m) ? html` <span class="muted">(${yearsOf(m)})</span>` : ''}`)}` : null);
const groupsFact = (list: ArtistGroup[] | undefined) => (list && list.length
  ? html`${list.map((g, i) => html`${i ? ', ' : ''}${link('artist', g.slug, g.name)}${yearsOf(g) ? html` <span class="muted">(${yearsOf(g)})</span>` : ''}`)}` : null);
const groupGalleries = (list: ArtistGroup[] | undefined) => (list ?? []).filter((g) => g.artworks.length)
  .map((g) => worksGallery(g.artworks, html`As part of ${link('artist', g.slug, g.name)}`));

const artworkList = (works: ArtworkSummary[], withCreator: boolean) => html`<ul class="plain-list">${works.map((w) => html`<li>
  ${link('artwork', w.slug, w.title)}${w.created ? html` <span class="muted">${w.created.label}</span>` : ''}
  ${withCreator && w.creator ? html` · ${link('artist', w.creator.slug, w.creator.name)}` : ''}
  ${w.co_creator ? html`<span class="tag">co-creator${w.role ? ` · ${w.role}` : ''}</span>` : ''}
</li>`)}</ul>`;

/**
 * Does the attribution name the creator itself ("Workshop of Rubens", "Rembrandt and workshop")? Else it is only the
 * qualifier ("Workshop of", "Circle of", "Attributed to" — as the Kunsthaus gives them) and the name goes after it.
 */
const namesCreator = (label: string, name: string) => {
  const words = new Set(label.toLowerCase().split(/[^\p{L}]+/u));
  return name.toLowerCase().split(/[^\p{L}]+/u).some((w) => w.length >= 4 && words.has(w));
};
/** The current attribution (API 278); undefined from an older answer. */
const currentAttribution = (e: Artwork) => e.attributions?.find((a) => a.status === 'current');
/**
 * How the label and the creator's name go together: the label naming the creator stands as it is ("Workshop of Rubens");
 * a bare qualifier ("Workshop of") goes before the name; a label of the creator's own work that names someone else
 * ("copy after Vincent van Gogh" on Judith Gérard's copy — qualifier "by", API 278) after the name, in brackets.
 */
type Wording = 'label' | 'before' | 'after';
function wording(e: Artwork, label: string, name: string): Wording {
  if (namesCreator(label, name)) return 'label';
  const cur = currentAttribution(e);
  return cur && cur.qualifier === 'by' && cur.label === label ? 'after' : 'before';
}
/** "Workshop of Francisco Goya" from the qualifier "Workshop of"; a label naming the creator as it is. */
const attributed = (e: Artwork, label: string, name: string) => {
  const w = wording(e, label, name);
  return w === 'label' ? label : w === 'before' ? `${label} ${name}` : `${name} (${label})`;
};

/**
 * Who made it, one per line: the main creator first, then co-creators with their part ("landscape").
 * An attribution ("Workshop of Rubens") stands instead of the main creator's name, linked to the creator — a bare
 * qualifier ("Workshop of") before the linked name; without a creator it stands on its own.
 */
function creatorsFact(e: Artwork): Html | string | null {
  const all = creatorsOf(e);
  const label = e.attribution_label;
  const name = (c: CreatorRef) => {
    if (!c.main || !label) return link('artist', c.slug, c.name);
    const w = wording(e, label, c.name);
    return w === 'label' ? link('artist', c.slug, label) : w === 'before' ? html`${label} ${link('artist', c.slug, c.name)}`
      : html`${link('artist', c.slug, c.name)} <span class="muted">(${label})</span>`;
  };
  // the current attribution's own doubts, author and sources (API 278) after the main creator
  const cur = currentAttribution(e);
  const about = cur ? html`${uncertain(cur.certainty)}${cur.attributed_by || cur.period ? html` <span class="muted small">— ${[cur.attributed_by, cur.period?.label].filter(Boolean).join(', ')}</span>` : ''}${cite(cur.sources, e.bibliography)}` : '';
  const lines = all.map((c) => html`${name(c)}${c.role ? html` <span class="muted">(${c.role})</span>` : ''}${uncertain(c.certainty)}${c.main ? about : ''}`);
  if (e.attribution_label && !all.some((c) => c.main)) lines.unshift(html`${e.attribution_label}${about}`);
  return lines.length ? html`${lines.map((l, i) => html`${i ? html`<br>` : ''}${l}`)}` : null;
}

/** "the Kunsthaus Zürich", but "The Metropolitan Museum of Art" as it is. */
const withArticle = (name: string) => (/^the\s/i.test(name) ? '' : 'the ');

/**
 * Where the work is, as a credit line: the holding institution, or — on loan — the lender (the provenance's last recorded step)
 * "Foundation E.G. Bührle Collection, on loan to the Kunsthaus Zürich since 2021" (migration 048).
 */
function collectionFact(e: Artwork): Html | null {
  if (!e.institution) return null;
  const holder = link('institution', e.institution.slug, e.institution.name);
  if (!e.on_loan) return holder;
  const last = lastRecordedStep(e.provenance);
  const owner = last?.owner ? link(last.owner.type, last.owner.slug, last.owner.name) : last?.owner_label ?? last?.owner_name ?? null;
  const since = e.on_loan_since ? html` since ${e.on_loan_since.label}` : '';
  return owner
    ? html`${owner}, on loan to ${withArticle(e.institution.name)}${holder}${since}`
    : html`On loan to ${withArticle(e.institution.name)}${holder}${since}`;
}

const ATTRIBUTION_STATUS: Record<string, string> = { alternative: 'also', former: 'formerly', rejected: 'rejected' };
/**
 * Other readings held today, former and rejected attributions (API 278), one per line: "formerly · Attributed to
 * Giorgione — Gustav Glück, 1900–1968 [sources]"; null when there are none.
 */
function otherAttributionsFact(e: Artwork): Html | null {
  const others = (e.attributions ?? []).filter((a) => a.status !== 'current');
  if (!others.length) return null;
  const who = (a: Attribution) => (a.artist ? (a.label === a.artist.name ? link('artist', a.artist.slug, a.artist.name)
    : namesCreator(a.label, a.artist.name) ? link('artist', a.artist.slug, a.label) : html`${a.label} (${link('artist', a.artist.slug, a.artist.name)})`) : html`${a.label}`);
  return html`${others.map((a, i) => html`${i ? html`<br>` : ''}<span class="tag tag-attribution tag-${a.status}">${ATTRIBUTION_STATUS[a.status]}</span>
    ${a.status === 'rejected' ? html`<s>${who(a)}</s>` : who(a)}${uncertain(a.certainty)}${a.attributed_by || a.period ? html` <span class="muted small">— ${[a.attributed_by, a.period?.label].filter(Boolean).join(', ')}</span>` : ''}${cite(a.sources, e.bibliography)}`)}`;
}

/**
 * The inventory number of the institution where it is, then the further numbers, each with whose number it is:
 * "Inventory no. 18 (Foundation E.G. Bührle Collection)", "Rewald (catalogue raisonné) 658" — a further number with the
 * markers of its own sources.
 */
function numberFacts(e: Artwork): Fact[] {
  const more = e.numbers ?? [];
  const whose = (i: { slug: string; name: string } | null, type: 'institution' | 'source') => (i ? html` <span class="muted">(${link(type, i.slug, i.name)})</span>` : '');
  return [
    ['Inventory no.', e.inventory_number ? html`${e.inventory_number}${more.length ? whose(e.institution, 'institution') : ''}` : null],
    ...more.map((n): Fact => [n.label ?? (n.source ? 'Catalogue no.' : n.institution ? 'Inventory no.' : 'Number'),
      html`${n.number}${whose(n.institution, 'institution')}${whose(n.source, 'source')}${cite(n.sources, e.bibliography)}`]),  // each its own sources (API 081)
  ];
}

// The work's own page elsewhere (the museum's object page …): the way to see it when we have no free image.
// Named after the holding institution, else the site's domain; "accessed" like a citation (the link may move).
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// Not the holder's own page (API 263, owner 2026-12-02): the visitor sees what kind of link it is before clicking —
// a state heritage register's record ("View the heritage record") or a portal's ("View at Deutsche Digitale Bibliothek"),
// with a line naming the site and saying that the holder has no page of its own for the work.
export interface WebPage { url: string; where: string; accessed: string | null; site: NonNullable<Artwork['web_site']> | null; holder: string | null }
export function webPage(e: Entity): WebPage | null {
  if (e.type !== 'artwork' || !e.web_url || !/^https?:\/\//.test(e.web_url)) return null;
  let host = e.web_url;
  try { host = new URL(e.web_url).hostname.replace(/^www\./, ''); } catch { /* keep the link as written */ }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e.web_url_accessed ?? '');
  const site = e.web_site ?? null;
  return { url: e.web_url, where: site ? site.name : e.institution?.name ?? host, accessed: m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : null,
    site, holder: e.institution?.name ?? null };
}
/**
 * The other web page (API 250): a good page about the work that is not its holder's — "View at …" stays for the
 * holder's own page (owner 2026-11-13). Without one: the note that no online page of the holder could be found.
 * Shown right below the buttons at the top, beside the link it complements (owner 2026-12-01; was below the text).
 */
export function otherWebPage(e: Entity) {
  if (e.type !== 'artwork' || !e.other_web_url || !/^https?:\/\//.test(e.other_web_url)) return '';
  let site = e.other_web_name || e.other_web_url;
  if (!e.other_web_name) { try { site = new URL(e.other_web_url).hostname.replace(/^www\./, ''); } catch { /* as written */ } }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e.other_web_accessed ?? '');
  const what = e.other_web_note || 'This work';
  return html`<p class="other-web">${e.web_url ? '' : html`<span class="muted">No online page of the museum or collection holding it could be found.</span> `}${what} ${e.web_url ? 'also ' : ''}at
    <a href="${e.other_web_url}" target="_blank" rel="noopener">${site} ↗</a>${m ? html` <span class="muted small">(link accessed ${String(Number(m[3]))} ${MONTHS[Number(m[2]) - 1]} ${m[1]})</span>` : ''}.</p>`;
}
export function webPageLink(w: WebPage) {
  const label = w.site?.kind === 'heritage_register' ? 'View the heritage record' : `View at ${w.where}`;
  const title = w.site ? `${w.site.name}${w.site.note ? ` — ${w.site.note}` : ''}` : null;
  return html`<a class="button-link web-link${w.site ? ` web-${w.site.kind}` : ''}" href="${w.url}" target="_blank" rel="noopener"${title ? html` title="${title}"` : ''}>${label} ↗</a>`;
}
/** What the link is when it is not the holder's page: "A record in Japan's database of designated cultural properties
 * (Agency for Cultural Affairs) — Hōryū-ji Temple has no page of its own for it." */
export function webKindNote(w: WebPage) {
  if (!w.site) return '';
  const what = w.site.kind === 'heritage_register' ? 'A heritage register’s record' : 'A portal record';
  const where = w.site.note ? `${w.site.note} (${w.site.name})` : w.site.name;
  const whose = w.holder ? `${w.holder} has` : 'the holder has';
  return html`<span class="muted small web-kind">${what} — ${where}; ${whose} no page of its own for it.</span>`;
}
export const accessedNote = (w: { accessed: string | null }) => (w.accessed ? html`<span class="muted small web-accessed">link accessed ${w.accessed}</span>` : '');

export function factsFor(e: Entity): { title: string; subtitle: string; facts: Fact[]; text: string | null; images: Image[]; extra: Html[]; lead?: string | null; leadHtml?: string | null } {
  switch (e.type) {
    case 'artist':
      return {
        title: e.name, subtitle: [e.group_kind ? GROUP_LABEL[e.group_kind] : '', personDates(e)].filter(Boolean).join(' · '),
        text: e.biography_html, images: e.images,
        facts: [
          ['Born', withEra(dateLabel(e.birth), e.eras?.birth)], ['Died', withEra(dateLabel(e.death), e.eras?.death)],
          ['Active', e.birth || e.death ? '' : dateLabel(e.active)],  // API 147: dates of life unknown
          ['Members', membersFact(e.members)],
          ['Member of', groupsFact(e.groups)],
          ...polityFacts(e, 'nationality', 'Nationality', 'Country of birth'),
          ['Born as', otherNames(e, (n) => cite(n.sources, e.bibliography), (n) => n.kind === 'birth')],
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography), (n) => n.kind !== 'birth')],
        ],
        extra: [...(e.artworks.length ? [worksGallery(e.artworks)] : []), ...groupGalleries(e.groups)],
      };
    case 'artwork': {
      const coCreators = creatorsOf(e).filter((c) => !c.main);
      const byline = [e.creator ? (e.attribution_label ? attributed(e, e.attribution_label, e.creator.name) : e.creator.name) : e.attribution_label, ...coCreators.map((c) => c.name)];
      return {
        title: displayName(e).text, // an official translation preferred, an own one in [brackets]
        // destroyed or lost (API 103): said at once, under the title — "…, c. 1817 · destroyed 1945"
        subtitle: [[...byline, e.created?.label].filter(Boolean).join(', '), e.completion?.status === 'unfinished' ? 'unfinished' : null,
          e.authenticity ? e.authenticity.label : null, e.stolen ? ['stolen', e.stolen.date?.label].filter(Boolean).join(' ') : null,
          e.fate ? [e.fate.label, e.fate.date?.label].filter(Boolean).join(' ') : null].filter(Boolean).join(' · '),
        text: e.description_html, images: e.images,
        facts: [
          [creatorsOf(e).length > 1 ? 'Artists' : 'Artist', creatorsFact(e)],
          ['Other attributions', otherAttributionsFact(e)],
          ['Date', withEra(dateFact(e), e.eras?.created)],
          ['Completion', completionFact(e)],
          ['Authenticity', authenticityFact(e)],
          ['Stolen', stolenFact(e)],
          ['Fate', fateFact(e)],
          // glossary terms (API 071): linked to their entries, which explain them and carry the translations
          ['Type', e.kind_term ? link('term', e.kind_term.slug, e.kind ?? e.kind_term.name) : e.kind],
          ['Medium', e.medium],
          ['Materials', e.materials.length ? html`${e.materials.map((m, i) => {
            const t = (e.material_terms ?? []).find((x) => x.name === m);
            return html`${i ? ', ' : ''}${t ? link('term', t.slug, m) : m}`;
          })}` : null],
          ['Dimensions', dimensionsFact(e.dimensions, e.other_dimensions ?? [])],
          ...polityFacts(e, 'created_in_polity', 'Made in', 'Country of origin'),
          ['Collection', collectionFact(e)],
          ...numberFacts(e),
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography))],
        ],
        extra: [partsGrid(e), phasesSection(e.phases ?? []), provenanceSection(e.provenance ?? [], e.bibliography, e.provenance_status, e.sources?.provenance_status, e.provenance_coverage, e.fate, e.sources?.fate, e.completion)].filter((x): x is Html => !!x),
      };
    }
    case 'place':
      return {
        // what it is: the precise designation ("canton of Switzerland", API 158), else the kind
        // … and where places share its name, what sets this one apart (API 162): "municipal borough · in Cambridgeshire"
        title: e.name, subtitle: [e.designation ?? e.kind, e.qualifier && ![e.designation, e.kind].includes(e.qualifier) ? `in ${e.qualifier}` : null, e.country_code].filter(Boolean).join(' · '), text: e.description_html, images: [],
        facts: [
          ['Existed', e.existed?.label ?? null],   // a dissolved unit, a merged city (API 159)
          // the states it belonged to over time (API 161), each with its years; inherited ones say from where
          ['Belonged to', e.polities?.length ? html`${e.polities.map((x, i) => html`${i ? ' · ' : ''}${link('polity', x.polity.slug, x.polity.name)}${x.period?.label ? html` <span class="muted">${x.period.label}</span>` : ''}`)}` : null],
          ['Part of', refs('place', [...e.ancestors].reverse())],
          // the division its point lies in (Natural Earth), when it isn't among the places it is part of already
          ['Region', e.within && !e.ancestors.some((a) => a.name === e.within!.name) ? e.within.name : null],
          // along a road or river: numbered in order (the Tōkaidō's stations 1–53), as on its map
          ['Includes', e.children.some((c) => c.number) ? html`<ol class="along-list">${e.children.map((c) => html`<li value="${String(c.number ?? '')}">${link('place', c.slug, c.name)}</li>`)}</ol>`
            : refs('place', e.children)],
          ['Institutions', refs('institution', e.institutions)],
          ['Coordinates', e.location ? `${e.location.coordinates[1].toFixed(4)}, ${e.location.coordinates[0].toFixed(4)}` : null],
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography))],
        ],
        extra: [],
      };
    case 'movement':
      return {
        title: e.name, subtitle: [e.kind, e.period?.label].filter(Boolean).join(' · '), text: e.description_html, images: [],
        facts: [
          ['Period', dateLabel(e.period)],
          ['Part of', refs('movement', [...e.ancestors].reverse())],
          ['Includes', refs('movement', e.children)],
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography))],
        ],
        extra: [],
      };
    case 'institution':
      return {
        title: e.name, subtitle: [e.kind, e.place?.name].filter(Boolean).join(' · '), text: e.description_html, images: e.images,
        facts: [
          ['Founded', dateLabel(e.founded)],
          ['Closed', dateLabel(e.dissolved ?? null)],
          ['Address', e.address],
          ['Location', e.place ? html`${link('place', e.place.slug, e.place.name)}${e.country ? html`, ${countryLink(e.country)}` : ''}` : null],
          ...(e.polities.some((p) => p.relationship === 'located_in_polity') ? polityFacts(e, 'located_in_polity', 'Historically in', '') : []),
          ['Website', e.website_url ? html`<a href="${e.website_url}" target="_blank" rel="noopener">${e.website_url.replace(/^https?:\/\/(www\.)?/, '')}</a>` : null],
          // its online collection: one click to search its holdings (owner 2026-11-06)
          ['Online collection', e.collection_url ? html`<a class="collection-link" href="${e.collection_url}" target="_blank" rel="noopener">Search the collection ↗</a>` : null],
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography))],
        ],
        extra: e.artworks.length ? [html`<section><h2>Artworks in the collection</h2>${artworkList(e.artworks, true)}</section>`] : [],
      };
    case 'person':
      return {
        title: e.name, subtitle: [personDates(e), personWhat(e)].filter(Boolean).join(' · '),
        text: e.description_html, images: e.images ?? [],
        facts: [
          ['Born', withEra(dateLabel(e.birth), e.eras?.birth)], ['Died', withEra(dateLabel(e.death), e.eras?.death)],
          ['Active', e.birth || e.death ? '' : dateLabel(e.active)],
          ['Kind', e.kind && e.kind !== 'person' ? e.kind : null],
          ['Occupations', e.occupations.length ? e.occupations.join(', ') : null],
          ['Roles', e.roles.length ? e.roles.map((r) => ROLE_LABEL[r] ?? r).join(', ') : null],
          ['Member of', groupsFact(e.groups)],
          ...polityFacts(e, 'nationality', 'Nationality', 'Country of birth'),
          ['Born as', otherNames(e, (n) => cite(n.sources, e.bibliography), (n) => n.kind === 'birth')],
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography), (n) => n.kind !== 'birth')],
        ],
        extra: groupGalleries(e.groups),
      };
    case 'source':
      return {
        title: e.siglum || e.name, subtitle: ['Bibliography', e.kind, e.primary_source ? 'primary source' : null].filter(Boolean).join(' · '),
        leadHtml: e.citation, text: e.description_html, images: [],
        facts: [
          ['Authors', e.authors?.length ? e.authors.join(', ') : null],
          ['Year', e.year != null ? String(e.year) : null],
          ['Reading status', e.reading_status ? html`${STATUS_LABEL[e.reading_status]}${e.read_on ? html` <span class="muted">(${e.read_on.label})</span>` : ''}` : null],
          ['ISBN', e.isbn],
          ['DOI', e.doi ? html`<a href="https://doi.org/${e.doi}" target="_blank" rel="noopener">${e.doi}</a>` : null],
          ['Online', e.url ? html`<a href="${e.url}" target="_blank" rel="noopener">${e.url.replace(/^https?:\/\/(www\.)?/, '')}</a>` : null],
        ],
        extra: e.notes ? [sourceNotesSection(e.notes)] : [],
      };
    case 'term':
      return {
        title: e.name, subtitle: `Glossary · ${e.category}`, lead: e.definition, text: e.description_html, images: e.images,
        facts: [
          ['Category', html`<a href="/glossary?category=${encodeURIComponent(e.category)}">${e.category}</a>${e.also_in?.length
            ? html` <span class="muted">· also in ${e.also_in.map((c, i) => html`${i ? ', ' : ''}<a href="/glossary?category=${encodeURIComponent(c)}">${c}</a>`)}</span>` : ''}`],   // also in: API 235
          // API 145: the chain of broader terms, widest first — Performing arts › Noh
          ['Broader term', (e.broader ?? []).length ? html`${[...e.broader].reverse().map((t, i) => html`${i ? ' › ' : ''}${link('term', t.slug, t.name)}`)}` : null],
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography))],
        ],
        extra: [narrowerTerms(e.narrower ?? []), backlinks('Used in', 'Entries whose texts mention this term.', e.used_in)].filter((x): x is Html => !!x),
      };
    case 'event':
      return {
        title: e.name, subtitle: [e.kind, e.period?.label, e.place?.name].filter(Boolean).join(' · '), text: e.description_html, images: e.images,
        facts: [
          ['Date', withEra(dateLabel(e.period), e.eras?.period)],
          ['Kind', e.kind],
          ['Place', e.place ? html`${link('place', e.place.slug, e.place.name)}${e.country && e.country.name !== e.place.name ? html`, ${countryLink(e.country)}` : ''}` : null],
          ['Part of', e.part_of ? link('event', e.part_of.slug, e.part_of.name) : null],
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography))],
        ],
        // the parts in time order (the API sorts them): "Day 1 · fire · 2 March 1657"
        extra: e.parts.length ? [html`<section class="event-parts"><h2>Parts</h2><ul class="plain-list">${e.parts.map((p) => html`<li>
          ${link('event', p.slug, p.name)}${p.kind ? html` <span class="tag">${p.kind}</span>` : ''}${p.period ? html` <span class="muted">${p.period.label}</span>` : ''}</li>`)}</ul></section>`] : [],
      };
    case 'literature': {
      // a literary work (API 193): written when and by whom, its place in a larger work, its chapters, the works of
      // art illustrating it (or one of its chapters — named on the card), editions and translations
      const authors = e.authors.length ? html`${e.authors.map((a, i) => html`${i ? ', ' : ''}${link(a.type, a.slug, a.name)}${a.label ? html` <span class="muted">(${a.label})</span>` : ''}`)}` : null;
      const partOf = e.part_of ? html`${e.part_number ? `${e.kind === 'chapter' ? 'Chapter' : 'No.'} ${e.part_number}${e.part_of.parts_count ? ` of ${e.part_of.parts_count}` : ''} in ` : ''}${link('literature', e.part_of.slug, e.part_of.name)}` : null;
      // the contents: each chapter with its original name, a short summary and the works of art showing it; works of
      // the whole work (no chapter named) in the grid below
      // a work opens in a new tab, as a whole's parts do (series.ts): the book stays where it was
      const card = (w: Literature['illustrations'][number]) => html`<li><a class="part-card" href="${href('artwork', w.slug)}" target="_blank" rel="noopener" title="Opens in a new tab">
          ${previewImg(w.image_url, w.slug, 250) ?? html`<span class="part-img-empty" aria-hidden="true"></span>`}
          <span class="part-title">${w.title}</span>
          <span class="muted small">${[w.creator, w.created?.label].filter(Boolean).join(' · ')}</span></a></li>`;
      const byPart = (slug: string) => e.illustrations.filter((w) => w.part?.slug === slug);
      const parts = e.parts.length ? html`<section class="lit-chapters"><h2>Contents <span class="muted small">${String(e.parts.length)}</span></h2>
        <ol class="plain-list lit-contents">${e.parts.map((p) => {
          const works = byPart(p.slug);
          return html`<li id="part-${p.slug}"><div class="lit-part-head">${p.part_number ? html`<span class="part-number">${p.part_number}</span> ` : ''}${link('literature', p.slug, p.name)}${
            p.original ? html` ${nameSpan(p.original.text, p.original.lang, p.original.ruby_html, 'lit-part-original')}` : ''}${
            works.length ? html` <span class="muted small">· ${works.length === 1 ? '1 work of art' : `${works.length} works of art`}</span>` : ''}</div>
            ${p.summary ? html`<p class="lit-part-summary">${p.summary}</p>` : ''}
            ${works.length ? html`<ul class="parts-grid lit-part-works">${works.map(card)}</ul>` : ''}</li>`;
        })}</ol></section>` : null;
      const whole = e.parts.length ? e.illustrations.filter((w) => !w.part) : e.illustrations;
      const pictures = whole.length ? html`<section class="lit-illustrations"><h2>${e.parts.length ? 'Works of art illustrating the whole work' : 'Works of art illustrating it'} <span class="muted small">${String(whole.length)}</span></h2>
        <ul class="parts-grid">${whole.map(card)}</ul></section>` : null;
      // a chapter: the chapters before and after it, and back to the contents
      const steps = e.part_of && (e.part_of.previous || e.part_of.next) ? html`<nav class="lit-steps">${
        e.part_of.previous ? html`<a href="${href('literature', e.part_of.previous.slug)}">← ${e.part_of.previous.part_number ? `${e.part_of.previous.part_number}. ` : ''}${e.part_of.previous.name}</a>` : html`<span></span>`}
        <a href="${href('literature', e.part_of.slug)}#part-${e.slug}">Contents</a>${
        e.part_of.next ? html`<a href="${href('literature', e.part_of.next.slug)}">${e.part_of.next.part_number ? `${e.part_of.next.part_number}. ` : ''}${e.part_of.next.name} →</a>` : html`<span></span>`}</nav>` : null;
      const editions = e.editions.length ? html`<section class="lit-editions"><h2>Editions and translations</h2><ul class="plain-list">${e.editions.map((b) => html`<li>
        ${link('source', b.slug, b.name)}${[(b.authors ?? b.editors ?? []).join('; '), b.year].filter(Boolean).length ? html` <span class="muted">${[(b.authors?.length ? b.authors : b.editors ?? []).join('; '), b.year].filter(Boolean).join(', ')}</span>` : ''}</li>`)}</ul></section>` : null;
      return {
        title: e.name, subtitle: [e.kind, e.authors.map((a) => a.name).join(', '), e.written?.label].filter(Boolean).join(' · '), text: e.description_html, images: [],
        facts: [
          ['Written', withEra(dateLabel(e.written), e.eras?.written)],
          ['Kind', e.kind_term ? link('term', e.kind_term.slug, e.kind ?? e.kind_term.name) : e.kind],   // a genre of the glossary (API 233)
          [e.authors.length > 1 ? 'Authors' : 'Author', authors],
          ['Part of', partOf],
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography))],
        ],
        extra: [textSection(e), steps, parts, pictures, editions].filter((x): x is Html => !!x),
      };
    }
    case 'polity':
      return {
        title: e.name, subtitle: [e.kind, e.period?.label].filter(Boolean).join(' · '), text: e.description_html, images: [],
        facts: [
          ['Existed', dateLabel(e.period)],
          ['Territory today', e.country_codes.length ? e.country_codes.map((c) => countryName(c) ?? c).join(', ') : null],
          ['Part of', refs('polity', [...e.ancestors].reverse())],
          ['Includes', refs('polity', e.children)],
          ['Also known as', otherNames(e, (n) => cite(n.sources, e.bibliography))],
        ],
        extra: [],
      };
  }
}

// Which fact row shows which field's sources (the API's `sources` keys); the first row with one of the labels.
// `names` (its translations, migration 052) on "Also known as" for every type; `title_status` beside the heading.
const NAMES_FACT: Record<string, string[]> = { names: ['Also known as'] };
const FIELD_FACT: Partial<Record<EntityType, Record<string, string[]>>> = {
  artist: { birth: ['Born'], death: ['Died'] },
  artwork: { creator: ['Artist', 'Artists'], attribution_label: ['Artist', 'Artists'], created: ['Date'], conceived: ['Date'], kind: ['Type'], medium: ['Medium'], materials: ['Materials'],
    dimensions: ['Dimensions'], institution: ['Collection'], on_loan: ['Collection'], inventory_number: ['Inventory no.'], fate: ['Fate'], completion: ['Completion'], authenticity: ['Authenticity'] },
  institution: { founded: ['Founded'], dissolved: ['Closed'], address: ['Address', 'Location'], location: ['Address', 'Location'], place: ['Location'] },
  person: { birth: ['Born', 'Active'], death: ['Died'], kind: ['Kind'], occupations: ['Occupations'] },
  place: { parent: ['Part of'], location: ['Coordinates'] },
  movement: { period: ['Period'], parent: ['Part of'] },
  polity: { period: ['Existed'], country_codes: ['Territory today'], parent: ['Part of'] },
  event: { period: ['Date'], kind: ['Kind'], place: ['Place'], location: ['Place'], area: ['Place'], parent: ['Part of'] },
  literature: { kind: ['Kind'], written: ['Written'] },
};

/** A literary work's text (API 237): the original line by line (furigana, its language), the romanization, a
 *  translation with whose it is — each with its sources' markers. */
function textSection(e: Literature): Html | null {
  if (!e.text_original && !e.text_translation) return null;
  const romanLang = e.text_lang ? `${e.text_lang.split('-')[0]}-Latn` : null;
  return html`<section class="lit-text"><h2>Text</h2>
    ${e.text_original ? html`<p class="lit-text-original"${e.text_lang ? html` lang="${e.text_lang}"` : ''}>${e.text_original_html ? trusted(e.text_original_html) : e.text_original}</p>` : ''}
    ${e.text_romanization ? html`<p class="lit-text-roman"${romanLang ? html` lang="${romanLang}"` : ''}>${e.text_romanization}</p>` : ''}
    ${e.text_original || e.text_romanization ? html`<p class="small muted lit-text-src">${cite(e.sources?.text ?? [], e.bibliography) || ''}</p>` : ''}
    ${e.text_translation ? html`<p class="lit-text-translation" lang="en">${e.text_translation}</p>
      <p class="small muted lit-text-src">${e.text_translator === 'own' ? 'Own translation' : e.text_translator ? `Translation: ${e.text_translator}` : 'Translation'}${cite(e.sources?.translation ?? [], e.bibliography) || ''}</p>` : ''}
  </section>`;
}

/**
 * Fact rows with their sources' markers. A sourced field without a row of its own (a place's kind) gets a row:
 * its value when it is plain text, under its name.
 */
export function withSources(e: Entity, facts: Fact[]): Fact[] {
  const by = new Map<number, Citation[]>();
  const extra: Fact[] = [];
  for (const [field, list] of Object.entries(e.sources ?? {})) {
    if (field === 'title_status' || field === 'provenance_status') continue; // shown beside the heading / under Provenance
    if (e.type === 'literature' && (field === 'text' || field === 'translation')) continue;  // in the text's own section (237)
    const labels = FIELD_FACT[e.type]?.[field] ?? NAMES_FACT[field] ?? [];
    const i = facts.findIndex(([label]) => labels.includes(label));
    if (i >= 0) by.set(i, [...(by.get(i) ?? []), ...list]);
    else {
      const value = (e as unknown as Record<string, unknown>)[field];
      const text = typeof value === 'string' ? value : Array.isArray(value) && value.every((x) => typeof x === 'string') ? value.join(', ') : '';
      const marker = cite(list, e.bibliography);
      if (marker) extra.push([field.charAt(0).toUpperCase() + field.slice(1).replace(/_/g, ' '), html`${text}${marker}`]);
    }
  }
  return [...facts.map(([label, value], i): Fact => (by.has(i) ? [label, html`${value || ''}${cite(by.get(i), e.bibliography)}`] : [label, value])), ...extra];
}

/** How a fact is sourced, the strongest of its current citations deciding (2026-12-28; the backend's `wiki_sourced`
 *  check reads the same way: a fact whose every source is Wikidata or Wikipedia is "only Wikidata"). */
type Basis = 'strong' | 'wiki' | 'database' | 'assumed' | 'none';
const wikiOnly = (c: Citation) => c.kind === 'wikidata' || /(^|\.)wiki(pedia|data)\.org/.test((() => { try { return new URL(c.url ?? '').hostname; } catch { return ''; } })());
function basisOf(list: Citation[]): Basis {
  const current = list.filter((c) => !c.outdated);
  if (!current.length) return 'none';
  if (current.some((c) => c.kind === 'source' && !wikiOnly(c) && ['primary', 'scholarly', 'institution'].includes(c.reliability ?? ''))) return 'strong';
  if (current.every(wikiOnly)) return 'wiki';
  if (current.every((c) => c.kind === 'assumption')) return 'assumed';
  return 'database';
}
const BASIS_TEXT: Record<Basis, (n: number) => string> = {
  strong: (n) => `${String(n)} from museums and literature`, wiki: (n) => `${String(n)} only from Wikidata`,
  database: (n) => `${String(n)} from other databases or notes`, assumed: (n) => `${String(n)} ${n === 1 ? 'is an assumption' : 'are assumptions'}`,
  none: (n) => `${String(n)} without a source`,
};

/** The line under "At a glance": how many of the facts rest on what — with a bar in the same order. */
export function sourceSummary(e: Entity, facts: Fact[]): Html | '' {
  const by = new Map<number, Citation[]>();
  for (const [field, list] of Object.entries(e.sources ?? {})) {
    if (field === 'title_status' || field === 'provenance_status') continue;
    const labels = FIELD_FACT[e.type]?.[field] ?? NAMES_FACT[field] ?? [];
    const i = facts.findIndex(([label]) => labels.includes(label));
    if (i >= 0) by.set(i, [...(by.get(i) ?? []), ...(list as Citation[])]);
  }
  if (!by.size) return '';   // an entry without any cited fact says nothing about sources (most glossary terms)
  const counts: Record<Basis, number> = { strong: 0, wiki: 0, database: 0, assumed: 0, none: 0 };
  facts.forEach((_, i) => { counts[basisOf(by.get(i) ?? [])] += 1; });
  const order: Basis[] = ['strong', 'database', 'wiki', 'assumed', 'none'];
  const shown = order.filter((b) => counts[b]);
  return html`<div class="source-summary">
    <p><b>${String(facts.length)} ${facts.length === 1 ? 'fact' : 'facts'}</b>${shown.map((b) => html` · <span class="basis-${b}">${BASIS_TEXT[b](counts[b])}</span>`)}</p>
    <div class="basis-bar" aria-hidden="true">${shown.map((b) => html`<i class="basis-${b}" style="flex:${String(counts[b])}"></i>`)}</div>
    <p class="muted small">The letters after each fact name its sources: M museum, L literature, P archive, D database, W Wikidata. <a href="/dokumentation">How sources are rated</a></p>
  </div>`;
}
