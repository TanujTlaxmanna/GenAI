import type { Board, Point } from './types';

export const terminalRows = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;
export const railRows = ['P1', 'N1', 'P2', 'N2'] as const;
const columns = Array.from({ length: 30 }, (_, index) => index + 1);
export const boardWidth = 666;
export const boardHeight = 300;
export const boardGap = 24;
export const schematicHeight = 640;

export type Hole = { id: string; group: string; position: Point; rail: 'positive' | 'negative' | null };

export function boardHoles(topology: Board['topology']): readonly Hole[] {
  const terminalHoles = terminalRows.flatMap((row, index) => columns.map(column => ({
    id: row + column,
    group: (index < 5 ? 'upper-' : 'lower-') + column,
    position: { x: 40 + (column - 1) * 20, y: 79 + index * 14 + (index >= 5 ? 24 : 0) },
    rail: null,
  })));
  const railHoles = railRows.flatMap((row, index) => columns.map(column => ({
    id: row + '-' + column,
    group: row + (topology === 'split' ? (column <= 15 ? '-left' : '-right') : ''),
    position: { x: 40 + (column - 1) * 20, y: [30, 46, 247, 263][index]! },
    rail: row.startsWith('P') ? 'positive' as const : 'negative' as const,
  })));
  return [...terminalHoles, ...railHoles];
}

const holesByTopology = {
  continuous: boardHoles('continuous'),
  split: boardHoles('split'),
};

export function getHoles(board: Board): readonly Hole[] {
  return holesByTopology[board.topology];
}

export function boardOrigin(index: number): Point {
  return { x: 52, y: 192 + index * (boardHeight + boardGap) };
}

export function breadboardHeight(boardCount: number): number {
  return Math.max(schematicHeight, boardOrigin(boardCount - 1).y + boardHeight + 52);
}
