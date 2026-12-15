// Erklärung "anfrage": the path of a request from the site to the database and back (an SVG of the stations, each with
// its explanation; "Live messen" makes one real request through api.ts and lights the path), and what happens after an
// edit is saved in the CMS (the derived-data path, step by step). Names as in the code: backend/src/app.js, db.js,
// ratelimit.js, cache.js, routes/v1.js, admin/quality.js; server-docs/config/nginx/arthistory.
import './anfrage.css';
import { search } from '../api';
import { escape } from '../html';

interface Station { id: string; title: string; sub: string; text: string }

const STATIONS: Station[] = [
  { id: 'browser', title: 'Browser', sub: 'GitHub Pages',
    text: 'Die Website liegt als fertige Dateien auf GitHub Pages (arthistory.piogino.ch), nicht auf diesem Server. Mit dem Backend spricht sie nur über ein Modul, <code>frontend/src/api.ts</code> — nur dort steht <code>fetch()</code>. Antworten behält <code>api.ts</code> fünf Minuten im Zwischenspeicher.' },
  { id: 'host', title: 'api.arthistory…', sub: 'HTTPS',
    text: 'Die Anfrage geht über HTTPS an <code>api.arthistory.piogino.ch</code>, den Server bei Infomaniak (Ubuntu 22.04). Die Firewall (ufw) lässt nur die Ports 22, 80 und 443 durch.' },
  { id: 'nginx', title: 'nginx', sub: 'TLS, Proxy',
    text: 'nginx nimmt die verschlüsselte Verbindung an (Zertifikat von Let’s Encrypt, verwaltet von Certbot) und reicht die Anfrage mit <code>proxy_pass</code> an <code>127.0.0.1:3004</code> weiter — von aussen ist die App selbst nicht erreichbar. Kopie der Konfiguration: <code>server-docs/config/nginx/arthistory</code>.' },
  { id: 'express', title: 'Express 5', sub: 'pm2 arthistory-api',
    text: 'Die Node.js-App (Express 5), von pm2 als <code>arthistory-api</code> am Laufen gehalten. <code>backend/src/app.js</code> lässt auf diesem Host nur <code>/v1/…</code> zu, CORS nur für die Website, und bremst pro Adresse (<code>src/ratelimit.js</code>: 1200 Anfragen pro Minute, die Volltextsuche 120). Die Route steht in <code>src/routes/v1.js</code>. Antworten, die die ganze Datenbank zusammenfassen, werden pro Datenversion zwischengespeichert (<code>src/cache.js</code>).' },
  { id: 'postgres', title: 'PostgreSQL 18', sub: 'Rolle arthistory_api',
    text: 'PostgreSQL 18 mit PostGIS. Die API verbindet sich über einen Pool von fünf Verbindungen (<code>src/db.js</code>) mit der Rolle <code>arthistory_api</code>: Sie darf nur lesen, jede Transaktion ist schreibgeschützt, und eine Abfrage wird nach 5 Sekunden abgebrochen (dann <code>503 timeout</code>). Gelesen wird meist aus Views und gespeicherten Tabellen wie <code>entry_list_rows</code> oder <code>graph_links</code> — berechnet wurde vorher.' },
  { id: 'json', title: 'JSON zurück', sub: 'derselbe Weg',
    text: 'Die Antwort geht als JSON denselben Weg zurück: Express → nginx → Browser. <code>api.ts</code> legt sie in den Zwischenspeicher, und die Seite zeichnet sie.' },
];

