import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = { title: 'GenAI Engineering Platform', description: 'Organize CAD, circuit and combined engineering projects.' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>
    <a className="skip" href="#main">Skip to content</a>
    <header className="site-header"><div className="wrap topbar">
      <Link className="brand" href="/"><span className="brand-mark" aria-hidden="true">◆</span>GenAI Engineering</Link>
      <nav className="site-nav" aria-label="Main">
        <Link href="/product">Product</Link><Link href="/features">Features</Link><Link href="/templates">Templates</Link><Link href="/docs">Docs</Link>
      </nav>
      <Link className="button button-secondary" href="/dashboard">Open workspace</Link>
    </div></header>
    <main id="main">{children}</main>
    <footer className="footer"><div className="wrap row">
      <span>GenAI Engineering</span><nav className="site-nav" aria-label="Footer">
        <Link href="/about">About</Link><Link href="/contact">Contact</Link><Link href="/legal/privacy">Privacy</Link><Link href="/legal/terms">Terms</Link>
      </nav>
    </div></footer>
  </body></html>;
}
