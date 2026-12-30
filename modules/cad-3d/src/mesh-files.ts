import { BufferGeometry, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { MeshData, Vec2 } from '@engineering-platform/geometry-engine';
import { decode3mf, encode3mf, type Surface } from './print-formats';
import { featureProperties, newProfile, type CadFeature } from './document';

export type ImportFormat = 'stl' | 'obj' | 'glb' | 'gltf' | 'svg' | '3mf';
export type ExportFormat = 'stl' | 'obj' | 'glb' | 'gltf' | '3mf';

const maxImportBytes = 512 * 1024;
const vertexKey = (x: number, y: number, z: number) => [x, y, z].map(value => Math.round(value * 1e5)).join(',');

function weld(raw: Surface) {
  const vertices: number[] = [], triangles: number[] = [];
  const seen = new Map<string, number>();
  if (raw.triangles.length > 24_000) throw new Error('The imported mesh exceeds 8,000 triangles.');
  for (const index of raw.triangles) {
    const [x, y, z] = raw.vertices.slice(index * 3, index * 3 + 3);
    if (![x, y, z].every(Number.isFinite)) throw new Error('The mesh has a non-finite or missing vertex.');
    const key = vertexKey(x, y, z);
    let next = seen.get(key);
    if (next === undefined) {
      next = vertices.length / 3;
      if (next >= 4000) throw new Error('The imported mesh exceeds 4,000 unique vertices.');
      vertices.push(x, y, z);
      seen.set(key, next);
    }
    triangles.push(next);
  }
  inspectMesh({ vertices, triangles });
  return { vertices, triangles };
}

export function inspectMesh({ vertices, triangles }: Surface) {
  if (!triangles.length || triangles.length % 3) throw new Error('The model has no complete triangles.');
  const edges = new Map<string, { count: number; direction: number }>();
  let signedVolume = 0;
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const edge1 = new Vector3(), edge2 = new Vector3();
  for (let i = 0; i < triangles.length; i += 3) {
    const ids = triangles.slice(i, i + 3);
    for (let j = 0; j < 3; j++) {
      const left = ids[j], right = ids[(j + 1) % 3];
      const key = left < right ? left + '/' + right : right + '/' + left;
      const edge = edges.get(key) ?? { count: 0, direction: 0 };
      edge.count++;
      edge.direction += left < right ? 1 : -1;
      edges.set(key, edge);
      for (let axis = 0; axis < 3; axis++) {
        const value = vertices[left * 3 + axis];
        if (!Number.isFinite(value)) throw new Error('The model has a missing or non-finite vertex.');
        low[axis] = Math.min(low[axis], value);
        high[axis] = Math.max(high[axis], value);
      }
    }
    a.fromArray(vertices, ids[0] * 3);
    b.fromArray(vertices, ids[1] * 3);
    c.fromArray(vertices, ids[2] * 3);
    if (edge1.subVectors(b, a).cross(edge2.subVectors(c, a)).lengthSq() < 1e-14) throw new Error('The model has a degenerate triangle.');
    signedVolume += a.dot(edge1.crossVectors(b, c)) / 6;
  }
  const bad = [...edges.values()].filter(edge => edge.count !== 2 || edge.direction !== 0).length;
  if (bad) throw new Error(`The model has ${bad} open, inconsistently wound or non-manifold edges.`);
  if (signedVolume <= 1e-5) throw new Error('The model has reversed winding or no usable volume.');
  return { triangleCount: triangles.length / 3, dimensions: high.map((value, axis) => value - low[axis]), volume: signedVolume };
}
function append(target: Surface, geometry: BufferGeometry, matrix: Matrix4, factor: number, yUp: boolean) {
  const offset = target.vertices.length / 3;
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!position || position.count > 24_000 || (index?.count ?? position.count) > 24_000) throw new Error('Unsupported mesh size.');
  const point = new Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(matrix).multiplyScalar(factor);
    target.vertices.push(...(yUp ? [point.x, -point.z, point.y] : [point.x, point.y, point.z]));
  }
  const count = index?.count ?? position.count;
  if (count % 3) throw new Error('Expected triangle geometry.');
  const reversed = matrix.determinant() < 0;
  for (let i = 0; i < count; i++) {
    const corner = reversed && i % 3 !== 0 ? i + (i % 3 === 1 ? 1 : -1) : i;
    target.triangles.push(offset + (index ? index.getX(corner) : corner));
  }
}

