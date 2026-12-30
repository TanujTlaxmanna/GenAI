import Rapier from '@dimforge/rapier3d-compat';
import { buildJoints, type JointInput } from './joints';
export type { JointInput } from './joints';

type Vector = [number, number, number];
type Rotation = [number, number, number, number];
export type BodyInput = {
  id: string;
  vertices: Float32Array;
  position: Vector;
  rotation: Rotation;
  scale: Vector;
  fixed: boolean;
  massKg: number;
  friction: number;
  restitution: number;
};
export type Pose = { id: string; position: Vector; rotation: Rotation; velocity: Vector };

export const STEP_SECONDS = 1 / 120;
const MM_PER_METRE = 1000;
let initialization: Promise<void> | undefined;

export async function createSimulation(inputs: readonly BodyInput[], joints: readonly JointInput[] = []) {
  await (initialization ??= Rapier.init().catch(error => {
    initialization = undefined;
    throw error;
  }));
  const world = new Rapier.World({ x: 0, y: 0, z: -9.81 });
  world.timestep = STEP_SECONDS;
  try {
    // An infinite floor stands at z = 0 in the authored workplane.
    world.createCollider(new Rapier.ColliderDesc(new Rapier.HalfSpace({ x: 0, y: 0, z: 1 })));
    const bodies = inputs.map(input => {
      const [x, y, z] = input.position.map(value => value / MM_PER_METRE);
      const [qx, qy, qz, w] = input.rotation;
      const desc = input.fixed ? Rapier.RigidBodyDesc.fixed() : Rapier.RigidBodyDesc.dynamic().setCcdEnabled(true);
      const body = world.createRigidBody(desc.setTranslation(x, y, z).setRotation({ x: qx, y: qy, z: qz, w }));
      const points = input.vertices.map((value, index) => value * input.scale[index % 3] / MM_PER_METRE);
      const collider = Rapier.ColliderDesc.convexHull(points);
      if (!collider) throw new Error('A body has invalid convex geometry.');
      world.createCollider(collider.setMass(input.massKg)
        .setFriction(input.friction).setRestitution(input.restitution), body);
      return { id: input.id, input, body };
    });
    buildJoints(world, joints, new Map(bodies.map(body => [body.id, body])));
    let tick = 0;
    return {
      snapshot() {
        const poses: Pose[] = bodies.map(({ id, body }) => {
          const p = body.translation();
          const q = body.rotation();
          const v = body.linvel();
          return {
            id,
            position: [p.x * MM_PER_METRE, p.y * MM_PER_METRE, p.z * MM_PER_METRE],
            rotation: [q.x, q.y, q.z, q.w],
            velocity: [v.x, v.y, v.z],
          };
        });
        return { tick, poses };
      },
      step(count: number) {
        if (!Number.isInteger(count) || count < 1 || count > 8) throw new Error('Invalid simulation step count.');
        for (let index = 0; index < count; index++) world.step();
        tick += count;
      },
      dispose() { world.free(); },
    };
  } catch (error) {
    world.free();
    throw error;
  }
}
