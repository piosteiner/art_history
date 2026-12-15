// Explainer "provenienz-karte" (src/explainers/provenienz-karte.ts): live provenance maps of four works through the dev
// server's proxy — the schematic map and the list of steps, switching works, a step picked in both.
import { docWith } from './explainer-doc';
import { expect, test } from './fixtures';

test('explainer "provenienz-karte": the Astronomer\'s stops on a schematic map and in a list; another work; a step picked in both', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await docWith(page, ['provenienz-karte']);
  const box = page.locator('.xpl[data-explainer="provenienz-karte"]');
  await expect(box.locator('h4')).toHaveText('Wie die Provenienz auf die Karte kommt');
  await expect(page.locator('span.explainer[data-explainer="provenienz-karte"]')).toHaveCount(0);
  // the Astronomer: numbered stops on the map, its steps listed with why each place
  await expect(box.locator('.xpk-works button[aria-pressed=true]')).toContainText('Astronome');
  await expect(box.locator('svg .xpk-stop circle').first()).toBeVisible();
  expect(await box.locator('svg .xpk-stop').count()).toBeGreaterThan(1);
  await expect(box.locator('.xpk-steps button').first()).toContainText('Schritt 1 von');
  await expect(box.locator('.xpk-steps').first()).toContainText('recorded');
  const before = await box.locator('.xpk-steps button').count();
  // another work: Sisley's Seine — a probable place of creation (hollow) and a different list
  await box.locator('.xpk-works button', { hasText: 'Sisley' }).click();
  await expect(box.locator('.xpk-works button[aria-pressed=true]')).toContainText('Sisley');
  await expect(box.locator('.xpk-steps')).toContainText(/artist_(workplace|residence)/);
  // a probable place: hollow in the list (on the map only where every step at that place is probable, as on the site)
  await expect(box.locator('.xpk-steps .xpk-pin.xpk-hollow').first()).toBeVisible();
  expect(await box.locator('.xpk-steps button').count()).not.toBe(before);
  // a step picked in the list is marked on the map, and a marker picked on the map in the list
  const second = box.locator('.xpk-steps button').nth(1);
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  // (a step with several places — exhibitions, a return — marks each of them)
  await expect(box.locator('svg .xpk-stop.xpk-sel').first()).toBeAttached();
  await box.locator('svg .xpk-stop').first().dispatchEvent('click');
  await expect(box.locator('.xpk-steps button').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});
