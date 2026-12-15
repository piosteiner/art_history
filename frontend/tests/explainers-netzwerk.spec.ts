// Erklärung "netzwerk" (src/explainers/netzwerk.ts): the network view's pipeline run on live API data, stage by stage.
import { docWith } from './explainer-doc';
import { expect, test } from './fixtures';

const counts = async (box: import('@playwright/test').Locator) => (await box.locator('.xnw-counts b').allTextContents()).map((t) => Number(t.replace(/\D/g, '')));

test('explainer "netzwerk": the stages from the API to the drawing, by buttons and arrow keys; fewer entries and lines at the end', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await docWith(page, ['netzwerk']);
  const box = page.locator('.xpl[data-explainer="netzwerk"]');
  await expect(box.locator('h4')).toHaveText('Wie das Netzwerk entsteht');
  // stage 1: what the live API sent for the first example (the Astronomer)
  await expect(box.locator('.xnw-title')).toHaveText('Schritt 1: Rohdaten aus der API', { timeout: 45_000 });
  await expect(box.locator('.xnw-fn')).toContainText('/v1/graph/artworks/the-astronomer');
  const [n1, e1] = await counts(box);
  expect(n1).toBeGreaterThan(1);
  expect(e1).toBeGreaterThan(0);
  await expect(box.locator('.xnw-svg circle')).toHaveCount(n1);
  // forward by the button, then by the arrow keys on the steps
  await box.getByRole('button', { name: 'Weiter →' }).click();
  await expect(box.locator('.xnw-title')).toHaveText('Schritt 2: Provenienz kürzen');
  await expect(box.locator('.xnw-fn')).toContainText('pruneProvenance()');
  await box.locator('.xnw-steps button[aria-selected=true]').press('ArrowRight');
  await expect(box.locator('.xnw-title')).toHaveText(/^Schritt 3: /);
  await box.locator('.xnw-steps button[aria-selected=true]').press('End');
  await expect(box.locator('.xnw-title')).toHaveText(/Zeichnung$/);
  const [nEnd, eEnd] = await counts(box);
  expect(nEnd).toBeLessThanOrEqual(n1);
  expect(eEnd).toBeLessThanOrEqual(e1);
  await expect(box.getByRole('link', { name: 'Das echte Netzwerk öffnen →' })).toHaveAttribute('href', '/graph/artworks/the-astronomer');
  // another example: a collector's works end up in bundles
  await box.getByRole('button', { name: /Emil Bührle/ }).click();
  await expect(box.locator('.xnw-fn')).toContainText('/v1/graph/people/emil-georg-buhrle', { timeout: 45_000 });
  await box.locator('.xnw-steps button', { hasText: 'Bündel' }).click();
  await expect(box.locator('.xnw-title')).toHaveText(/Bündel$/);
  await expect(box.locator('.xnw-list li').first()).toContainText(/works/);
  expect(errors).toEqual([]);
});