interface Step { title: string; text: string }
const STEPS: Step[] = [
  { title: 'Speichern', text: 'Jemand aus der Redaktion speichert einen Eintrag im CMS. Das CMS schreibt mit der Rolle <code>arthistory_admin</code>, die Inhalte lesen und schreiben, aber keine Tabellen ändern darf.' },
  { title: 'Trigger', text: 'In derselben Transaktion laufen Trigger: Einer schreibt die Änderung ins <code>audit_log</code> (History und Rückgängigmachen), <code>derived_touch()</code> schreibt den Eintrag und seine Nachbarn in die Warteschlange <code>derived_queue</code>.' },
  { title: 'NOTIFY', text: 'Beim Commit meldet die Datenbank <code>NOTIFY quality_changed</code>. Die App hört auf einer eigenen Verbindung mit (<code>LISTEN</code>, <code>backend/src/admin/quality.js</code>) und beginnt eine halbe Sekunde später.' },
  { title: 'process_derived()', text: 'Der Hintergrundprozess arbeitet die Warteschlange in Portionen ab: <code>process_derived(100)</code>, jede Portion eine kurze Transaktion — Suchfelder, Qualitätsmeldungen, mögliche Duplikate und die Verbindungen im Netzwerk (<code>graph_links</code>). Danach schreibt <code>refreshLists()</code> die Zeilen der Listen (<code>entry_list_rows</code>). Ein Eintrag, der scheitert, wird beiseitegelegt (<code>derived_failures</code>) und jede Minute neu versucht.' },
  { title: 'refresh_quality_global()', text: 'Prüfungen über alle Einträge zugleich rechnet <code>refresh_quality_global()</code> — höchstens alle 30 Sekunden, damit viele Änderungen kurz nacheinander die Datenbank nicht jedes Mal ganz durchrechnen.' },
  { title: 'Jede Nacht', text: 'Jede Nacht rechnet <code>refresh_quality_full()</code> zur Kontrolle alles neu. Was dabei anders herauskommt, hatten die Trigger verpasst: Es landet in <code>derived_drift</code>.' },
  { title: 'Website', text: 'Die öffentliche Website liest die gespeicherten Ergebnisse — einen Moment hinter dem Speichern. Ganze Antworten aus <code>src/cache.js</code> gelten nur, solange die abgeleiteten Daten aktuell sind (<code>quality_fresh()</code>); sonst wird neu gerechnet.' },
];

const QUERIES = ['Vermeer', 'Hokusai', 'Rothschild', 'Bern', 'Fuji', 'Rubens', 'Louvre', 'Holbein'];
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** the stations as an SVG: in a row when there is room, else in a column */
function diagram(width: number) {
  const row = width >= 640;
  const n = STATIONS.length;
  const gap = 22;
  const w = row ? Math.min(150, (width - gap * (n - 1)) / n) : Math.min(320, width - 4);
  const h = 54;
  const W = row ? n * w + (n - 1) * gap : w;
  const H = row ? h : n * h + (n - 1) * gap;
  const pos = (i: number) => (row ? { x: i * (w + gap), y: 0 } : { x: 0, y: i * (h + gap) });
  const arrows = STATIONS.slice(1).map((_, i) => {
    const a = pos(i), b = pos(i + 1);
    if (row) {
      const y = h / 2, x1 = a.x + w + 2, x2 = b.x - 3;
      return `<line class="xan-arrow" x1="${x1}" y1="${y}" x2="${x2 - 5}" y2="${y}"/><polygon class="xan-arrow-head" points="${x2},${y} ${x2 - 7},${y - 4} ${x2 - 7},${y + 4}"/>`;
    }
    const x = w / 2, y1 = a.y + h + 2, y2 = b.y - 3;
    return `<line class="xan-arrow" x1="${x}" y1="${y1}" x2="${x}" y2="${y2 - 5}"/><polygon class="xan-arrow-head" points="${x},${y2} ${x - 4},${y2 - 7} ${x + 4},${y2 - 7}"/>`;
  }).join('');
  const boxes = STATIONS.map((s, i) => {
    const { x, y } = pos(i);
    return `<g class="xan-st" data-st="${s.id}" role="button" tabindex="0" aria-label="${escape(s.title)}: Erklärung zeigen">
      <rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="8"/>
      <text x="${x + w / 2}" y="${y + 23}" text-anchor="middle">${escape(s.title)}</text>
      <text class="xan-sub" x="${x + w / 2}" y="${y + 40}" text-anchor="middle">${escape(s.sub)}</text></g>`;
  }).join('');
  return `<svg class="xan-diagram" viewBox="-2 -2 ${W + 4} ${H + 4}" style="max-width:${W + 4}px" role="group" aria-label="Der Weg einer Anfrage: ${STATIONS.map((s) => escape(s.title)).join(' → ')}">${arrows}${boxes}</svg>`;
}

