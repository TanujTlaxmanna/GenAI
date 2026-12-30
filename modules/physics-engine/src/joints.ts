import Rapier from '@dimforge/rapier3d-compat';
import type { BodyInput } from './simulation';

type Axis = 'x' | 'y' | 'z';
type Vector = [number, number, number];
type Coupling = { id: string; bodies: [string, string]; anchor: Vector };
export type JointInput = Coupling & (
  | { kind: 'fixed' | 'ball' }
  | { kind: 'hinge'; axis: Axis }
  | { kind: 'slider'; axis: Axis; travelMm: number }
  | { kind: 'spring'; lengthMm: number; stiffness: number; damping: number }
  | { kind: 'motor'; axis: Axis; rpm: number }
);

const vec = ([x, y, z]: Vector) => ({ x, y, z });
const axes: Record<Axis, Vector> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const inverse = ([x, y, z, w]: BodyInput['rotation']) => ({ x: -x, y: -y, z: -z, w });
function toLocal([x, y, z]: Vector, body: BodyInput): Vector {
  const { x: a, y: b, z: c, w } = inverse(body.rotation);
  const i = 2 * (b * z - c * y), j = 2 * (c * x - a * z), k = 2 * (a * y - b * x);
  return [x + w * i + b * k - c * j, y + w * j + c * i - a * k, z + w * k + a * j - b * i];
}
function localAnchor(anchor: Vector, body: BodyInput) {
  const delta: Vector = [(anchor[0] - body.position[0]) / 1000,
    (anchor[1] - body.position[1]) / 1000, (anchor[2] - body.position[2]) / 1000];
  return vec(toLocal(delta, body));
}
type BuiltBody = { input: BodyInput; body: Rapier.RigidBody };

export function buildJoints(world: Rapier.World, joints: readonly JointInput[], byId: Map<string, BuiltBody>) {
  for (const joint of joints) {
    const left = byId.get(joint.bodies[0]);
    const right = byId.get(joint.bodies[1]);
    if (!left || !right || left === right || left.input.fixed && right.input.fixed) {
      throw new Error('A joint needs two distinct supported bodies, with at least one dynamic body.');
    }
    const a = localAnchor(joint.anchor, left.input), b = localAnchor(joint.anchor, right.input);
    const definition = (() => {
      switch (joint.kind) {
        case 'fixed': return Rapier.JointData.fixed(a, inverse(left.input.rotation), b, inverse(right.input.rotation));
        case 'ball': return Rapier.JointData.spherical(a, b);
        case 'spring':
          return Rapier.JointData.spring(joint.lengthMm / 1000, joint.stiffness, joint.damping,
            { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
        case 'slider': {
          const axis1 = toLocal(axes[joint.axis], left.input), axis2 = toLocal(axes[joint.axis], right.input);
          if (axis1.some((value, i) => Math.abs(value - axis2[i]) > 1e-4)) {
            throw new Error('Slider bodies must share the selected local axis direction.');
          }
          return Rapier.JointData.prismatic(a, b, vec(axis1));
        }
        case 'hinge':
        case 'motor':
          return Rapier.JointData.revoluteWithAxes(a, b,
            vec(toLocal(axes[joint.axis], left.input)), vec(toLocal(axes[joint.axis], right.input)));
      }
    })();
    const attached = world.createImpulseJoint(definition, left.body, right.body, true);
    attached.setContactsEnabled(false);
    if (joint.kind === 'slider' && attached instanceof Rapier.PrismaticImpulseJoint) {
      const travel = joint.travelMm / 1000;
      attached.setLimits(-travel, travel);
    }
    if (joint.kind === 'motor' && attached instanceof Rapier.RevoluteImpulseJoint) {
      attached.configureMotorVelocity(joint.rpm * Math.PI / 30, 1);
    }
  }
}