function readGlb(data: ArrayBuffer) {
  const file = new DataView(data);
  if (file.byteLength < 20 || file.getUint32(0, true) !== 0x46546c67 || file.getUint32(4, true) !== 2 ||
      file.getUint32(8, true) !== file.byteLength || file.getUint32(16, true) !== 0x4e4f534a ||
      file.getUint32(12, true) > file.byteLength - 20) throw new Error('Expected a valid GLB 2.0 container.');
  const metadata = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, file.getUint32(12, true))));
  if (!metadata || metadata.images?.length || metadata.extensionsUsed?.length || metadata.skins?.length ||
      metadata.animations?.length || !Array.isArray(metadata.buffers) || metadata.buffers.length !== 1 ||
      metadata.buffers[0].uri !== undefined || metadata.buffers[0].byteLength > file.byteLength ||
      !Array.isArray(metadata.accessors) || metadata.accessors.some((item: { count: number }) => !Number.isInteger(item.count) || item.count < 1 || item.count > 24_000) ||
      metadata.meshes?.some((mesh: { primitives: { mode?: number; targets?: unknown }[] }) =>
        mesh.primitives.some(primitive => primitive.targets || primitive.mode !== undefined && primitive.mode !== 4))) {
    throw new Error('GLB import supports embedded static triangle geometry without images, extensions or external resources.');
  }
  return new GLTFLoader().parseAsync(data, '');
}

function normalizeGltf(data: ArrayBuffer) {
  const metadata = JSON.parse(new TextDecoder().decode(data));
  const uri = metadata?.buffers?.[0]?.uri;
  const prefix = 'data:application/octet-stream;base64,';
  if (metadata?.asset?.version !== '2.0' || metadata.buffers.length !== 1 ||
      typeof uri !== 'string' || !uri.startsWith(prefix)) {
    throw new Error('glTF import accepts one embedded geometry buffer. External files are unavailable.');
  }
  const encoded = uri.slice(prefix.length);
  if (!/^[a-z0-9+/]*={0,2}$/i.test(encoded)) throw new Error('Invalid embedded geometry data.');
  const binary = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
  if (binary.length !== metadata.buffers[0].byteLength) throw new Error('The embedded buffer size does not match its declaration.');
  delete metadata.buffers[0].uri;
  return packGlb(metadata, binary);
}

export async function importModel(data: ArrayBuffer, format: ImportFormat, units: 'mm' | 'in' | 'm', name: string): Promise<CadFeature> {
  if (data.byteLength > maxImportBytes) throw new Error('The source file exceeds 512 KiB.');
  const factor = units === 'in' ? 25.4 : units === 'm' ? 1000 : 1;
  if (format === 'svg') {
    const source = new TextDecoder().decode(data).trim();
    const match = /^<svg(?:\s+[\w:-]+="[^"<>]*")*\s*>\s*<polygon\s+points="([0-9eE.,+\-\s]+)"\s*\/?>(?:\s*<\/polygon>)?\s*<\/svg>$/.exec(source);
    if (!match) throw new Error('SVG import accepts a single plain polygon with numeric points.');
    const coordinates = match[1].trim().split(/[\s,]+/).map(Number);
    if (coordinates.length % 2 || coordinates.length > 128 || !coordinates.every(Number.isFinite)) throw new Error('Invalid SVG polygon coordinates.');
    const profile: Vec2[] = [];
    for (let i = 0; i < coordinates.length; i += 2) profile.push([coordinates[i] * factor, -coordinates[i + 1] * factor]);
    return { ...newProfile('extrude', profile, 5), name };
  }
  if (format === '3mf') return { ...featureProperties(name), kind: 'mesh', ...weld(decode3mf(data)) };
  const surface: Surface = { vertices: [], triangles: [] };
  if (format === 'stl') {
    const geometry = new STLLoader().parse(data);
    try { append(surface, geometry, new Matrix4(), factor, false); }
    finally { geometry.dispose(); }
  } else {
    const yUp = format === 'glb' || format === 'gltf';
    const scene = yUp ? (await readGlb(format === 'gltf' ? normalizeGltf(data) : data)).scene
      : new OBJLoader().parse(new TextDecoder().decode(data));
    scene.updateMatrixWorld(true);
    try {
      scene.traverse(object => {
        if (!(object instanceof Mesh)) return;
        if (surface.triangles.length >= 24_000) throw new Error('The import exceeds the triangle budget.');
        append(surface, object.geometry, object.matrixWorld, yUp ? 1000 : factor, yUp);
      });
    } finally {
      scene.traverse(object => {
        if (object instanceof Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(material => material.dispose());
        }
      });
    }
  }
  return { ...featureProperties(name), kind: 'mesh', ...weld(surface) };
}

