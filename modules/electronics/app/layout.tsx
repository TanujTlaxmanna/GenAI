import type { ReactNode } from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Electronics workspace preview' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body style={{
    background: '#f2f5f3', color: '#202629', margin: '0', padding: 'clamp(10px, 2vw, 24px)',
    fontFamily: 'Inter, system-ui, sans-serif',
  }}>{children}</body></html>;
}
