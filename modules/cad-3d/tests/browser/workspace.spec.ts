import { expect, test } from '@playwright/test';

test('desktop viewport creates geometry, combines it, undoes, and simulates a real step', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Box', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Box 1' })).toBeChecked();
  await page.getByRole('button', { name: 'Sphere', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Sphere 2' })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Box 1' }).check();
  await page.getByRole('button', { name: 'union', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'union', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('checkbox', { name: 'Sphere 2' })).toBeVisible();
  await page.getByLabel('Camera projection').selectOption('orthographic');
  await page.getByRole('button', { name: 'Step' }).click();
  await expect(page.getByText('Tick 1 · 0.008 s')).toBeVisible();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByText('Ready', { exact: true })).toBeVisible();
  await expect(page.locator('.cad-workspace').getByRole('alert')).toHaveCount(0);
});

test('phone can edit a transform and restore the downloaded section', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByLabel('Workplane').selectOption('YZ');
  await page.getByRole('button', { name: 'Cylinder', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Position X' })).toHaveValue('10');
  const x = page.getByRole('spinbutton', { name: 'Position X' });
  await x.fill('21');
  await x.press('Enter');
  await expect(x).toHaveValue('21');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CAD section' }).click();
  const exported = await download;
  await page.reload();
  const input = page.getByLabel('Open CAD section');
  await expect(input).toBeEnabled();
  await input.setInputFiles((await exported.path())!);
  await page.getByRole('checkbox', { name: 'Cylinder 1' }).check();
  await expect(page.getByRole('spinbutton', { name: 'Position X' })).toHaveValue('21');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