export function mount(el: HTMLElement) {
  el.innerHTML = `<h4>Der Weg einer Anfrage</h4>
  <p>Was geschieht, wenn die Website etwas aus der Datenbank braucht? Ein Klick auf eine Station erklärt sie; «Live messen» schickt eine echte Suche los und misst, wie lange der ganze Weg dauert.</p>
  <div class="xan-wrap"></div>
  <div class="xpl-info xan-panel" aria-live="polite"></div>
  <div class="xan-live"><button type="button" class="xan-measure">Live messen</button><span class="xan-result" aria-live="polite"></span></div>
  <h4 style="margin-top:1.2rem">Was nach dem Speichern passiert</h4>
  <p>Vieles, was die Website zeigt, wird aus den eigentlichen Daten berechnet und gespeichert: Suchfelder, Qualitätsmeldungen, Duplikate, das Netzwerk, die Zeilen der Listen. So kommt eine Änderung aus dem CMS dorthin:</p>
  <ol class="xan-steps">${STEPS.map((s, i) => `<li><button type="button" data-step="${i}">${i + 1}. ${escape(s.title)}</button></li>`).join('')}</ol>
  <div class="xpl-info xan-step" aria-live="polite"></div>
  <div class="xan-nav"><button type="button" class="xan-prev">← Zurück</button><button type="button" class="xan-next">Weiter →</button><span class="xan-count"></span></div>`;

  const wrap = el.querySelector<HTMLElement>('.xan-wrap')!;
  const panel = el.querySelector<HTMLElement>('.xan-panel')!;
  const result = el.querySelector<HTMLElement>('.xan-result')!;
  const button = el.querySelector<HTMLButtonElement>('.xan-measure')!;
  let selected = 'browser';
  let lit = new Set<string>();
  let lastWidth = -1;

  const paint = () => {
    wrap.querySelectorAll<SVGGElement>('.xan-st').forEach((g) => {
      g.classList.toggle('xan-sel', g.dataset.st === selected);
      g.classList.toggle('xan-lit', lit.has(g.dataset.st!));
      g.setAttribute('aria-pressed', String(g.dataset.st === selected));
    });
    const s = STATIONS.find((x) => x.id === selected)!;
    panel.innerHTML = `<b>${escape(s.title)}</b> — ${s.text}`;
  };
  const draw = () => {
    if (!el.isConnected) { observer.disconnect(); return; }
    const width = Math.round(wrap.clientWidth);
    if (width === lastWidth) return;
    lastWidth = width;
    wrap.innerHTML = diagram(width || 320);
    paint();
  };
  const choose = (g: Element | null) => { const id = (g as SVGGElement | null)?.dataset?.st; if (id) { selected = id; paint(); } };
  wrap.addEventListener('click', (e) => choose((e.target as Element).closest('.xan-st')));
  wrap.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    choose((e.target as Element).closest('.xan-st'));
  });
  const observer = new ResizeObserver(draw);
  observer.observe(wrap);
  draw();

  let turn = 0;
  button.addEventListener('click', async () => {
    const q = QUERIES[turn++ % QUERIES.length];
    button.disabled = true;
    lit = new Set();
    paint();
    result.textContent = `Suche «${q}» läuft…`;
    try {
      const t0 = performance.now();
      const hits = await search(q);
      const ms = Math.round(performance.now() - t0);
      const cached = ms < 5;
      result.innerHTML = `<code>GET /v1/search?q=${escape(q)}</code>: <b>${hits.length} Treffer</b> in <b>${ms} ms</b>`
        + (cached ? ' — aus dem Zwischenspeicher von <code>api.ts</code>, ohne den Server zu fragen.' : ' — hin und zurück, mit allen Stationen.');
      const path = cached ? ['browser'] : STATIONS.map((s) => s.id);
      if (still()) { lit = new Set(path); paint(); } else {
        for (const id of path) { lit.add(id); paint(); await wait(220); }
      }
    } catch (err) {
      result.textContent = `Die Anfrage ist gescheitert: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      button.disabled = false;
    }
  });

  // what happens after a save: one step at a time
  const stepBox = el.querySelector<HTMLElement>('.xan-step')!;
  const count = el.querySelector<HTMLElement>('.xan-count')!;
  const prev = el.querySelector<HTMLButtonElement>('.xan-prev')!;
  const next = el.querySelector<HTMLButtonElement>('.xan-next')!;
  let step = 0;
  const show = () => {
    el.querySelectorAll<HTMLButtonElement>('.xan-steps button').forEach((b, i) => {
      if (i === step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.classList.toggle('xan-done', i < step);
    });
    stepBox.innerHTML = `<b>${step + 1}. ${escape(STEPS[step].title)}</b><br>${STEPS[step].text}`;
    count.textContent = `Schritt ${step + 1} von ${STEPS.length}`;
    prev.disabled = step === 0;
    next.disabled = step === STEPS.length - 1;
  };
  el.querySelector('.xan-steps')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-step]');
    if (b) { step = Number(b.dataset.step); show(); }
  });
  prev.addEventListener('click', () => { if (step > 0) { step--; show(); } });
  next.addEventListener('click', () => { if (step < STEPS.length - 1) { step++; show(); } });
  show();
}
