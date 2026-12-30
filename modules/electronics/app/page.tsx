'use client';

import { useEffect, useMemo, useState } from 'react';
import { loadPreviewProject, savePreviewProject, type PreviewProject } from '../preview-store';
import { type ElectronicsPatch } from '../section';
import { ElectronicsWorkspace } from '../workspace';

export default function PreviewPage() {
  const [project, setProject] = useState<PreviewProject>();
  const [error, setError] = useState('');
  const [deviceTier, setDeviceTier] = useState<'phone' | 'tablet' | 'desktop'>('desktop');

  useEffect(() => {
    let mounted = true;
    loadPreviewProject().then(
      value => { if (mounted) setProject(value); },
      () => { if (mounted) setError('Browser project storage could not be opened.'); },
    );
    const media = window.matchMedia('(max-width: 700px)');
    const tablet = window.matchMedia('(max-width: 1170px)');
    const update = () => setDeviceTier(media.matches ? 'phone' : tablet.matches ? 'tablet' : 'desktop');
    update();
    media.addEventListener('change', update);
    tablet.addEventListener('change', update);
    return () => {
      mounted = false;
      media.removeEventListener('change', update);
      tablet.removeEventListener('change', update);
    };
  }, []);

  const adapter = useMemo(() => ({
    saveRevision: (patch: unknown, expectedRevision: number) =>
      savePreviewProject(patch as ElectronicsPatch, expectedRevision),
  }), []);

  if (error) return <p role="alert">{error}</p>;
  if (!project) return <p role="status">Loading saved circuit…</p>;
  return <main>
    <p style={{ fontSize: 12, color: '#4e6560', margin: '0 auto 10px', maxWidth: 1600 }}>
      Local preview · saves stay in this browser
    </p>
    <ElectronicsWorkspace projectId={project.projectId} revision={project.revision}
      initialSectionData={project.sections.electronics} accessRole="owner" deviceTier={deviceTier} saveAdapter={adapter}
      capabilities={{
        canEdit: true, canExport: true, canSimulate: false, canUseAI: false,
        hasWebGL2: false, hasWebGPU: false, hasWebSerial: false,
      }} />
  </main>;
}
