import Link from 'next/link';
export default function NotFound() {
  return <div className="wrap page-body stack"><h1>Page unavailable</h1><p>This address has no page in the current preview.</p><Link className="button" href="/">Return home</Link></div>;
}
