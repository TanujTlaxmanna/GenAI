import Link from 'next/link';
import { notFound } from 'next/navigation';

const pages = {
  product: { title: 'The engineering platform', text: 'Create a private project, organize it by discipline and keep a record of saved revisions.',
    links: { '/features': 'Explore capabilities', '/projects/new': 'Create a project' } },
  features: { title: 'Engineering workflows', text: 'The platform stores engineering sections in one versioned project document.',
    links: { '/features/3d-cad': '3D CAD', '/features/circuits': 'Circuits', '/docs': 'Project formats' } },
  'features/3d-cad': { title: '3D CAD', text: 'CAD projects store versioned geometry sections. The Person 1 editor is available in its Checkpoint 1 preview. It will be connected to the project workspace during team integration.',
    links: { 'https://github.com/TanujTlaxmanna/GenAI/pull/4': 'Review the CAD editor', '/projects/new?type=3d': 'Create a CAD project' } },
  'features/circuits': { title: 'Circuits', text: 'Circuit projects reserve an electronics section in the shared project format. The circuit editor and project persistence will meet at Integration Gate 1.',
    links: { '/projects/new?type=circuit': 'Create a circuit project' } },
  templates: { title: 'Project starting points', text: 'Choose a blank project type. Add your engineering data after creating the project.',
    links: { '/projects/new?type=3d': 'Blank 3D design', '/projects/new?type=circuit': 'Blank circuit', '/projects/new?type=combined': 'Blank combined project' } },
  docs: { title: 'Project documentation', text: 'The Checkpoint 1 platform supports private project metadata, versioned documents, portable JSON and revision restore.',
    links: { '/projects': 'Open my projects', 'https://github.com/TanujTlaxmanna/GenAI/tree/integration/docs': 'Read the architecture' } },
  about: { title: 'About GenAI Engineering', text: 'Three workstreams are building a shared home for CAD, electronics and engineering project management.',
    links: { '/product': 'Explore the platform' } },
  contact: { title: 'Contact the team', text: 'Use GitHub Issues to report reproducible problems or request changes. Keep credentials and private project documents out of public reports.',
    links: { 'https://github.com/TanujTlaxmanna/GenAI/issues': 'Open GitHub Issues' } },
  'legal/privacy': { title: 'Development preview privacy', text: 'The preview stores your sign-in details, profile, project data and session records on the configured instance. Projects are private by default. A production privacy policy is pending review.',
    links: { '/settings/account': 'Open account settings' } },
  'legal/terms': { title: 'Development preview terms', text: 'This preview is for development and testing. Keep copies of projects you need to retain. Public launch terms are pending review.',
    links: { '/docs': 'Read the documentation' } },
} as const;

export async function generateStaticParams() { return Object.keys(pages).map(slug => ({ page: slug.split('/') })); }

export default async function PublicPage({ params }: { params: Promise<{ page: string[] }> }) {
  const slug = (await params).page.join('/');
  if (!Object.hasOwn(pages, slug)) notFound();
  const page = pages[slug as keyof typeof pages];
  return <div className="wrap page-body stack">
    <h1>{page.title}</h1><p className="lede">{page.text}</p>
    <div className="actions">{Object.entries(page.links).map(([href, label]) => <Link key={href} className="button button-secondary" href={href}>{label}</Link>)}</div>
  </div>;
}
