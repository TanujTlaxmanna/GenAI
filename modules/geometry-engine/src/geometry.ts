import createModule, { type Manifold as Solid } from 'manifold-3d';

export type Vec3 = [number, number, number];
export type Quaternion = [number, number, number, number];
export type Transform = { position: Vec3; rotation: Quaternion; scale: Vec3 };
export type Primitive = 'box' | 'sphere' | 'cylinder' | 'cone';
export type BooleanOperation = 'union' | 'subtract' | 'intersect';

export type Feature = { id: string; transform: Transform } & (
  | { kind: 'primitive'; shape: Primitive; size: Vec3 }
  | { kind: 'boolean'; operation: BooleanOperation; operands: [string, string] }
);

export type MeshData = { id: string; vertices: Float32Array; triangles: Uint32Array; volume: number };

let kernel: ReturnType<typeof loadKernel> | undefined;
async function loadKernel() {
  const module = await createModule();
  module.setup();
  return module.Manifold;
}

function matrix({ position: [x, y, z], rotation: [a, b, c, w], scale: [i, j, k] }: Transform) {
  // Quaternion rotation with column scaling, in Manifold's column-major affine matrix.
  return [
    (1 - 2 * (b*b + c*c))*i, 2*(a*b + c*w)*i, 2*(a*c - b*w)*i, 0,
    2*(a*b - c*w)*j, (1 - 2*(a*a + c*c))*j, 2*(b*c + a*w)*j, 0,
    2*(a*c + b*w)*k, 2*(b*c - a*w)*k, (1 - 2*(a*a + b*b))*k, 0,
    x, y, z, 1,
  ] as Parameters<Solid['transform']>[0];
}

export async function evaluateGeometry(features: readonly Feature[]): Promise<MeshData[]> {
  const Manifold = await (kernel ??= loadKernel().catch(error => {
    kernel = undefined;
    throw error;
  }));
  const solids = new Map<string, Solid>();
  const owned: Solid[] = [];
  const consumed = new Set<string>();
  const roots: MeshData[] = [];
  // Compute in authored order; the CAD validator guarantees operands precede their consumers.
  const localSolids = new Map<string, Solid>();
  try {
    for (const feature of features) {
      let solid: Solid;
      if (feature.kind === 'primitive') {
        const [x, y, z] = feature.size;
        if (feature.shape === 'box') {
          solid = Manifold.cube([x, y, z], true);
        } else {
          const base = feature.shape === 'sphere'
            ? Manifold.sphere(0.5, 32)
            : Manifold.cylinder(1, 0.5, feature.shape === 'cone' ? 0 : 0.5, 32, true);
          owned.push(base);
          solid = base.scale([x, y, z]);
        }
      } else {
        const [leftId, rightId] = feature.operands;
        const left = solids.get(leftId);
        const right = solids.get(rightId);
        if (!left || !right) throw new Error('Invalid Boolean operands.');
        consumed.add(leftId);
        consumed.add(rightId);
        switch (feature.operation) {
          case 'union': solid = left.add(right); break;
          case 'subtract': solid = left.subtract(right); break;
          case 'intersect': solid = left.intersect(right); break;
        }
        if (solid.isEmpty()) {
          owned.push(solid);
          throw new Error('The Boolean produced an empty solid.');
        }
      }
      owned.push(solid);
      localSolids.set(feature.id, solid);
      if (solid.status() !== 'NoError') throw new Error('The geometry kernel rejected a solid.');
      const transformed = solid.transform(matrix(feature.transform));
      owned.push(transformed);
      solids.set(feature.id, transformed);
    }
    for (const [id, solid] of localSolids) {
      if (consumed.has(id)) continue;
      const mesh = solid.getMesh();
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
