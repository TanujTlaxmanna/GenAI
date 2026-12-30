'use client';
import { Button, Notice } from '@engineering-platform/design-system';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <div className="wrap page-body stack"><Notice error>The page could not load.</Notice><Button onClick={reset}>Try again</Button></div>;
}
