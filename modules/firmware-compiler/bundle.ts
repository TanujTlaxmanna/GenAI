export const bundleVersion = '1.0.0';
export const maximumBundleSize = 512 * 1024;

export type SourceFile = { path: string; content: string };
export type SketchBundle = { schemaVersion: '1.0.0'; boardId: 'arduino-uno-r3'; files: SourceFile[] };

export function parseBundle(input: unknown): SketchBundle {
  if (!input || typeof input !== 'object' || !('schemaVersion' in input) || input.schemaVersion !== bundleVersion ||
      !('boardId' in input) || input.boardId !== 'arduino-uno-r3' ||
      !('files' in input) || !Array.isArray(input.files) || input.files.length < 1 || input.files.length > 16) {
    throw new Error('Expected an Uno R3 sketch bundle v1 with 1 to 16 files.');
  }
  const used = new Set<string>();
  const encoder = new TextEncoder();
  let total = 0;
  const files = input.files.map(file => {
    if (!file || typeof file !== 'object' || typeof file.path !== 'string' || typeof file.content !== 'string' ||
        (!/^[A-Za-z][A-Za-z0-9_-]{0,31}\.(?:cpp|c|h|hpp)$/.test(file.path) && file.path !== 'sketch.ino') ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(file.path) ||
        /[\u0000]/.test(file.content)) {
      throw new Error('Use sketch.ino and flat C/C++ source or header filenames.');
    }
    const key = file.path.toLowerCase();
    if (used.has(key)) throw new Error('Sketch filenames must be unique.');
    used.add(key);
    if (file.content.length > 65536) throw new Error('The total sketch source exceeds 64 KiB.');
    total += encoder.encode(file.content).byteLength;
    return { path: file.path, content: file.content };
  });
  if (!used.has('sketch.ino')) throw new Error('The bundle needs a main sketch.ino file.');
  if (total > 65536) throw new Error('The total sketch source exceeds 64 KiB.');
  return { schemaVersion: bundleVersion, boardId: 'arduino-uno-r3', files };
}
