import { expect, test } from '@playwright/test';

test('wires seated leads, switches views, saves a revision and restores it', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('region', { name: 'Circuit editor' });
  await page.getByRole('button', { name: 'DC voltage source' }).click();
  await page.getByRole('button', { name: '1 kΩ resistor' }).click();
  await editor.getByRole('button', { name: 'Seat pin' }).click();
  await editor.getByRole('button', { name: 'V1 Positive', exact: true }).click();
  await editor.getByRole('button', { name: 'Board 1 hole A1', exact: true }).click();
  await editor.getByRole('button', { name: 'R1 Terminal 1', exact: true }).click();
  await editor.getByRole('button', { name: 'Board 1 hole E3', exact: true }).click();
  await editor.getByRole('button', { name: 'Wire', exact: true }).click();
  await editor.getByRole('button', { name: 'Board 1 hole B1', exact: true }).click();
  await editor.getByRole('button', { name: 'Board 1 hole B3', exact: true }).click();
  await expect(editor.getByText('2 parts · 1 wire')).toBeVisible();
  await editor.getByRole('button', { name: 'Undo' }).click();
  await expect(editor.getByText('2 parts · 0 wires')).toBeVisible();
  await editor.getByRole('button', { name: 'Redo' }).click();
  await editor.getByRole('button', { name: 'Schematic' }).click();
  await expect(editor.getByRole('group', { name: 'Schematic diagram' })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'V1 Positive', exact: true })).toBeVisible();

  const exportEvent = page.waitForEvent('download');
  await editor.getByRole('button', { name: 'Download netlist' }).click();
  const download = await exportEvent;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const netlist = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  expect(netlist.nets.some((net: { pins: unknown[] }) => net.pins.length === 2)).toBe(true);

  await page.getByRole('button', { name: 'Save circuit' }).click();
  await expect(page.getByText('Saved revision 1.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Revision 1 · Saved')).toBeVisible();
  await expect(editor.getByText('2 parts · 1 wire')).toBeVisible();
});

test('retains local edits on a stale save from another tab', async ({ page, context }) => {
  await page.goto('/');
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByText('Revision 0 · Saved')).toBeVisible();
  await page.getByRole('button', { name: 'Red LED' }).click();
  await page.getByRole('button', { name: 'Save circuit' }).click();
  await expect(page.getByText('Saved revision 1.')).toBeVisible();
  await other.getByRole('button', { name: 'Signal diode' }).click();
  await other.getByRole('button', { name: 'Save circuit' }).click();
  await expect(other.getByRole('complementary', { name: 'Circuit inspector' }).getByRole('alert'))
    .toContainText('A newer revision already exists');
  await expect(other.getByText('Revision 0 · Unsaved changes')).toBeVisible();
  await expect(other.getByRole('button', { name: 'D1 · Signal diode' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'D1 · Red LED' })).toBeVisible();
});

test('exports and imports a versioned circuit file', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Red LED' }).click();
  const savedFile = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await savedFile;
  const filePath = await download.path();
  await page.getByRole('button', { name: 'Delete selected' }).click();
  await expect(page.getByRole('button', { name: 'D1 · Red LED' })).toHaveCount(0);
  await page.locator('input[type="file"]').setInputFiles(filePath);
  await expect(page.getByRole('button', { name: 'D1 · Red LED' })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'unsupported.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ schemaVersion: '2.0.0', data: {} })),
  });
  await expect(page.getByRole('complementary', { name: 'Circuit inspector' }).getByRole('alert'))
    .toContainText('version is unsupported');
  await expect(page.getByRole('button', { name: 'D1 · Red LED' })).toBeVisible();
});

test('fits a touch viewport and lets users add and orient a component', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Electronics workspace' })).toHaveAttribute('data-device-tier', 'phone');
    await page.getByRole('searchbox', { name: 'Search components' }).fill('diode');
    await page.getByRole('button', { name: 'Signal diode' }).tap();
    await page.getByRole('button', { name: 'Rotate' }).tap();
    await page.getByRole('button', { name: 'Move right' }).tap();
    await expect(page.getByRole('button', { name: 'D1 · Signal diode' })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await context.close();
  }
});

test('has no page-wide overflow on a tablet or laptop', async ({ page }) => {
  for (const viewport of [{ width: 768, height: 1024 }, { width: 1280, height: 720 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Circuit workspace' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test('drags a catalogue part and supports keyboard-accessible wiring and clipboard edits', async ({ page }) => {
  await page.goto('/');
  const editor = page.getByRole('region', { name: 'Circuit editor' });
  await editor.getByRole('button', { name: 'Schematic' }).click();
  await page.getByRole('button', { name: '1 kΩ resistor' }).dragTo(page.getByTestId('diagram-background'), {
    targetPosition: { x: 190, y: 180 },
  });
  await page.getByRole('button', { name: 'DC voltage source' }).click();
  await editor.getByRole('button', { name: 'Wire', exact: true }).click();
  const endpoint = page.getByRole('combobox', { name: 'Choose endpoint' });
  await endpoint.selectOption({ label: 'R1 · Terminal 1' });
  await endpoint.selectOption({ label: 'V1 · Positive' });
  await expect(editor.getByText('2 parts · 1 wire')).toBeVisible();
  await editor.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: 'R1 · 1 kΩ resistor' }).click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('button', { name: 'R2 · 1 kΩ resistor' })).toBeVisible();
  await expect(editor.getByText('3 parts · 1 wire')).toBeVisible();
});
