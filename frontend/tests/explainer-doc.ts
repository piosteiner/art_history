// Shared by the explainer tests (tests/explainers*.spec.ts): a documentation chapter made of explainer placeholders.
import type { Page } from '@playwright/test';

/** a documentation chapter whose text is the given placeholders (one paragraph each) */
export async function docWith(page: Page, names: string[]) {
  const base = { slug: 'projekt-dokumentation', title: 'Projekt Dokumentation', lang: 'de-CH', updated_at: '2026-12-15T12:00:00Z', words: 100, chars: 700,
    intro_html: '', chapters: [{ id: 'erklaerungen', title: 'Erklärungen', words: 100, chars: 700 }] };
  const chapter = { id: 'erklaerungen', index: 1, title: 'Erklärungen', prev: null, next: null, toc: [{ level: 1, id: 'erklaerungen', text: 'Erklärungen' }],
    html: `<h1 id="erklaerungen">Erklärungen</h1><p>Davor.</p>${names.map((n) => `<p><span class="explainer" data-explainer="${n}">Interaktive Erklärung „${n}“ — auf der Website</span></p>`).join('')}<p>Danach.</p>` };
  await page.route(/\/v1\/pages\/projekt-dokumentation(\?.*)?$/, (r) => r.fulfill({ json: new URL(r.request().url()).searchParams.get('chapter') ? { ...base, chapter } : base }));
  await page.goto('/dokumentation/erklaerungen');
}
