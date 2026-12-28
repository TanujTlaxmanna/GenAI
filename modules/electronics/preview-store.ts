import { readSection, type ElectronicsPatch } from './section';

export type PreviewProject = {
  envelopeVersion: '1.0.0';
  projectId: string;
  projectType: 'circuit';
  revision: number;
  units: {
    authoredLength: 'mm'; simulationSystem: 'SI'; upAxis: 'Z';
    handedness: 'right'; rotationFormat: 'quaternion_xyzw_rad';
  };
  sections: Record<string, unknown>;
  assetRefs: unknown[];
};

export const previewProjectId = '89c09834-1036-48a3-88b5-2a0b3dcb3d6f';

function emptyProject(): PreviewProject {
  return {
    envelopeVersion: '1.0.0', projectId: previewProjectId, projectType: 'circuit', revision: 0,
    units: {
      authoredLength: 'mm', simulationSystem: 'SI', upAxis: 'Z',
      handedness: 'right', rotationFormat: 'quaternion_xyzw_rad',
    },
    sections: {}, assetRefs: [],
  };
}

export function applyPreviewPatch(current: PreviewProject, patch: ElectronicsPatch, expectedRevision: number) {
  if (current.envelopeVersion !== '1.0.0') {
    throw Object.assign(new Error('This project envelope version is unsupported.'), { code: 'VERSION_MISMATCH' });
  }
  if (current.revision !== expectedRevision) {
    throw Object.assign(new Error('A newer revision already exists. Your unsaved edits are still open.'), {
      code: 'REVISION_CONFLICT', currentRevision: current.revision,
    });
  }
  return {
    ...current, revision: current.revision + 1,
    sections: { ...current.sections, electronics: readSection(patch.sections.electronics) },
  };
}

function openPreviewDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('engineering-electronics-preview', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Close other preview tabs and try again.'));
  });
}

async function accessPreviewProject(patch?: ElectronicsPatch, expectedRevision?: number): Promise<PreviewProject> {
  const database = await openPreviewDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('projects', patch ? 'readwrite' : 'readonly');
      const projects = transaction.objectStore('projects');
      const read = projects.get(previewProjectId);
      let result: PreviewProject;
      let cause: unknown;
      read.onsuccess = () => {
        try {
          const current = (read.result as PreviewProject | undefined) ?? emptyProject();
          result = patch ? applyPreviewPatch(current, patch, expectedRevision!) : current;
          if (patch) projects.put(result, previewProjectId);
        } catch (error) {
          cause = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(cause ?? transaction.error ?? new Error('The preview transaction was aborted.'));
    });
  } finally {
    database.close();
  }
}

export function loadPreviewProject() {
  return accessPreviewProject();
}

export async function savePreviewProject(patch: ElectronicsPatch, expectedRevision: number) {
  const project = await accessPreviewProject(patch, expectedRevision);
  return { revision: project.revision };
}
