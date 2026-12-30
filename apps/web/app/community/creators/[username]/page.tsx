import { Creator } from '../../../../community/gallery';

export default async function Page({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return <Creator username={username} />;
}
