import { unzipSync, zipSync, strToU8, strFromU8 } from 'three/addons/libs/fflate.module.js';
import type { Vec2 } from '@engineering-platform/geometry-engine';

export type Surface = { vertices: number[]; triangles: number[] };
const core = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';
const relationship = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel';
const ext = 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml';
const modelPart = '3D/3dmodel.model';
const xml = '<?xml version="1.0" encoding="UTF-8"?>';
const units: Record<string, number> = { micron: .001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

function attributes(source: string) {
  return new Map([...source.matchAll(/([\w:-]+)\s*=\s*"([^"<>]*)"/g)].map(match => [match[1], match[2]]));
}

function rows(source: string, tag: 'vertex' | 'triangle', fields: string[], integer: boolean, limit: number) {
  const expression = tag === 'vertex' ? /<vertex\s+([^<>]+?)\s*\/>/g : /<triangle\s+([^<>]+?)\s*\/>/g;
  const data: number[] = [];
  if (source.replace(expression, '').trim()) throw new Error('The 3MF mesh contains unsupported markup.');
  for (const item of source.matchAll(expression)) {
    const values = attributes(item[1]);
    if (values.size !== fields.length || data.length / 3 >= limit) throw new Error('Unsupported attributes or oversized 3MF mesh.');
    for (const field of fields) {
      const literal = values.get(field) ?? '';
      if (!(integer ? /^\d+$/ : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i).test(literal)) {
        throw new Error('Invalid numeric 3MF mesh attribute.');
      }
      const number = Number(literal);
      if (!Number.isFinite(number)) throw new Error('The 3MF mesh contains a non-finite number.');
      data.push(number);
    }
  }
  return data;
}
export function decode3mf(buffer: ArrayBuffer): Surface {
  const selected = new Set<string>();
  let oversize = false;
  const packageFiles = unzipSync(new Uint8Array(buffer), { filter: entry => {
    if (entry.name !== modelPart && entry.name !== '_rels/.rels') return false;
    if (selected.has(entry.name) || entry.originalSize > (entry.name === modelPart ? 850_000 : 4096)) {
      oversize = true;
      return false;
    }
    selected.add(entry.name);
    return true;
  } });
  if (oversize || !packageFiles[modelPart] || !packageFiles['_rels/.rels']) throw new Error('Expected a bounded core 3MF model package.');
  const rels = strFromU8(packageFiles['_rels/.rels']);
  const targets = [...rels.matchAll(/<Relationship\s+([^<>]+?)\s*\/>/g)].map(match => attributes(match[1]));
  if (!targets.some(target => target.get('Target')?.replace(/^\//, '') === modelPart && target.get('Type') === relationship) ||
      targets.some(target => target.get('TargetMode') === 'External')) throw new Error('External or unresolved 3MF package relationships.');
  const model = strFromU8(packageFiles[modelPart]);
  // The prototype handles the core single-object mesh subset, without XML entities or extensions.
  if (/<!|&|<components\b|<texture\b/i.test(model)) throw new Error('The 3MF model uses unsupported markup.');
  const envelope = /<model\b([^<>]*)>/.exec(model);
  const master = envelope && attributes(envelope[1]);
  const unit = master?.get('unit') ?? 'millimeter';
  if (master?.get('xmlns') !== core || !Object.hasOwn(units, unit)) throw new Error('Unsupported 3MF core namespace or unit.');
  const objects = [...model.matchAll(/<object\b([^<>]*)>([\s\S]*?)<\/object>/g)];
  const items = [...model.matchAll(/<item\s+([^<>]+?)\s*\/>/g)];
  if (objects.length !== 1 || items.length !== 1) throw new Error('3MF import supports one mesh and one build item.');
  const object = attributes(objects[0][1]), item = attributes(items[0][1]);
  if (!object.get('id') || item.get('objectid') !== object.get('id') || item.size !== 1) {
    throw new Error('3MF build transforms and references are restricted to the contained mesh.');
  }
  const mesh = /^\s*<mesh>\s*<vertices>([\s\S]*?)<\/vertices>\s*<triangles>([\s\S]*?)<\/triangles>\s*<\/mesh>\s*$/.exec(objects[0][2]);
  if (!mesh) throw new Error('Expected a single triangle mesh.');
  return { vertices: rows(mesh[1], 'vertex', ['x', 'y', 'z'], false, 4000).map(value => value * units[unit]),
    triangles: rows(mesh[2], 'triangle', ['v1', 'v2', 'v3'], true, 8000) };
}

export function encode3mf({ vertices, triangles }: Surface) {
  const points: string[] = [], faces: string[] = [];
  for (let i = 0; i < vertices.length; i += 3) points.push(`<vertex x="${vertices[i]}" y="${vertices[i + 1]}" z="${vertices[i + 2]}"/>`);
  for (let i = 0; i < triangles.length; i += 3) faces.push(`<triangle v1="${triangles[i]}" v2="${triangles[i + 1]}" v3="${triangles[i + 2]}"/>`);
  const archive = zipSync({
    '[Content_Types].xml': strToU8(`${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="${ext}"/></Types>`),
    '_rels/.rels': strToU8(`${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/${modelPart}" Id="model" Type="${relationship}"/></Relationships>`),
    [modelPart]: strToU8(`${xml}<model unit="millimeter" xmlns="${core}"><resources><object id="1" type="model"><mesh><vertices>${points.join('')}</vertices><triangles>${faces.join('')}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`),
  });
  return new Uint8Array(archive).buffer;
}

export function encodeSvgOutline(profile: Vec2[]) {
  const svg = profile.map(([x, y]) => [x, -y]);
  const x = svg.map(point => point[0]), y = svg.map(point => point[1]);
  const a = Math.min(...x), b = Math.min(...y), width = Math.max(...x) - a, height = Math.max(...y) - b;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="${a} ${b} ${width} ${height}"><polygon points="${svg.map(point => point.join(',')).join(' ')}"/></svg>`;
}
