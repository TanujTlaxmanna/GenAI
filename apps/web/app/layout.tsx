import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { themeScript } from '../lib/theme';
import { ThemeToggle } from '../public-pages/theme-toggle';
import './globals.css';

export const metadata: Metadata = { title: 'GenAI Engineering Platform', description: 'Design parts, build circuits and keep their revisions in one engineering workspace.' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body>
    <a className="skip" href="#main">Skip to content</a>
    <header className="site-header"><div className="wrap topbar">
      <Link className="brand" href="/"><span className="brand-mark" aria-hidden="true" />GenAI <span className="brand-detail">Engineering</span></Link>
      <nav className="site-nav" aria-label="Main">
        <Link href="/product">Product</Link><Link href="/features">Features</Link><Link href="/community">Community</Link><Link href="/learn">Learn</Link><Link href="/docs">Docs</Link>
      </nav>
      <div className="topbar-actions"><ThemeToggle /><Link className="button" href="/dashboard">Open workspace <span aria-hidden="true">↗</span></Link></div>
    </div></header>
    <main id="main">{children}</main>
    <footer className="footer"><div className="wrap row">
      <span className="footer-brand">GenAI Engineering</span><nav className="site-nav" aria-label="Footer">
        <Link href="/about">About</Link><Link href="/contact">Contact</Link><Link href="/legal/privacy">Privacy</Link><Link href="/legal/terms">Terms</Link>
      </nav>
    </div></footer>
  </body></html>;
}
