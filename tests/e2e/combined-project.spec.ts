import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const title = 'Combined enclosure and circuit';
const revisionStatus = (page: Page) => page.locator('.editor-heading').getByRole('status');

async function readRevision(page: Page, projectId: string, revision: number) {
  const response = await page.request.get(`/api/v1/projects/${projectId}/revisions/${revision}`);
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()).data;
}

test('saves both editors through PostgreSQL, rejects a stale write and restores both sections', async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/auth/sign-up');
  const username = 'gate1_' + randomUUID().slice(0, 8);
  await page.getByLabel('Display name').fill('Gate 1 Tester');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Email').fill(username + '@example.test');
  await page.getByLabel('Password').fill('Gate 1 fixture passphrase!');
  await page.getByLabel('Age group').selectOption('18plus');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('link', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill(title);
  await page.getByLabel('Project type').selectOption('combined');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  const projectId = new URL(page.url()).pathname.split('/')[2];

  await page.getByRole('link', { name: 'Open 3D CAD' }).click();
  await expect(page.getByLabel('3D model viewport')).toBeVisible();
  await page.getByRole('button', { name: 'Box', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Box 1' })).toBeChecked();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('checkbox', { name: 'Box 1' })).toBeChecked();
  await expect(revisionStatus(page)).toContainText('Unsaved changes');
  await page.getByRole('button', { name: 'Save project' }).click();
  await expect(revisionStatus(page)).toHaveText('Saved revision 2');

  await page.getByRole('link', { name: 'Open Circuits' }).click();
  await page.getByRole('complementary', { name: 'Component catalogue' }).getByRole('button', { name: /^Red LED/ }).click();
  await expect(page.getByRole('button', { name: 'D1 · Red LED' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.getByRole('button', { name: 'D1 · Red LED' })).toBeVisible();
  await expect(revisionStatus(page)).toContainText('Unsaved changes');
  await page.getByRole('button', { name: 'Save circuit' }).click();
  await expect(revisionStatus(page)).toHaveText('Saved revision 3');
  const firstCombined = await readRevision(page, projectId, 3);
  expect(firstCombined.sections.cad.data.features).toMatchObject([{ shape: 'box' }]);
  expect(firstCombined.sections.electronics.data.components).toMatchObject([{ reference: 'D1' }]);

  const stale = await context.newPage();
  try {
    await stale.goto(page.url());
    await expect(revisionStatus(stale)).toHaveText('Saved revision 3');

    await page.getByRole('link', { name: 'Open 3D CAD' }).click();
    await expect(page.getByRole('checkbox', { name: 'Box 1' })).toBeVisible();
    await page.getByRole('button', { name: 'Sphere', exact: true }).click();
    await page.getByRole('button', { name: 'Save project' }).click();
    await expect(revisionStatus(page)).toHaveText('Saved revision 4');
    const afterCad = await readRevision(page, projectId, 4);
    expect(afterCad.sections.electronics).toEqual(firstCombined.sections.electronics);
    expect(afterCad.sections.cad.data.features).toHaveLength(2);

    await stale.getByRole('complementary', { name: 'Component catalogue' }).getByRole('button', { name: /^Signal diode/ }).click();
    await stale.getByRole('button', { name: 'Save circuit' }).click();
    await expect(stale.getByText('A newer revision was saved elsewhere. Your changes are still in this editor.')).toBeVisible();
    await expect(revisionStatus(stale)).toContainText('Unsaved changes');
    await expect(stale.getByRole('button', { name: 'D2 · Signal diode' })).toBeVisible();
    stale.once('dialog', dialog => dialog.accept());
    await stale.getByRole('button', { name: 'Reload saved revision' }).click();
    await expect(revisionStatus(stale)).toHaveText('Saved revision 4');
    await expect(stale.getByRole('button', { name: 'D2 · Signal diode' })).toHaveCount(0);
  } finally { await stale.close(); }

  await page.getByRole('link', { name: 'Open Circuits' }).click();
  await expect(page.getByRole('button', { name: 'D1 · Red LED' })).toBeVisible();
  await page.getByRole('complementary', { name: 'Component catalogue' }).getByRole('button', { name: /^1 kΩ resistor/ }).click();
  await page.getByRole('button', { name: 'Save circuit' }).click();
  await expect(revisionStatus(page)).toHaveText('Saved revision 5');
  const afterCircuit = await readRevision(page, projectId, 5);
  expect(afterCircuit.sections.cad.data.features).toHaveLength(2);
  expect(afterCircuit.sections.electronics.data.components).toHaveLength(2);

  await page.getByRole('link', { name: 'Project settings' }).click();
  const revision3 = page.getByRole('listitem').filter({ has: page.getByText('Revision 3', { exact: true }) });
  await revision3.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('An updated revision was created from revision 3.')).toBeVisible();
  const restored = await readRevision(page, projectId, 6);
  expect(restored.sections).toEqual(firstCombined.sections);
  expect((await readRevision(page, projectId, 5)).sections).toEqual(afterCircuit.sections);

  await page.getByRole('link', { name: 'Open 3D CAD' }).click();
  await expect(page.getByRole('checkbox', { name: 'Box 1' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Sphere 2' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Open Circuits' }).click();
  await expect(page.getByRole('button', { name: 'D1 · Red LED' })).toBeVisible();
  await expect(page.getByRole('button', { name: /R1 ·/ })).toHaveCount(0);
  await expect(revisionStatus(page)).toHaveText('Saved revision 6');
});
