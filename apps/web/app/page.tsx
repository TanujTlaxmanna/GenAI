import Image from 'next/image';
import Link from 'next/link';

const workflows = [
  { title: '3D CAD', detail: 'Shape solid parts, tune dimensions and check motion.', href: '/features/3d-cad', style: 'indigo' },
  { title: 'Circuits', detail: 'Place components, wire a breadboard and inspect the schematic.', href: '/features/circuits', style: 'mint' },
  { title: 'Combined projects', detail: 'Keep the enclosure and its electronics in the same revision history.', href: '/templates', style: 'rose' },
] as const;

export default function Home() {
  return <section className="wrap home" aria-label="GenAI Engineering">
    <div className="hero-grid">
      <div className="hero-copy">
        <h1>Build what<br />you <em>imagine.</em></h1>
        <p>Model parts and wire circuits in one workspace. Keep the design and its revisions together from the first sketch.</p>
        <div className="actions"><Link className="button hero-primary" href="/auth/sign-up">Create an account <span aria-hidden="true">↗</span></Link>
          <Link className="button button-secondary hero-secondary" href="/features">Explore features</Link></div>
      </div>
      <div className="hero-media">
        <Image src="/prototype-studio.webp" alt="Exploded view of a blue prototype enclosure and its circuit board"
          fill sizes="(max-width: 760px) 94vw, (max-width: 1230px) 49vw, 590px" preload />
      </div>
    </div>
    <div className="home-workflows grid">
      {workflows.map(workflow => <Link className={'workflow-card workflow-' + workflow.style} href={workflow.href} key={workflow.title}>
        <span className="workflow-mark" aria-hidden="true" />
        <span><strong>{workflow.title}</strong><span className="workflow-copy">{workflow.detail}</span></span>
        <span className="workflow-arrow" aria-hidden="true">↗</span>
      </Link>)}
    </div>
  </section>;
}
