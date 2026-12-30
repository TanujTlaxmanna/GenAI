import type { Primitive, Vec3 } from '../../geometry-engine/src/geometry';

export const blockShapes = ['box', 'sphere', 'cylinder', 'cone', 'pyramid', 'wedge', 'torus', 'hex-prism'] as const;
export type BlockKind = 'shape' | 'move' | 'rotate' | 'scale' | 'color' | 'set' | 'math' | 'repeat' | 'if' | 'call';
type Expression = number | string;
export type Block = { id: string } & (
  | { kind: 'shape'; shape: Primitive; size: [Expression, Expression, Expression] }
  | { kind: 'move' | 'rotate' | 'scale'; axes: [Expression, Expression, Expression] }
  | { kind: 'color'; color: string }
  | { kind: 'set'; name: string; value: Expression }
  | { kind: 'math'; name: string; operator: '+' | '-' | '*' | '/'; left: Expression; right: Expression }
  | { kind: 'repeat'; count: Expression; body: Block[] }
  | { kind: 'if'; left: Expression; right: Expression; comparison: '<' | '>' | '='; body: Block[] }
  | { kind: 'call'; name: string }
);
export type Program = { version: 1; blocks: Block[]; routines: { name: string; body: Block[] }[] };
export type ShapeInstruction = { block: string; shape: Primitive; size: Vec3; position: Vec3; degrees: Vec3; scale: Vec3; color: string };

const identifier = /^[a-z][a-z0-9_]{0,23}$/i;
function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected a block object.');
  return input as Record<string, unknown>;
}
function variable(input: unknown) {
  if (typeof input !== 'string' || !identifier.test(input)) throw new Error('Use a name like step or size_mm.');
  return input;
}
function expression(input: unknown): Expression {
  if (typeof input === 'number' && Number.isFinite(input) && Math.abs(input) <= 10_000) return input;
  if (typeof input === 'string' && input.startsWith('$')) return '$' + variable(input.slice(1));
  throw new Error('Use a number or a variable reference such as $step.');
}
function vector(input: unknown): [Expression, Expression, Expression] {
  if (!Array.isArray(input) || input.length !== 3) throw new Error('Expected three coordinate values.');
  return [expression(input[0]), expression(input[1]), expression(input[2])];
}

export function readProgram(input: unknown): Program {
  const envelope = record(input);
  if (envelope.version !== 1 || !Array.isArray(envelope.routines) || envelope.routines.length > 8) throw new Error('Unsupported Codeblocks program.');
  const ids = new Set<string>();
  function sequence(items: unknown, depth: number): Block[] {
    if (!Array.isArray(items) || depth > 8 || items.length > 80) throw new Error('A block list exceeds its depth or size budget.');
    return items.map(item => {
      const block = record(item);
      const id = typeof block.id === 'string' && /^[\w-]{1,64}$/.test(block.id) ? block.id : '';
      if (!id || ids.has(id) || ids.size >= 100) throw new Error('The program has duplicate identifiers or too many blocks.');
      ids.add(id);
      try {
        switch (block.kind) {
          case 'shape':
            if (typeof block.shape !== 'string' || !blockShapes.includes(block.shape as Primitive)) throw new Error('Unknown shape.');
            return { id, kind: 'shape', shape: block.shape as Primitive, size: vector(block.size) };
          case 'move': case 'rotate': case 'scale':
            return { id, kind: block.kind, axes: vector(block.axes) };
          case 'color':
            if (typeof block.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(block.color)) throw new Error('Use a six-digit color.');
            return { id, kind: 'color', color: block.color };
          case 'set':
            return { id, kind: 'set', name: variable(block.name), value: expression(block.value) };
          case 'math':
            if (block.operator !== '+' && block.operator !== '-' && block.operator !== '*' && block.operator !== '/') throw new Error('Unknown operator.');
            return { id, kind: 'math', name: variable(block.name), operator: block.operator, left: expression(block.left), right: expression(block.right) };
          case 'repeat':
            return { id, kind: 'repeat', count: expression(block.count), body: sequence(block.body, depth + 1) };
          case 'if':
            if (block.comparison !== '<' && block.comparison !== '>' && block.comparison !== '=') throw new Error('Unknown comparison.');
            return { id, kind: 'if', comparison: block.comparison, left: expression(block.left), right: expression(block.right), body: sequence(block.body, depth + 1) };
          case 'call':
            return { id, kind: 'call', name: variable(block.name) };
          default: throw new Error('Unknown block type.');
        }
      } catch (error) {
        throw new Error(`Block ${id}: ${error instanceof Error ? error.message : 'Invalid block.'}`);
      }
    });
  }
  const blocks = sequence(envelope.blocks, 0);
  const routineNames = new Set<string>();
  const routines = envelope.routines.map(item => {
    const routine = record(item), name = variable(routine.name);
    if (routineNames.has(name)) throw new Error('Routine names must be unique.');
    routineNames.add(name);
    return { name, body: sequence(routine.body, 0) };
  });
  return { version: 1, blocks, routines };
}

