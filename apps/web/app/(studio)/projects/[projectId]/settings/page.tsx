import { ProjectSettings } from '../../../../../dashboard/project-settings';
export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <ProjectSettings key={projectId} id={projectId} />;
}
