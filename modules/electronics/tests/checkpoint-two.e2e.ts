import { expect, test } from '@playwright/test';
import { getPart } from '../../component-library/catalogue';
import { connectEndpoints, stageComponent } from '../../circuit-engine/edits';
import { newCircuit, type PinEndpoint } from '../../circuit-engine/types';

const pin = (instanceId: string, pinId: string): PinEndpoint => ({ kind: 'pin', instanceId, pinId });

test('runs a real analog trace on the authored circuit and exports samples', async ({ page }) => {
  let circuit = newCircuit();
  for (const [instance, id] of [['v', 'ideal-dc-source'], ['g', 'reference-ground'],
    ['r', 'yageo-cfr25-1k'], ['c', 'ideal-capacitor']]) {
    circuit = stageComponent(circuit, getPart(id!, '1.0.0')!, instance!, 'schematic');
  }
  for (const [a, b] of [[pin('v', 'plus'), pin('r', '1')], [pin('v', 'minus'), pin('g', 'gnd')],
    [pin('r', '2'), pin('c', '1')], [pin('c', '2'), pin('g', 'gnd')]]) {
    circuit = connectEndpoints(circuit, 'wire-' + circuit.connections.length, a!, b!);
  }

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Circuit workspace' })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: 'rc.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ schemaVersion: '1.0.0', data: circuit })),
  });
  await page.getByRole('button', { name: 'Simulation', exact: true }).click();
  const lab = page.getByRole('region', { name: 'Circuit simulation' });
  await lab.getByRole('combobox', { name: 'Analysis', exact: true }).selectOption('transient');
  await lab.getByLabel('Playback speed').selectOption('slow');
  await lab.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(lab.getByRole('img', { name: /waveform/ }).first()).toBeVisible();
  await lab.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(lab.getByText(/^Paused · /)).toBeVisible();
  await lab.getByRole('button', { name: 'Resume', exact: true }).click();
  await lab.getByLabel('Playback speed').selectOption('fast');
  await expect(lab.getByText('Completed · 201 / 201 samples', { exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await lab.getByRole('button', { name: 'Download CSV' }).click();
  expect((await download).suggestedFilename()).toBe('simulation-completed.csv');
  await lab.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(lab.getByText('Ready', { exact: true })).toBeVisible();
  await lab.getByLabel('Playback speed').selectOption('slow');
  await lab.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(lab.getByRole('img', { name: /waveform/ }).first()).toBeVisible();
  await lab.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(lab.getByText(/^Stopped · partial trace/)).toBeVisible();
});

test('runs an authored digital clock and exports both logic levels', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Logic clock' }).click();
  await page.getByRole('button', { name: 'Simulation', exact: true }).click();
  const lab = page.getByRole('region', { name: 'Circuit simulation' });
  await lab.getByRole('combobox', { name: 'Analysis', exact: true }).selectOption('digital');
  await lab.getByLabel('Playback speed').selectOption('fast');
  await lab.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(lab.getByText('Completed · 201 / 201 samples', { exact: true })).toBeVisible();
  const csv = page.waitForEvent('download');
  await lab.getByRole('button', { name: 'Download CSV' }).click();
  const stream = await (await csv).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const data = Buffer.concat(chunks).toString('utf8');
  expect(data).toMatch(/,0\n/);
  expect(data).toMatch(/,1\n/);
});

test('edits a sketch and runs an uploaded HEX image in an isolated worker', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Firmware', exact: true }).click();
  const firmware = page.getByRole('region', { name: 'Firmware workspace' });
  await expect(firmware.locator('.monaco-editor')).toBeVisible();
  await expect(firmware.getByLabel('Target board')).toHaveValue('arduino-uno-r3');
  const bundle = page.waitForEvent('download');
  await firmware.getByRole('button', { name: 'Download sketch bundle' }).click();
  expect((await bundle).suggestedFilename()).toBe('uno-sketch.json');

  await firmware.getByLabel('Open Uno HEX').setInputFiles({
    name: 'gpio.hex', mimeType: 'text/plain',
    buffer: Buffer.from(':0800000000E204B905B9FFCFCD\n:00000001FF\n'),
  });
  await expect(firmware.getByText('gpio.hex')).toBeVisible();
  await firmware.getByLabel('Playback speed').selectOption('fast');
  await firmware.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(firmware.getByText('Completed · 321 / 321 samples', { exact: true })).toBeVisible();
  await expect(firmware.getByRole('img', { name: 'D13 · built-in LED waveform' })).toBeVisible();
});