export function worldSurface(features: CadFeature[], meshes: MeshData[]): Surface {
  const surface: Surface = { vertices: [], triangles: [] };
  const byId = new Map(features.map(feature => [feature.id, feature]));
  const point = new Vector3();
  for (const mesh of meshes) {
    const feature = byId.get(mesh.id);
    if (!feature) continue;
    const offset = surface.vertices.length / 3;
    const { position, rotation, scale } = feature.transform;
    const matrix = new Matrix4().compose(new Vector3(...position), new Quaternion(...rotation), new Vector3(...scale));
    for (let i = 0; i < mesh.vertices.length; i += 3) {
      point.fromArray(mesh.vertices, i).applyMatrix4(matrix);
      surface.vertices.push(point.x, point.y, point.z);
    }
    for (const index of mesh.triangles) surface.triangles.push(index + offset);
  }
  return surface;
}

function gltf(surface: Surface, binaryFile: boolean) {
  const vertices = new Float32Array(surface.vertices.length);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i += 3) {
    vertices.set([surface.vertices[i] / 1000, surface.vertices[i + 2] / 1000, -surface.vertices[i + 1] / 1000], i);
    for (let j = 0; j < 3; j++) {
      min[j] = Math.min(min[j], vertices[i + j]); max[j] = Math.max(max[j], vertices[i + j]);
    }
  }
  const triangles = new Uint32Array(surface.triangles);
  const length = vertices.byteLength + triangles.byteLength;
  const metadata = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: length }],
    bufferViews: [{ buffer: 0, byteLength: vertices.byteLength, target: 34962 },
      { buffer: 0, byteOffset: vertices.byteLength, byteLength: triangles.byteLength, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: vertices.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5125, count: triangles.length, type: 'SCALAR' }],
  };
  const binary = new Uint8Array(length);
  binary.set(new Uint8Array(vertices.buffer));
  binary.set(new Uint8Array(triangles.buffer), vertices.byteLength);
  if (binaryFile) return packGlb(metadata, binary);
  const parts: string[] = [];
  for (let offset = 0; offset < binary.length; offset += 16_384) {
    parts.push(String.fromCharCode(...binary.subarray(offset, offset + 16_384)));
  }
  return JSON.stringify({ ...metadata, buffers: [{ byteLength: length,
    uri: 'data:application/octet-stream;base64,' + btoa(parts.join('')) }] });
}

function packGlb(metadata: unknown, binary: Uint8Array) {
  const encoded = new TextEncoder().encode(JSON.stringify(metadata));
  const length = Math.ceil(binary.length / 4) * 4;
  const chunkLength = Math.ceil(encoded.length / 4) * 4;
  const output = new ArrayBuffer(28 + chunkLength + length);
  const header = new DataView(output);
  const bytes = new Uint8Array(output);
  header.setUint32(0, 0x46546c67, true); header.setUint32(4, 2, true); header.setUint32(8, output.byteLength, true);
  header.setUint32(12, chunkLength, true); header.setUint32(16, 0x4e4f534a, true);
  bytes.fill(32, 20, 20 + chunkLength); bytes.set(encoded, 20);
  header.setUint32(20 + chunkLength, length, true); header.setUint32(24 + chunkLength, 0x004e4942, true);
  bytes.set(binary, 28 + chunkLength);
  return output;
}

export function exportModel(surface: Surface, format: ExportFormat): string | ArrayBuffer {
  const { vertices, triangles } = surface;
  if (!triangles.length) throw new Error('Add geometry before exporting.');
  if (format === 'glb' || format === 'gltf') return gltf(surface, format === 'glb');
  if (format === '3mf') { inspectMesh(surface); return encode3mf(surface); }
  if (format === 'obj') {
    const lines = ['# GenAI Engineering CAD, millimetres, Z-up'];
    for (let i = 0; i < vertices.length; i += 3) lines.push('v ' + vertices.slice(i, i + 3).join(' '));
    for (let i = 0; i < triangles.length; i += 3) lines.push('f ' + triangles.slice(i, i + 3).map(index => index + 1).join(' '));
    return lines.join('\n') + '\n';
  }
  const buffer = new ArrayBuffer(84 + triangles.length / 3 * 50);
  const view = new DataView(buffer);
  view.setUint32(80, triangles.length / 3, true);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), normal = new Vector3();
  for (let i = 0; i < triangles.length; i += 3) {
    a.fromArray(vertices, triangles[i] * 3);
    b.fromArray(vertices, triangles[i + 1] * 3);
    c.fromArray(vertices, triangles[i + 2] * 3);
    normal.subVectors(b, a).cross(c.clone().sub(a)).normalize();
    let offset = 84 + i / 3 * 50;
    for (const vertex of [normal, a, b, c]) for (const value of vertex.toArray()) {
      view.setFloat32(offset, value, true); offset += 4;
    }
  }
  return buffer;
}
