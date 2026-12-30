import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

for (const width of [390, 1280]) {
  test('account, project creation and sign-out at width ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    await page.goto('/');
    await page.getByRole('link', { name: 'Create an account' }).click();
    const username = 'browser_' + randomUUID().slice(0, 8);
    await page.getByLabel('Display name').fill('Preview Tester');
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Email').fill(username + '@example.test');
    await page.getByLabel('Password').fill('Preview passphrase 201!');
    await page.getByLabel('Age group').selectOption('18plus');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await page.getByRole('link', { name: 'New project' }).click();
    await page.getByLabel('Project name').fill('Enclosure study');
    await page.getByLabel('Project type').selectOption('combined');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('heading', { name: 'Enclosure study' })).toBeVisible();
    await page.getByLabel('Project name').fill('Enclosure revision');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByRole('heading', { name: 'Enclosure revision' })).toBeVisible();
    await expect(page.getByText('Revision 1', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });
}
