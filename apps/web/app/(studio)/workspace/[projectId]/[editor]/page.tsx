import { notFound } from 'next/navigation';
import { WorkspaceHost } from '../../../../../engineering-workspaces/workspace-host';

export default async function Page({ params }: { params: Promise<{ projectId: string; editor: string }> }) {
  const { projectId, editor } = await params;
  if (editor !== '3d' && editor !== 'circuits') notFound();
  return <WorkspaceHost key={projectId + ':' + editor} projectId={projectId} editor={editor} />;
}