export function runProgram(input: unknown, limit = 48): ShapeInstruction[] {
  const program = readProgram(input);
  const variables = new Map<string, number>();
  const routines = new Map(program.routines.map(routine => [routine.name, routine.body]));
  const shapes: ShapeInstruction[] = [];
  const active = new Set<string>();
  let budget = 512;
  let position: Vec3 = [0, 0, 10], degrees: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1], color = '#7165ff';
  function value(source: Expression) {
    if (typeof source === 'number') return source;
    const result = variables.get(source.slice(1));
    if (result === undefined) throw new Error(`Undefined variable ${source}.`);
    return result;
  }
  function bounded(next: number, min: number, max: number) {
    if (!Number.isFinite(next) || next < min || next > max) throw new Error('A computed value is outside its supported range.');
    return next;
  }
  function execute(blocks: Block[], depth: number) {
    if (depth > 12) throw new Error('The execution stack is too deep.');
    for (const block of blocks) {
      if (--budget < 0) throw new Error('The program exceeded 512 block evaluations.');
      try {
        switch (block.kind) {
          case 'shape': {
            if (shapes.length >= limit) throw new Error('The program exceeds the remaining shape budget.');
            const size = block.size.map(item => bounded(value(item), .1, 10_000)) as Vec3;
            shapes.push({ block: block.id, shape: block.shape, size, position, degrees, scale, color });
            break;
          }
          case 'move': position = block.axes.map((item, i) => bounded(position[i] + value(item), -10_000, 10_000)) as Vec3; break;
          case 'rotate': degrees = block.axes.map(item => bounded(value(item), -360, 360)) as Vec3; break;
          case 'scale': scale = block.axes.map(item => bounded(value(item), .01, 100)) as Vec3; break;
          case 'color': color = block.color; break;
          case 'set': variables.set(block.name, value(block.value)); break;
          case 'math': {
            const a = value(block.left), b = value(block.right);
            const result = block.operator === '+' ? a + b : block.operator === '-' ? a - b : block.operator === '*' ? a * b : a / b;
            variables.set(block.name, bounded(result, -10_000, 10_000));
            break;
          }
          case 'repeat': {
            const count = bounded(value(block.count), 0, 24);
            if (!Number.isInteger(count)) throw new Error('Repeat count must be an integer.');
            for (let i = 0; i < count; i++) execute(block.body, depth + 1);
            break;
          }
          case 'if': {
            const a = value(block.left), b = value(block.right);
            if (block.comparison === '<' ? a < b : block.comparison === '>' ? a > b : a === b) execute(block.body, depth + 1);
            break;
          }
          case 'call': {
            const body = routines.get(block.name);
            if (!body) throw new Error('Routine does not exist.');
            if (active.has(block.name)) throw new Error('Recursive routines are unavailable.');
            active.add(block.name);
            try { execute(body, depth + 1); }
            finally { active.delete(block.name); }
            break;
          }
        }
      } catch (error) {
        throw new Error(`Block ${block.id}: ${error instanceof Error ? error.message : 'Execution failed.'}`);
      }
    }
  }
  execute(program.blocks, 0);
  return shapes;
}
