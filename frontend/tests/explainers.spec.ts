// Interactive explainers in the documentation (src/explainers/, 2026-12-15): the API renders ![[erklärung:<name>]] as a
// placeholder <span class="explainer" data-explainer="…">; the chapter page loads that explainer in its place. The page
// itself is answered here; explainers that read the database use the live API through the dev server's proxy.
import { docWith } from './explainer-doc';
import { expect, test } from './fixtures';

test('explainer "datenbank": the tables around the Astronomer; a row clicked shows where its numbers point and what points to it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await docWith(page, ['datenbank', 'gibt-es-nicht']);
  const box = page.locator('.xpl[data-explainer="datenbank"]');
  await expect(box.locator('h4').first()).toHaveText('So sieht diese Datenbank aus');
  // the placeholder's paragraph is replaced; an unknown name keeps its line
  await expect(page.locator('.doc-body p > span.explainer[data-explainer="datenbank"]')).toHaveCount(0);
  await expect(page.locator('span.explainer[data-explainer="gibt-es-nicht"]')).toBeVisible();
  // opens on the seizure of 1940: one line out (to the artwork), one in (its source)
  await expect(box.locator('tr.sel')).toHaveAttribute('data-id', '3035');
  await expect(box.locator('.xdb-lines path')).toHaveCount(2);
  await expect(box.locator('.xpl-info')).toContainText('Verweist auf: artwork_id = 816 → Zeile 816 von artworks («L\'Astronome»)');
  // the artwork: its artist and museum out, its seven provenance steps in
  await box.locator('tr[data-t="artworks"][data-id="816"]').click();
  await expect(box.locator('.xdb-lines path')).toHaveCount(9);
  await expect(box.locator('.xpl-info')).toContainText('creator_id = 150');
  // by keyboard: Édouard de Rothschild, named by two steps
  await box.locator('tr[data-t="people"][data-id="487"]').focus();
  await page.keyboard.press('Enter');
  await expect(box.locator('.xdb-lines path')).toHaveCount(2);
  await expect(box.locator('.xpl-info')).toContainText('Darauf verweisen: Zeile 3034 von provenance');
  expect(errors).toEqual([]);
});
