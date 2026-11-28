import Link from 'next/link';
import { BrandMark } from './Icon';

// Top bar for public content pages (about, guides, legal).
export default function SiteHeader() {
  return (
    <header className="flex items-center justify-between gap-4 pb-6 mb-8 border-b border-edge">
      <Link href="/" className="inline-flex items-center gap-2.5 font-semibold tracking-tight !text-ink">
        <BrandMark size={30} /> My Debt Tracker
      </Link>
      <nav className="flex items-center gap-4 text-sm">
        <Link href="/resources" className="hidden sm:inline !text-ink-soft hover:!text-ink">Guides</Link>
        <Link href="/login" className="btn-primary btn-sm !text-paper">Sign in</Link>
      </nav>
    </header>
  );
}
