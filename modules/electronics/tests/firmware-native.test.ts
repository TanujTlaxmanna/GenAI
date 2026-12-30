import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { createFirmwareSession } from '../../circuit-simulation/avr';
import { uno, unoExamples } from '../../embedded-ide/boards';

const run = promisify(execFile);
const command = fileURLToPath(new URL('../../firmware-compiler/build.mjs', import.meta.url));

it.skipIf(!process.env.ARDUINO_CLI)('compiles and emulates Blink with the pinned real Arduino toolchain', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'genai-uno-fixture-'));
  const source = join(directory, 'blink.json');
  const output = join(directory, 'blink.hex');
  try {
    await writeFile(source, JSON.stringify({
      schemaVersion: '1.0.0', boardId: uno.id,
      files: [{ path: 'sketch.ino', content: unoExamples.blink }],
    }));
    const compilation = await run(process.execPath, [command, '--trusted-local-source', source, output], { timeout: 200000 });
    expect(compilation.stdout).toContain('Wrote blink.hex');
    const session = createFirmwareSession({ analysis: 'firmware', boardId: uno.id,
      hex: await readFile(output, 'utf8'), duration: 0.13, samples: 131 });
    const samples = Array.from({ length: session.total }, () => session.next().values.at(-1));
    expect(samples.slice(1, 24)).toContain(1);
    expect(samples.slice(28, 47)).toContain(0);
    expect(samples.slice(54, 72)).toContain(1);

    await writeFile(source, JSON.stringify({ schemaVersion: '1.0.0', boardId: uno.id,
      files: [{ path: 'sketch.ino', content: 'void setup() { invalidIdentifier; } void loop() {}' }] }));
    await expect(run(process.execPath, [command, '--trusted-local-source', source, join(directory, 'invalid.hex')], {
      timeout: 200000,
    })).rejects.toMatchObject({ stderr: expect.stringMatching(/sketch\.ino:\d+.*error.*invalidIdentifier/s) });
  } finally {
    for (const file of [source, output, join(directory, 'invalid.hex')]) {
      await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
    await rmdir(directory);
  }
}, 420000);
