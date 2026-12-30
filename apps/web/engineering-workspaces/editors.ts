import type { ProjectType } from '@engineering-platform/project-schema';

export const editorNames = { '3d': '3D CAD', circuits: 'Circuits' } as const;
export type EditorKind = keyof typeof editorNames;

export function supportsEditor(projectType: ProjectType, editor: EditorKind) {
  if (projectType === 'combined') return true;
  return editor === '3d' ? projectType === '3d' || projectType === 'physics' : projectType === 'circuit';
}

export function editorHref(projectId: string, editor: EditorKind) {
  return `/workspace/${projectId}/${editor}`;
}
