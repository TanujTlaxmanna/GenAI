'use client';

import { useId, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { getPart, type Part } from '../component-library/catalogue';
import { boardHeight, boardOrigin, boardWidth, getHoles, terminalRows } from '../circuit-engine/breadboard';
import type { CircuitAnalysis } from '../circuit-engine/connectivity';
import { canvasWidth, diagramHeight, gridSize, snap } from '../circuit-engine/edits';
import { endpointKey, type Circuit, type Component, type Endpoint, type Point, type View } from '../circuit-engine/types';
import styles from './workspace.module.css';

export type Tool = 'select' | 'wire' | 'seat' | 'junction' | 'route' | 'pan';

export function pinPosition(part: Part, pinIndex: number): Point {
  if (part.symbol === 'logic') {
    if (part.pins[pinIndex]?.role === 'logic-out') return { x: 35, y: 0 };
    return { x: -35, y: (pinIndex - (part.pins.length - 2) / 2) * 15 };
  }
  return { x: part.pins.length === 1 || pinIndex === 0 ? -32 : 32, y: 0 };
}

export function PartSymbol({ part }: { part: Part }) {
  switch (part.symbol) {
    case 'resistor':
      return <path d="M-32 0h10l4-8 7 16 7-16 7 16 7-16 7 16 5-8h10" />;
    case 'capacitor':
      return <path d="M-32 0H-5 M-5-13V13 M5-13V13 M5 0H32" />;
    case 'logic':
      return <g>
        <rect x="-22" y="-21" width="44" height="42" rx="4" />
        {part.pins.map((pin, index) => {
          const { x, y } = pinPosition(part, index);
          return <path key={pin.id} d={'M ' + x + ' ' + y + ' H ' + (x < 0 ? -22 : 22)} />;
        })}
        <text className={styles.logicMark} x="0" y="4" textAnchor="middle">{part.simulation.model?.toUpperCase()}</text>
      </g>;
    case 'led':
    case 'diode':
      return <g>
        <path d="M-32 0H-9 M-9-10V10L9 0Z M9-10V10 M9 0H32" />
        {part.symbol === 'led' && <path d="M3-15l8-8m-4 0h4v4m2 7l8-8m-4 0h4v4" />}
      </g>;
    case 'source':
      return <path d="M-32 0h18m28 0h18M0-14a14 14 0 1 1 0 28 14 14 0 1 1 0-28M-9 0h7m-3.5-3.5v7M3 0h7" />;
    case 'ground':
      return <path d="M-32 0H0v9M-11 9h22M-7 14h14M-3 19h6" />;
  }
}

type Props = {
  circuit: Circuit;
  analysis: CircuitAnalysis;
  view: View;
  selected: string[];
  tool: Tool;
  pending: Endpoint | null;
  zoom: number;
  canEdit: boolean;
  onSelect: (id: string, multi?: boolean) => void;
  onEndpoint: (endpoint: Endpoint) => void;
  onMove: (id: string, position: Point) => void;
  onPlacePart: (part: Part, point: Point) => void;
  onCanvas: (point: Point) => void;
};

export function Diagram({ circuit, analysis, view, selected, tool, pending, zoom, canEdit,
  onSelect, onEndpoint, onMove, onPlacePart, onCanvas }: Props) {
  const grid = useId();
  const svg = useRef<SVGSVGElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; from: Point; start: Point; pointerId: number } | null>(null);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [preview, setPreview] = useState<{ id: string; at: Point } | null>(null);
  const boardView = view === 'breadboard';
  const height = diagramHeight(circuit, view);
  const positions = new Map<string, Point>();
  const activeKey = pending ? endpointKey(pending) : null;
  const aliases = new Map(analysis.nets.map((net, index) => [net.id, net.aliases.join(' / ') || 'N' + (index + 1)]));
  const occupiedHoles = new Set(circuit.attachments.map(({ hole }) => endpointKey(hole)));
  for (const connection of circuit.connections) {
    for (const endpoint of connection.ends) if (endpoint.kind === 'hole') occupiedHoles.add(endpointKey(endpoint));
  }

  for (const component of circuit.components) {
    const part = getPart(component.partId, component.partRevision);
    if (!part) continue;
    const pose = component.poses[view];
    const at = preview?.id === component.id ? preview.at : pose;
    const angle = pose.quarterTurns * Math.PI / 2;
    part.pins.forEach((pin, index) => {
      const offset = pinPosition(part, index);
      positions.set(endpointKey({ kind: 'pin', instanceId: component.id, pinId: pin.id }),
        { x: at.x + offset.x * Math.cos(angle) - offset.y * Math.sin(angle),
          y: at.y + offset.x * Math.sin(angle) + offset.y * Math.cos(angle) });
    });
  }

  const visibleBoards = boardView ? circuit.breadboards : [];
  visibleBoards.forEach((board, index) => {
    const origin = boardOrigin(index);
    for (const hole of getHoles(board)) {
      positions.set(endpointKey({ kind: 'hole', boardId: board.id, holeId: hole.id }),
        { x: origin.x + hole.position.x, y: origin.y + hole.position.y });
    }
  });
  for (const junction of circuit.junctions) {
    positions.set(endpointKey({ kind: 'junction', junctionId: junction.id }), junction.positions[view]);
  }

  const routes = new Map(circuit.views[view].routes.map(route => [route.connectionId, route]));
  const circuitPoint = (event: { clientX: number; clientY: number }): Point => {
    const box = svg.current!.getBoundingClientRect();
    return { x: (event.clientX - box.left) * canvasWidth / box.width,
      y: (event.clientY - box.top) * height / box.height };
  };
  const startDrag = (event: ReactPointerEvent<SVGGElement>, component: Component) => {
    if (!canEdit || tool !== 'select' || event.button !== 0 || event.shiftKey) return;
    event.stopPropagation();
    const from = circuitPoint(event);
    drag.current = { id: component.id, from, start: component.poses[view], pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: ReactPointerEvent<SVGGElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const to = circuitPoint(event);
    const dx = to.x - current.from.x;
    const dy = to.y - current.from.y;
    if (!preview && Math.abs(dx) + Math.abs(dy) < 5) return;
    setPreview({ id: current.id, at: snap({ x: current.start.x + dx, y: current.start.y + dy }, height) });
  };
  const finishDrag = (event: ReactPointerEvent<SVGGElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    onSelect(current.id);
    if (preview) onMove(current.id, preview.at);
    drag.current = null;
    setPreview(null);
  };
  const handlePan = (event: ReactPointerEvent<SVGSVGElement>) => {
    const viewport = scroll.current;
    if (tool !== 'pan' || !viewport) return;
    pan.current = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const movePan = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!pan.current || !scroll.current) return;
    scroll.current.scrollLeft = pan.current.left - event.clientX + pan.current.x;
    scroll.current.scrollTop = pan.current.top - event.clientY + pan.current.y;
  };

  return <div className={styles.surface} ref={scroll} data-testid="diagram-scroll">
    <svg ref={svg} className={styles.diagram} data-tool={tool} role="group" aria-label={boardView ? 'Breadboard diagram' : 'Schematic diagram'}
      viewBox={'0 0 ' + canvasWidth + ' ' + height}
      style={{ width: (zoom * 100) + '%', minWidth: 600 * zoom, touchAction: tool === 'pan' ? 'none' : 'auto' }}
      onPointerDown={handlePan} onPointerMove={movePan}
      onPointerUp={() => { pan.current = null; }} onPointerCancel={() => { pan.current = null; }}
      onDragOver={event => { if (canEdit) event.preventDefault(); }}
      onDrop={event => {
        if (!canEdit) return;
        event.preventDefault();
        const id = event.dataTransfer.getData('text/plain');
        const part = getPart(id, '1.0.0');
        if (part) onPlacePart(part, snap(circuitPoint(event), height));
      }}>
      <defs><pattern id={grid} width={gridSize} height={gridSize} patternUnits="userSpaceOnUse">
        <circle cx="0" cy="0" r="1" className={styles.gridDot} />
      </pattern></defs>
      <rect data-testid="diagram-background" width={canvasWidth} height={height} fill={'url(#' + grid + ')'}
        onClick={event => onCanvas(circuitPoint(event))} />
      {visibleBoards.map((board, index) => {
        const origin = boardOrigin(index);
        return <g key={board.id} transform={'translate(' + origin.x + ' ' + origin.y + ')'}>
          <text x="3" y="-12" className={styles.boardTitle}>BOARD {index + 1} · {board.topology === 'split' ? 'SPLIT RAILS' : 'CONTINUOUS RAILS'}</text>
          <rect width={boardWidth} height={boardHeight} rx="12" className={styles.boardBody}
            onClick={event => onCanvas(circuitPoint(event))} />
          <rect x="12" y="137" width="642" height="24" rx="6" className={styles.boardChannel} />
          {[30, 46, 247, 263].flatMap((y, row) => {
            const segments = board.topology === 'split' ? [[22, 324], [336, 637]] : [[22, 637]];
            return segments.map(([x1, x2]) => <line key={row + '-' + x1} x1={x1} x2={x2} y1={y} y2={y}
              className={row % 2 === 0 ? styles.positiveRail : styles.negativeRail} />);
          })}
          {terminalRows.map((row, rowIndex) => <text key={row} x="17" textAnchor="middle"
            y={82 + rowIndex * 14 + (rowIndex >= 5 ? 24 : 0)} className={styles.boardMark}>{row}</text>)}
          {[1, 5, 10, 15, 20, 25, 30].map(column => <text key={column} x={40 + (column - 1) * 20}
            y="153" textAnchor="middle" className={styles.boardMark}>{column}</text>)}
          {getHoles(board).map(hole => {
            const endpoint: Endpoint = { kind: 'hole', boardId: board.id, holeId: hole.id };
            const key = endpointKey(endpoint);
            return <g key={hole.id} transform={'translate(' + hole.position.x + ' ' + hole.position.y + ')'}
              className={styles.hole} data-active={activeKey === key || occupiedHoles.has(key)}
              onClick={() => onEndpoint(endpoint)} role="button" tabIndex={-1}
              aria-label={'Board ' + (index + 1) + ' hole ' + hole.id}>
              <title>{'Board ' + (index + 1) + ' · ' + hole.id}</title>
              <circle r="7" fill="transparent" />
              <circle r="3.5" className={styles.socket} />
            </g>;
          })}
        </g>;
      })}
      {boardView && circuit.attachments.map(({ pin, hole }) => {
        const from = positions.get(endpointKey(pin));
        const to = positions.get(endpointKey(hole));
        if (!from || !to) return null;
        return <line key={endpointKey(pin)} x1={from.x} y1={from.y} x2={to.x} y2={to.y} className={styles.lead} />;
      })}
      {circuit.connections.map(connection => {
        const [a, b] = connection.ends.map(endpoint => positions.get(endpointKey(endpoint)));
        if (!a || !b) return null;
        const route = routes.get(connection.id);
        const middle = (a.x + b.x) / 2;
        const bends = route?.points.length ? route.points : [{ x: middle, y: a.y }, { x: middle, y: b.y }];
        const points = [a, ...bends, b].map(point => [point.x, point.y].join(',')).join(' ');
        return <g key={connection.id} onClick={() => onSelect(connection.id)} className={styles.wire}>
          <polyline points={points} className={styles.wireTarget} />
          <polyline points={points} stroke={route?.color ?? '#33b4aa'}
            strokeWidth={selected.includes(connection.id) ? 5 : 3} className={styles.wireLine} />
        </g>;
      })}
      {circuit.junctions.map(junction => {
        const endpoint: Endpoint = { kind: 'junction', junctionId: junction.id };
        const at = junction.positions[view];
        return <circle key={junction.id} cx={at.x} cy={at.y}
          r={activeKey === endpointKey(endpoint) || selected.includes(junction.id) ? 8 : 6}
          role="button" tabIndex={-1} aria-label="Junction" className={styles.junction}
          onClick={() => onEndpoint(endpoint)} />;
      })}
      {circuit.components.map(component => {
        const part = getPart(component.partId, component.partRevision);
        if (!part) return null;
        const at = preview?.id === component.id ? preview.at : component.poses[view];
        return <g key={component.id} transform={'translate(' + at.x + ' ' + at.y + ')'}
          className={styles.component} data-selected={selected.includes(component.id)}>
          <g onPointerDown={event => startDrag(event, component)} onPointerMove={moveDrag}
            onPointerUp={finishDrag} onPointerCancel={() => { drag.current = null; setPreview(null); }}
            onClick={event => onSelect(component.id, event.shiftKey)}
            role="button" tabIndex={-1} aria-label={component.reference + ' on diagram'}
            style={{ touchAction: tool === 'select' && canEdit ? 'none' : 'auto' }}>
            <rect x="-27" y="-26" width="54" height="52" rx={boardView ? 8 : 4} className={styles.componentBody} />
            <text textAnchor="middle" y="-34" className={styles.partRef}>{component.reference}</text>
            <g transform={'rotate(' + (component.poses[view].quarterTurns * 90) + ')'} className={styles.symbol}>
              <PartSymbol part={part} />
            </g>
          </g>
          {part.pins.map((pin, pinIndex) => {
            const endpoint: Endpoint = { kind: 'pin', instanceId: component.id, pinId: pin.id };
            const key = endpointKey(endpoint);
            const point = positions.get(key)!;
            const net = analysis.netByEndpoint.get(key);
            const hasVirtualRoute = !boardView && net?.members.some(member => member.kind === 'hole') &&
              net.members.filter(member => member.kind === 'pin').length > 1;
            return <g key={pin.id} transform={'translate(' + (point.x - at.x) + ' ' + (point.y - at.y) + ')'}
              className={styles.pin} data-active={key === activeKey}
              role="button" tabIndex={-1} aria-label={component.reference + ' ' + pin.name}
              onClick={() => onEndpoint(endpoint)}>
              <title>{component.reference + ' · ' + pin.name}</title>
              <circle fill="transparent" r="11" />
              <circle className={styles.pinDot} r="4" />
              {net && hasVirtualRoute && <text className={styles.netText} x={pinIndex === 0 ? -9 : 9} y="17"
                textAnchor={pinIndex === 0 ? 'end' : 'start'}>{aliases.get(net.id)}</text>}
            </g>;
          })}
        </g>;
      })}
      {circuit.netLabels.map(label => {
        const point = positions.get(endpointKey(label.endpoint));
        return point && <text key={label.id} x={point.x + 8} y={point.y - 9}
          className={styles.netText} onClick={() => onSelect(label.id)}>{label.name}</text>;
      })}
      {circuit.views[view].annotations.map(note => <text key={note.id} x={note.position.x} y={note.position.y}
        className={styles.noteText} onClick={() => onSelect(note.id)}>{note.text}</text>)}
    </svg>
  </div>;
}
