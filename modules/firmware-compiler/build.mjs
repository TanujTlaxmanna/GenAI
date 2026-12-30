import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { uno } from '../embedded-ide/boards.ts';
import { parseIntelHex } from '../embedded-ide/intel-hex.ts';
import { maximumBundleSize, parseBundle } from './bundle.ts';

const run = promisify(execFile);

export async function compileTrustedSketch(bundle, executable = process.env.ARDUINO_CLI ?? 'arduino-cli') {
  const sketch = parseBundle(bundle);
  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(join(temporaryRoot, 'genai-uno-'));
  try {
    const source = join(directory, 'sketch');
    const output = join(directory, 'out');
    for (const path of [source, output, join(directory, 'user')]) await mkdir(path);
    const env = { ...process.env, ARDUINO_DIRECTORIES_USER: join(directory, 'user') };
    const execute = (args, timeout) => run(executable, args, { cwd: directory, env, timeout, maxBuffer: 1024 * 1024,
      windowsHide: true, encoding: 'utf8' });
    const { stdout: version } = await execute(['version', '--format', 'json'], 10000);
    if (JSON.parse(version).VersionString !== uno.cliVersion) {
      throw new Error('Expected Arduino CLI version ' + uno.cliVersion + '.');
    }
    const { stdout: packages } = await execute(['core', 'list', '--format', 'json'], 20000);
    if (!JSON.parse(packages).platforms?.some(platform => platform.id === uno.package && platform.installed_version === uno.coreVersion)) {
      throw new Error('Expected preinstalled Arduino board core ' + uno.package + '@' + uno.coreVersion + '.');
    }
    for (const file of sketch.files) await writeFile(join(source, file.path), file.content, { flag: 'wx' });
    const { stdout, stderr } = await execute([
      'compile', '--fqbn', uno.fqbn, '--jobs', '2',
      '--build-path', join(directory, 'build'), '--output-dir', output, source,
    ], 180000).catch(error => {
      if (error.killed) throw new Error('The Arduino compiler exceeded its three-minute build limit.');
      throw error;
    });
    const file = join(output, 'sketch.ino.hex');
    if ((await stat(file)).size > 192 * 1024) throw new Error('The compiler produced an oversized HEX file.');
    const hex = await readFile(file, 'utf8');
    parseIntelHex(hex, uno.flashBytes);
    return { hex, log: [stdout, stderr].filter(Boolean).join('\n') };
  } finally {
    if (/^genai-uno-[a-z0-9]+$/i.test(relative(temporaryRoot, await realpath(directory)))) {
      await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  }
}

async function main(args) {
  if (args.length !== 3 || args[0] !== '--trusted-local-source' || !args[2].toLowerCase().endsWith('.hex')) {
    throw new Error('Usage: node modules/firmware-compiler/build.mjs --trusted-local-source sketch.json output.hex');
  }
  const [, input, output] = args;
  if ((await stat(input)).size > maximumBundleSize) throw new Error('The sketch bundle exceeds 512 KiB.');
  const result = await compileTrustedSketch(JSON.parse(await readFile(input, 'utf8')));
  await writeFile(output, result.hex, { flag: 'wx' });
  process.stdout.write(result.log + '\nWrote ' + basename(output) + '\n');
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch(error => {
    // Compiler diagnostics include the actual file and line reported by avr-gcc.
    process.stderr.write((error.stderr?.trim() || error.message || 'Firmware build failed.') + '\n');
    process.exitCode = 1;
  });
}
