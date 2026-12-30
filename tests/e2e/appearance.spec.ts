import { expect, test } from '@playwright/test';

test('uses the system theme and remembers a keyboard-selected theme across routes and reloads', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('heading', { name: 'Build what you imagine.' })).toBeVisible();
  const artwork = page.getByRole('img', { name: 'Exploded view of a blue prototype enclosure and its circuit board' });
  await expect(artwork).toBeVisible();
  await expect.poll(() => artwork.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const nextTheme = page.getByRole('button', { name: 'Switch to light mode' });
  await expect(nextTheme).toBeEnabled();
  await nextTheme.focus();
  await nextTheme.press('Enter');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('button', { name: 'Switch to dark mode' })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
