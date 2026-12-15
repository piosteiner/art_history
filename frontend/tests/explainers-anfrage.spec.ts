// Explainer "anfrage" (src/explainers/anfrage.ts): the stations of a request with their explanations, a live
// measurement through the dev server's proxy to the live API, and the derived-data path step by step.
import { docWith } from './explainer-doc';
import { expect, test } from './fixtures';

test('explainer "anfrage": stations explained on a click, "Live messen" times a real request, the save path steps on', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await docWith(page, ['anfrage']);
  const box = page.locator('.xpl[data-explainer="anfrage"]');
  await expect(box.locator('h4').first()).toHaveText('Der Weg einer Anfrage');
  await expect(page.locator('span.explainer[data-explainer="anfrage"]')).toHaveCount(0);
  // six stations; the browser explained first, PostgreSQL on a click, nginx by keyboard
  await expect(box.locator('.xan-st')).toHaveCount(6);
  await expect(box.locator('.xan-panel')).toContainText('GitHub Pages');
  await box.locator('.xan-st[data-st="postgres"]').click();
  await expect(box.locator('.xan-panel')).toContainText('arthistory_api');
  await box.locator('.xan-st[data-st="nginx"]').focus();
  await page.keyboard.press('Enter');
  await expect(box.locator('.xan-panel')).toContainText('127.0.0.1:3004');
  // a real request: hits and a duration, the path lit
  await box.getByRole('button', { name: 'Live messen' }).click();
  await expect(box.locator('.xan-result')).toContainText(/\d+ Treffer in \d+ ms/);
  await expect(box.locator('.xan-st.xan-lit')).toHaveCount(6);
  // after a save: step 1 of 7, then on
  await expect(box.locator('.xan-count')).toHaveText('Schritt 1 von 7');
  await box.getByRole('button', { name: 'Weiter →' }).click();
  await expect(box.locator('.xan-step')).toContainText('derived_touch()');
  await box.getByRole('button', { name: '6. Jede Nacht' }).click();
  await expect(box.locator('.xan-step')).toContainText('refresh_quality_full()');
  await expect(box.locator('.xan-count')).toHaveText('Schritt 6 von 7');
  expect(errors).toEqual([]);
});

test('explainer "anfrage" on a phone: the stations stack in a column', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await docWith(page, ['anfrage']);
  const svg = page.locator('.xpl[data-explainer="anfrage"] .xan-diagram');
  await expect(svg).toBeVisible();
  const vb = (await svg.getAttribute('viewBox'))!.split(' ').map(Number);
  expect(vb[3]).toBeGreaterThan(vb[2]);   // taller than wide
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
