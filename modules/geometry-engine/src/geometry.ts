import createModule, { type Manifold as Solid } from 'manifold-3d';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Quaternion = [number, number, number, number];
export type Transform = { position: Vec3; rotation: Quaternion; scale: Vec3 };
export type Primitive = 'box' | 'sphere' | 'cylinder' | 'cone' | 'pyramid' | 'wedge' | 'torus' | 'hex-prism';
export type BooleanOperation = 'union' | 'subtract' | 'intersect';

export type Feature = { id: string; transform: Transform } & (
  | { kind: 'primitive'; shape: Primitive; size: Vec3 }
  | { kind: 'boolean'; operation: BooleanOperation; operands: [string, string] }
  | { kind: 'extrude'; profile: Vec2[]; height: number }
  | { kind: 'revolve'; profile: Vec2[]; degrees: number }
  | { kind: 'pattern'; source: string; distribution: 'linear' | 'circular'; count: number; spacing: number }
  | { kind: 'mirror'; source: string; axis: 0 | 1 | 2 }
  | { kind: 'mesh'; vertices: number[]; triangles: number[] }
);

export type MeshData = { id: string; vertices: Float32Array; triangles: Uint32Array; volume: number };

let kernel: ReturnType<typeof loadKernel> | undefined;
async function loadKernel() {
  const module = await createModule();
  module.setup();
  return module;
}

const circle = (count: number, radius: number, centerX = 0): Vec2[] => Array.from({ length: count }, (_, i) => {
  const angle = i * Math.PI * 2 / count;
  return [centerX + radius * Math.cos(angle), radius * Math.sin(angle)];
});
function canonicalProfile(points: Vec2[]) {
  const area = points.reduce((total, [x, y], i) => {
    const next = points[(i + 1) % points.length];
    return total + x * next[1] - y * next[0];
  }, 0);
  if (Math.abs(area) < 1e-5) throw new Error('The profile has no usable area.');
  const cross = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-5) throw new Error('The profile has a duplicate point.');
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      const c = points[j], d = points[(j + 1) % points.length];
      const overlaps = [0, 1].every(axis =>
        Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis])) <=
        Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])));
      if (overlaps && cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0) {
        throw new Error('The profile intersects itself.');
      }
    }
  }
  return area > 0 ? points : [...points].reverse();
}

function primitive(Manifold: typeof Solid, shape: Primitive) {
  switch (shape) {
    case 'box': return Manifold.cube([1, 1, 1], true);
    case 'sphere': return Manifold.sphere(0.5, 32);
    case 'cylinder': return Manifold.cylinder(1, 0.5, 0.5, 32, true);
    case 'cone': return Manifold.cylinder(1, 0.5, 0, 32, true);
    case 'pyramid': return Manifold.extrude([[[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]], 1, 0, 0, [0, 0], true);
    case 'wedge': return Manifold.extrude([[[-.5, -.5], [.5, -.5], [-.5, .5]]], 1, 0, 0, [1, 1], true);
    case 'hex-prism': return Manifold.cylinder(1, 0.5, 0.5, 6, true);
    case 'torus': return Manifold.revolve([circle(24, .125, .375)], 48);
  }
}

function matrix({ position: [x, y, z], rotation: [a, b, c, w], scale: [i, j, k] }: Transform) {
  return [
    (1 - 2 * (b*b + c*c))*i, 2*(a*b + c*w)*i, 2*(a*c - b*w)*i, 0,
    2*(a*b - c*w)*j, (1 - 2*(a*a + c*c))*j, 2*(b*c + a*w)*j, 0,
    2*(a*c + b*w)*k, 2*(b*c - a*w)*k, (1 - 2*(a*a + b*b))*k, 0,
    x, y, z, 1,
  ] as Parameters<Solid['transform']>[0];
}

export async function evaluateGeometry(features: readonly Feature[]): Promise<MeshData[]> {
  const { Manifold, Mesh } = await (kernel ??= loadKernel().catch(error => {
    kernel = undefined;
    throw error;
  }));
  const solids = new Map<string, Solid>();
  const owned: Solid[] = [];
  const consumed = new Set<string>();
  const localSolids = new Map<string, Solid>();

  function operand(id: string) {
    const solid = solids.get(id);
    if (!solid || consumed.has(id)) throw new Error('A feature uses an unavailable operand.');
    consumed.add(id);
    return solid;
  }

  function build(feature: Feature) {
    switch (feature.kind) {
      case 'primitive': {
        const base = primitive(Manifold, feature.shape);
        owned.push(base);
        return base.scale(feature.size);
      }
      case 'extrude':
        return Manifold.extrude([canonicalProfile(feature.profile)], feature.height);
      case 'revolve':
        if (feature.profile.some(([radius]) => radius < 0)) throw new Error('Revolve radii must be nonnegative.');
        return Manifold.revolve([canonicalProfile(feature.profile)], 64, feature.degrees);
      case 'mesh':
        return new Manifold(new Mesh({
          numProp: 3, vertProperties: new Float32Array(feature.vertices), triVerts: new Uint32Array(feature.triangles),
        }));
      case 'mirror': {
        const normal: Vec3 = [0, 0, 0];
        normal[feature.axis] = 1;
        return operand(feature.source).mirror(normal);
      }
      case 'pattern': {
        const source = operand(feature.source);
        const copies = [source];
        for (let i = 1; i < feature.count; i++) {
          const copy = feature.distribution === 'linear'
            ? source.translate([i * feature.spacing, 0, 0])
            : source.rotate([0, 0, i * feature.spacing]);
          owned.push(copy);
          copies.push(copy);
        }
        return Manifold.union(copies);
      }
      case 'boolean': {
        const left = operand(feature.operands[0]);
        const right = operand(feature.operands[1]);
        if (feature.operation === 'union') return left.add(right);
        if (feature.operation === 'subtract') return left.subtract(right);
        return left.intersect(right);
      }
    }
  }

  try {
    for (const feature of features) {
      let solid: Solid;
      try {
        solid = build(feature);
        owned.push(solid);
        if (solid.status() !== 'NoError') throw new Error('The geometry kernel rejected a solid.');
        if (solid.isEmpty()) throw new Error('The operation produced an empty solid.');
        if (solid.numTri() > 100_000) throw new Error('The solid exceeds the geometry complexity limit.');
      } catch (error) {
        throw new Error(`${feature.kind}: ${error instanceof Error ? error.message : 'Geometry failed.'}`);
      }
      localSolids.set(feature.id, solid);
      const transformed = solid.transform(matrix(feature.transform));
      owned.push(transformed);
      solids.set(feature.id, transformed);
    }
    const roots: MeshData[] = [];
    let triangleCount = 0;
    for (const [id, solid] of localSolids) {
      if (consumed.has(id)) continue;
      const mesh = solid.getMesh();
      triangleCount += mesh.triVerts.length / 3;
      if (triangleCount > 200_000) throw new Error('The project exceeds the tessellation budget.');
      const vertices = new Float32Array(mesh.numVert * 3);
      for (let i = 0; i < mesh.numVert; i++) {
        const offset = i * mesh.numProp;
        vertices.set(mesh.vertProperties.subarray(offset, offset + 3), i * 3);
      }
      roots.push({ id, vertices, triangles: new Uint32Array(mesh.triVerts), volume: solids.get(id)!.volume() });
    }
    return roots;
  } finally {
    for (const solid of owned.reverse()) solid.delete();
  }
}
