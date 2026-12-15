// Erklärung "suche": a query passing through the real search code, step by step, as it is typed — the folding
// (src/fold.ts), the reading of words, phrases and exclusions (src/query.ts), what PostgreSQL does with it on the
// server (migrations 080, 087, 102, 113, 267; route /v1/search/text), and the live hits with their marked passages.
// Presets show the features one by one: special letters, synonyms across languages, a typo, words written apart.
import './suche.css';
import { applySuggestion, searchText, suggest } from '../api';
import { fold } from '../fold';
import { markedWords } from '../highlight';
import { escape } from '../html';
import { describeQuery, parseQuery, textQuery } from '../query';

const PRESETS: { q: string; label: string }[] = [
  { q: 'Großmünster Zürich -Karls', label: 'ß, Umlaut und Ausschluss' },
  { q: 'beschlagnahmt "Édouard de Rothschild"', label: 'Synonym und Phrase' },
  { q: 'hokusia', label: 'Tippfehler' },
  { q: 'furu ike', label: 'Getrennt geschrieben' },
];
const MATCHED: Record<string, string> = { name: 'Name', text: 'Text', provenance: 'Provenienz' };
const code = (s: string) => `<code>${escape(s)}</code>`;

export function mount(el: HTMLElement) {
  el.innerHTML = `<h4>So arbeitet die Suche</h4>
  <p>Die Website sucht auf zwei Arten: Die <b>Sofortsuche</b> im Kopf der Seite und in den Listen filtert Listen, die schon im Browser liegen, bei jedem Tastendruck und ohne Anfrage an den Server. Die <b>Volltextsuche</b> (<a href="/search">/search</a>) fragt PostgreSQL und durchsucht auch Biografien, Beschreibungen und Provenienzschritte. Beide falten die Buchstaben gleich und lesen die Eingabe gleich. Hier läuft eine Suche durch den echten Code — die Schritte ändern sich beim Tippen.</p>
  <div class="xsu-form">
    <label for="xsu-q" class="xsu-label">Suche</label>
    <input id="xsu-q" type="search" value="${escape(PRESETS[0].q)}" autocomplete="off" spellcheck="false">
  </div>
  <div class="xsu-presets" role="group" aria-label="Beispiele">${PRESETS.map((p, i) => `<button type="button" data-q="${escape(p.q)}" aria-pressed="${i === 0}">${escape(p.label)}</button>`).join('')}</div>
  <ol class="xpl-steps">
    <li><b>1 · Faltung</b><div class="xsu-fold"></div></li>
    <li><b>2 · Eingabe lesen</b><div class="xsu-parse"></div></li>
    <li><b>3 · In PostgreSQL</b>
      <ul class="xsu-pg">
        <li>${code('search_query()')} liest die Anfrage mit ${code('websearch_to_tsquery')} in vier Konfigurationen — ${code('search_en')}, ${code('search_de')}, ${code('search_fr')} mit Wortstämmen und ${code('search_simple')} für Wörter, wie sie geschrieben sind — und verbindet sie mit ODER. Akzente entfernt das Wörterbuch ${code('unaccent')} in jeder Konfiguration (Migration 087).</li>
        <li>Synonyme über Sprachen hinweg: ${code('search_synonyms_apply()')} schreibt die Anfrage mit zwei Durchgängen von ${code('ts_rewrite')} um, nach den Regeln in ${code('search_synonym_rules')}, die ein Trigger aus der Tabelle ${code('search_synonyms')} berechnet (Migration 102). So findet «beschlagnahmt» auch «confiscated».</li>
        <li>Zusammen oder getrennt: ${code('search_spellings()')} verbindet benachbarte Wörter und trennt ein Wort, das nirgends vorkommt, in zwei — «furu ike» findet «Furuike» (Migration 267, nur in ${code('search_simple')}, nicht bei Phrasen).</li>
        <li>Rangfolge: ${code('ts_rank_cd')} pro Dokument, die Provenienz eines Werks zählt als ein Treffer, dazu ${code('word_similarity')} mit dem Namen; Quellen stehen zuletzt. Den Ausschnitt markiert ${code('search_headline()')}.</li>
        <li>Tippfehler: Namen, die Trigramme teilen (${code('pg_trgm')}, Operator ${code('<%')}), erscheinen auch ohne genaues Wort. Bei weniger als drei Treffern fragt die Website ${code('/v1/search/suggest')}: ${code('search_words')} mit Trigrammen, Levenshtein-Distanz und Klangschlüssel (${code('dmetaphone')}, Migration 113).</li>
      </ul>
      <div class="xsu-found"></div></li>
    <li><b>4 · Treffer</b><div class="xsu-hits" aria-live="polite"></div></li>
  </ol>`;

  const input = el.querySelector<HTMLInputElement>('#xsu-q')!;
  const foldBox = el.querySelector<HTMLElement>('.xsu-fold')!;
  const parseBox = el.querySelector<HTMLElement>('.xsu-parse')!;
  const foundBox = el.querySelector<HTMLElement>('.xsu-found')!;
  const hitsBox = el.querySelector<HTMLElement>('.xsu-hits')!;
  let asked = 0;
  let timer = 0;

  // steps 1 and 2 run in the browser, at once
  const local = (q: string) => {
    const changed = [...new Set(q.split(/\s+/).filter(Boolean))].filter((w) => fold(w) !== w.toLowerCase());
    foldBox.innerHTML = `<p>${code(q || ' ')} → ${code(fold(q) || ' ')}</p>
      ${changed.length ? `<p class="xpl-note">Verändert: ${changed.map((w) => `${escape(w)} → <b>${escape(fold(w))}</b>`).join(' · ')}</p>` : '<p class="xpl-note">Nur Kleinschreibung — keine Akzente oder Sonderbuchstaben.</p>'}
      <p class="xpl-note">${code('fold()')} in ${code('src/fold.ts')}: Normalisierung NFKD, Akzente weg, ß → ss, æ → ae, ø → o, ł → l, Ligaturen und Striche vereinheitlicht. In der Datenbank tut dasselbe ${code('f_unaccent()')} (Migration 080).</p>`;
    const p = parseQuery(q);
    const t = textQuery(p);
    const rows: [string, string][] = [
      ['Wörter', p.words.length ? p.words.map(code).join(' ') : '—'],
      ['Phrasen', p.phrases.length ? p.phrases.map((x) => code(`"${x}"`)).join(' ') : '—'],
      ['Ausschlüsse', p.not.length ? p.not.map((n) => `${code(n.words.join(' '))} ${n.where === 'collection' ? '(nur die heutige Sammlung)' : '(überall)'}`).join(' · ') : '—'],
      ['Gelesen als', code(describeQuery(p) || '—')],
    ];
    parseBox.innerHTML = `<dl class="xsu-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <p class="xpl-note">${code('parseQuery()')} und ${code('textQuery()')} in ${code('src/query.ts')}. An die API geht:</p>
      <pre>GET /v1/search/text?q=${escape(encodeURIComponent(t.q))}${t.notIn.map((n) => `&amp;not_in=${escape(encodeURIComponent(n))}`).join('')}</pre>`;
    return { p, t };
  };

  // steps 3 and 4 ask the live API
  const remote = async (q: string) => {
    const me = ++asked;
    const { p, t } = local(q);
    if (t.q.length < 2) { foundBox.innerHTML = ''; hitsBox.innerHTML = '<p class="xpl-note">Mindestens zwei Zeichen.</p>'; return; }
    hitsBox.innerHTML = '<p class="xpl-note">Sucht…</p>';
    try {
      const r = await searchText(t.q, null, 5, 0, t.notIn);
      const fix = r.total < 3 ? await suggest(p.positive || q).catch(() => null) : null;
      if (me !== asked) return;
      // words marked in the passages that were not typed: found through a stem, a synonym or another spelling
      const typed = new Set(p.words.concat(p.phrases.flatMap((x) => x.split(' '))));
      const marked = [...new Set(r.data.flatMap((h) => markedWords(h.headline_html)))];
      const other = marked.filter((w) => ![...typed].some((t2) => fold(w).startsWith(t2) || t2.startsWith(fold(w))));
      foundBox.innerHTML = marked.length ? `<p class="xpl-note">In den Ausschnitten markiert: ${marked.map((w) => `<mark>${escape(w)}</mark>`).join(' ')}${other.length
        ? ` — davon nicht so eingetippt, sondern über Wortstamm, Synonym oder andere Schreibweise gefunden: ${other.map((w) => `<b>${escape(w)}</b>`).join(', ')}` : ''}.</p>` : '';
      const hits = r.data.map((h) => `<li><a href="${escape(h.path)}">${escape(h.name)}</a> <span class="xsu-tag">${MATCHED[h.matched_in] ?? escape(h.matched_in)}</span>
        ${h.headline_html && h.matched_in !== 'name' ? `<p class="xsu-passage">${h.headline_html}</p>` : ''}</li>`).join('');
      hitsBox.innerHTML = `<p><b>${r.total.toLocaleString('de-CH')}</b> ${r.total === 1 ? 'Treffer' : 'Treffer'}${r.total > r.data.length ? ` — die ersten ${r.data.length}` : ''}</p>
        ${hits ? `<ol class="xsu-list">${hits}</ol>` : ''}
        ${fix?.query ? `<p>Weniger als drei Treffer, deshalb fragt die Website nach einer Korrektur: ${fix.words.map((w) => `${code(w.from)} → ${code(w.to)} (${w.edits} ${w.edits === 1 ? 'Änderung' : 'Änderungen'})`).join(', ')}.
          <button type="button" class="xsu-fix">Nach «${escape(applySuggestion(q, fix))}» suchen</button></p>` : ''}
        <p class="xpl-note">Live aus ${code('/v1/search/text')}; die Ausschnitte markiert der Server, bevor er sie schickt.</p>`;
      hitsBox.querySelector('.xsu-fix')?.addEventListener('click', () => set(applySuggestion(q, fix!)));
    } catch {
      if (me === asked) hitsBox.innerHTML = '<p class="xpl-note">Die Suche ist gerade nicht erreichbar.</p>';
    }
  };

  const set = (q: string) => {
    input.value = q;
    el.querySelectorAll<HTMLButtonElement>('.xsu-presets button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.q === q)));
    clearTimeout(timer);
    void remote(q);
  };
  input.addEventListener('input', () => {
    el.querySelectorAll<HTMLButtonElement>('.xsu-presets button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.q === input.value)));
    local(input.value);
    clearTimeout(timer);
    timer = window.setTimeout(() => void remote(input.value), 400);
  });
  el.querySelector('.xsu-presets')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-q]');
    if (b) set(b.dataset.q!);
  });
  void remote(input.value);
}
