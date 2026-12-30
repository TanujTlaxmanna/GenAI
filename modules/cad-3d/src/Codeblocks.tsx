'use client';

import { useState, type ReactNode } from 'react';
import { blockShapes, readProgram, type Block, type BlockKind, type Program } from '../../codeblocks-3d/src/program';

const labels: Record<BlockKind, string> = {
  shape: 'Create shape', move: 'Move cursor', rotate: 'Set rotation', scale: 'Set scale', color: 'Set color',
  set: 'Set variable', math: 'Calculate', repeat: 'Repeat', if: 'If', call: 'Call routine',
};

function fresh(kind: BlockKind): Block {
  const id = crypto.randomUUID();
  switch (kind) {
    case 'shape': return { id, kind, shape: 'box', size: [20, 20, 20] };
    case 'move': return { id, kind, axes: [25, 0, 0] };
    case 'rotate': return { id, kind, axes: [0, 0, 0] };
    case 'scale': return { id, kind, axes: [1, 1, 1] };
    case 'color': return { id, kind, color: '#7165ff' };
    case 'set': return { id, kind, name: 'step', value: 25 };
    case 'math': return { id, kind, name: 'step', operator: '+', left: 15, right: 10 };
    case 'repeat': return { id, kind, count: 2, body: [] };
    case 'if': return { id, kind, left: 1, comparison: '>', right: 0, body: [] };
    case 'call': return { id, kind, name: 'part' };
  }
}
function scalar(input: string) {
  return input.trim() !== '' && Number.isFinite(Number(input)) ? Number(input) : input;
}
function move(blocks: Block[], from: number, to: number) {
  const next = [...blocks];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function Sequence({ blocks, change, depth, name }: { blocks: Block[]; change(blocks: Block[]): void; depth: number; name: string }) {
  const [choice, setChoice] = useState<BlockKind>('shape');
  const [drag, setDrag] = useState<string>();
  function update(index: number, block: Block) { change(blocks.map((previous, n) => n === index ? block : previous)); }
  return <div className="cad-block-sequence">
    <ol className="cad-block-list">{blocks.map((block, index) => <li className="cad-block" key={block.id} title={block.id}
      draggable onDragStart={event => { event.stopPropagation(); setDrag(block.id); }}
      onDragEnd={event => { event.stopPropagation(); setDrag(undefined); }}
      onDragOver={event => { if (drag) { event.preventDefault(); event.stopPropagation(); } }}
      onDrop={event => {
        if (!drag) return;
        event.preventDefault();
        event.stopPropagation();
        const source = blocks.findIndex(item => item.id === drag);
        if (source >= 0 && source !== index) change(move(blocks, source, index));
        setDrag(undefined);
      }}>
      <div className="cad-actions"><strong>{labels[block.kind]}</strong>
        <button type="button" disabled={index === 0} aria-label={'Move ' + labels[block.kind] + ' up'} onClick={() => change(move(blocks, index, index - 1))}>↑</button>
        <button type="button" disabled={index === blocks.length - 1} aria-label={'Move ' + labels[block.kind] + ' down'} onClick={() => change(move(blocks, index, index + 1))}>↓</button>
        <button type="button" onClick={() => change(blocks.filter((_, n) => n !== index))}>Remove block</button>
      </div>
      <Fields block={block} change={value => update(index, value)} depth={depth} />
    </li>)}</ol>
    {depth <= 6 && <div className="cad-actions">
      <label className="cad-field">Block in {name}<select value={choice} onChange={event => setChoice(event.target.value as BlockKind)}>
        {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <button type="button" onClick={() => change([...blocks, fresh(choice)])}>Add block</button>
    </div>}
  </div>;
}

function Fields({ block, change, depth }: { block: Block; change(block: Block): void; depth: number }) {
  function input(label: string, value: number | string, onChange: (value: string) => void): ReactNode {
    return <label className="cad-field">{label}<input value={value} maxLength={32} onChange={event => onChange(event.target.value)} /></label>;
  }
  const variable = 'name' in block ? input('Name', block.name, name => change({ ...block, name })) : null;
  const vector = block.kind === 'shape' ? block.size : 'axes' in block ? block.axes : null;
  return <>
    {block.kind === 'shape' && <label className="cad-field">Primitive<select value={block.shape}
      onChange={event => change({ ...block, shape: event.target.value as typeof block.shape })}>
      {blockShapes.map(shape => <option key={shape}>{shape}</option>)}
    </select></label>}
    {vector && <div className="cad-vector">{vector.map((value, index) => <div key={index}>
      {input(['X', 'Y', 'Z'][index], value, value => {
        const next: typeof vector = [...vector]; next[index] = scalar(value);
        if (block.kind === 'shape') change({ ...block, size: next });
        else if ('axes' in block) change({ ...block, axes: next });
      })}
    </div>)}</div>}
    {block.kind === 'color' && <label className="cad-field">Color<input type="color" value={block.color}
      onChange={event => change({ ...block, color: event.target.value })} /></label>}
    {variable}
    {block.kind === 'set' && input('Value', block.value, value => change({ ...block, value: scalar(value) }))}
    {block.kind === 'repeat' && input('Count', block.count, count => change({ ...block, count: scalar(count) }))}
    {(block.kind === 'math' || block.kind === 'if') && <div className="cad-vector">
      {input('Left', block.left, left => change({ ...block, left: scalar(left) }))}
      <label className="cad-field">Operation<select value={block.kind === 'math' ? block.operator : block.comparison}
        onChange={event => block.kind === 'math'
          ? change({ ...block, operator: event.target.value as typeof block.operator })
          : change({ ...block, comparison: event.target.value as typeof block.comparison })}>
        {(block.kind === 'math' ? ['+', '-', '*', '/'] : ['<', '>', '=']).map(value => <option key={value}>{value}</option>)}
      </select></label>
      {input('Right', block.right, right => change({ ...block, right: scalar(right) }))}
    </div>}
    {'body' in block && <Sequence name={labels[block.kind]} blocks={block.body} depth={depth + 1}
      change={body => change({ ...block, body })} />}
  </>;
}

export function Codeblocks({ preview, download }: {
  preview(program: unknown): void;
  download(data: string, name: string): void;
}) {
  const [program, setProgram] = useState<Program>({ version: 1, blocks: [], routines: [] });
  const [error, setError] = useState('');
  const generated = JSON.stringify(program, null, 2);
  return <div className="cad-advanced-panel">
    <p className="cad-muted">Build a sequence of blocks. Use $name to read a variable. Generated shapes stay separate until you apply the preview.</p>
    <Sequence name="program" blocks={program.blocks} depth={0} change={blocks => setProgram({ ...program, blocks })} />
    {program.routines.map((routine, index) => <fieldset className="cad-block" key={index}>
      <legend>Routine {index + 1}</legend>
      <label className="cad-field">Routine name<input value={routine.name} maxLength={24} onChange={event => {
        const name = event.target.value;
        setProgram({ ...program, routines: program.routines.map((old, n) => n === index ? { ...old, name } : old) });
      }} /></label>
      <Sequence name="routine" blocks={routine.body} depth={0} change={body =>
        setProgram({ ...program, routines: program.routines.map((old, n) => n === index ? { ...old, body } : old) })} />
      <button type="button" onClick={() => setProgram({ ...program, routines: program.routines.filter((_, n) => n !== index) })}>Remove routine</button>
    </fieldset>)}
    <div className="cad-actions">
      <button type="button" disabled={program.routines.length >= 8} onClick={() =>
        setProgram({ ...program, routines: [...program.routines, { name: 'part' + (program.routines.length + 1), body: [] }] })}>Add routine</button>
      <button type="button" disabled={!program.blocks.length} onClick={() => preview(program)}>Preview blocks</button>
      <button type="button" onClick={() => download(generated, 'codeblocks.json')}>Download program</button>
    </div>
    <label className="cad-field">Open program<input type="file" accept=".json,application/json" onChange={async event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      try {
        if (file.size > 48 * 1024) throw new Error('The Codeblocks file exceeds 48 KiB.');
        setProgram(readProgram(JSON.parse(await file.text())));
        setError('');
      } catch (error) { setError(error instanceof Error ? error.message : 'Program could not be opened.'); }
    }} /></label>
    {error && <p role="alert">{error}</p>}
    <details><summary>Generated instructions</summary><pre className="cad-generated">{generated}</pre></details>
  </div>;
}
