// Erklärung "suche" (src/explainers/suche.ts): a query through the real fold() and parseQuery(), then live hits from
// the API (through the dev server's proxy). Assertions keep to what the code does, not to exact data.
import { docWith } from './explainer-doc';
import { expect, test } from './fixtures';

test('explainer "suche": folding, the query read with its exclusion, live hits; the presets switch the query', async ({ page }) => {
  test.setTimeout(150_000);   // several live full-text searches through the proxy, each up to 45 s on a slow runner
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await docWith(page, ['suche']);
  const box = page.locator('.xpl[data-explainer="suche"]');
  await expect(box.locator('h4')).toHaveText('So arbeitet die Suche');
  // 1: the real fold() — ß and ü
  await expect(box.locator('.xsu-fold')).toContainText('Großmünster → grossmunster');
  // 2: parseQuery() — the exclusion, and what is sent to the API
  await expect(box.locator('.xsu-parse')).toContainText('karls (überall)');
  await expect(box.locator('.xsu-parse pre')).toContainText('GET /v1/search/text?q=');
  // 4: live hits
  await expect(box.locator('.xsu-list li').first()).toBeVisible({ timeout: 45_000 });
  // typing updates the local steps at once
  await box.locator('#xsu-q').fill('Dürer "Melencolia" -copy');
  await expect(box.locator('.xsu-fold')).toContainText('Dürer → durer');
  await expect(box.locator('.xsu-parse')).toContainText('"melencolia"');
  // a preset: the typo — a correction is offered when there are fewer than three hits, else hits by similar names
  await box.getByRole('button', { name: 'Tippfehler' }).click();
  await expect(box.getByRole('button', { name: 'Tippfehler' })).toHaveAttribute('aria-pressed', 'true');
  await expect(box.locator('#xsu-q')).toHaveValue('hokusia');
  await expect(box.locator('.xsu-hits')).toContainText('Treffer', { timeout: 45_000 });
  expect(errors).toEqual([]);
});
