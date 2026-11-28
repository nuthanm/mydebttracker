import Link from 'next/link';
import Toaster from './Toast';
import Icon, { BrandMark } from './Icon';

const POINTS = [
  { icon: 'clock', text: 'See unpaid interest and monthly cost per lender' },
  { icon: 'flag', text: 'Target dates and priorities flag misses early' },
  { icon: 'shield', text: 'PIN, MFA and recovery key protect your data' },
];

// Shared two-panel frame for login, sign-up and view-link unlock screens.
export default function AuthFrame({ children, aside = true }) {
  return (
    <div className={`min-h-screen grid bg-paper ${aside ? 'lg:grid-cols-[1fr,1.1fr]' : ''}`}>
      <Toaster />
      {aside && (
        <aside
          className="hidden lg:flex flex-col justify-between p-10 xl:p-14 border-r border-edge relative overflow-hidden"
          style={{ background: 'radial-gradient(40rem 26rem at 0% 0%, rgb(var(--c-mint-600) / 0.16), transparent 60%), radial-gradient(34rem 22rem at 100% 100%, rgb(var(--c-honey-200) / 0.25), transparent 60%), rgb(var(--c-paper-raised))' }}
        >
          <Link href="/" className="inline-flex items-center gap-2.5 font-semibold tracking-tight">
            <BrandMark size={34} /> My Debt Tracker
          </Link>
          <div className="max-w-md">
            <h2 className="text-4xl font-semibold tracking-tight leading-[1.1]">Every rupee you owe, finally in one clear place.</h2>
            <ul className="mt-8 space-y-4">
              {POINTS.map((p) => (
                <li key={p.text} className="flex items-start gap-3 text-ink-soft">
                  <span className="w-8 h-8 rounded-xl bg-paper-card ring-1 ring-edge text-mint-600 flex items-center justify-center shrink-0">
                    <Icon name={p.icon} size={16} />
                  </span>
                  <span className="pt-1.5 text-sm leading-snug">{p.text}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-ink-mute">Private by design · No ads · Export anytime</p>
        </aside>
      )}
      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm anim-fade">
          <div className="flex justify-center mb-6 lg:hidden">
            <BrandMark size={44} />
          </div>
          <div className="bg-paper-card border border-edge rounded-3xl p-6 sm:p-8 shadow-lift">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
