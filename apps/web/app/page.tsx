import Link from 'next/link';

export default function Home() {
  return <>
    <section className="hero"><div className="wrap hero-grid">
      <div>
        <h1>Keep your engineering work together.</h1>
        <p>Organize 3D designs, circuits and combined projects in a private workspace with revision history.</p>
        <div className="actions"><Link className="button" href="/auth/sign-up">Create an account</Link>
          <Link className="button button-secondary" href="/features">Explore features</Link></div>
      </div>
      <div className="project-preview">
        <h2>Start a project</h2>
        <ul><li>3D design <Link href="/features/3d-cad"><span>View workflow</span></Link></li>
          <li>Circuit design <Link href="/features/circuits"><span>View workflow</span></Link></li>
          <li>Combined design <Link href="/templates"><span>Choose project type</span></Link></li></ul>
      </div>
    </div></section>
    <section className="wrap page-body"><div className="grid">
      <article className="card"><h2>Private by default</h2><p>Signed-in users can access the projects they own or are authorized to view.</p></article>
      <article className="card"><h2>Revision history</h2><p>Review saved project versions and restore a previous revision.</p></article>
      <article className="card"><h2>Portable project documents</h2><p>Move supported designs between projects using the versioned project envelope.</p></article>
    </div></section>
  </>;
}
