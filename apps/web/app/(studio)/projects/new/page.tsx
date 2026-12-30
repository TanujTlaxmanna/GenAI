import { NewProject } from '../../../../dashboard/project-new';
export default async function Page({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  return <NewProject initialType={(await searchParams).type} />;
}
