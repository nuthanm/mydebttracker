'use client';

import { useRouter } from 'next/navigation';
import Toaster from './Toast';
import Icon, { BrandMark } from './Icon';
import ThemeToggle from './ThemeToggle';
import PrivacyToggle from './PrivacyToggle';

export default function ViewShell({ token, ownerName, children }) {
  const router = useRouter();

  const leave = async () => {
    await fetch('/api/view/session', { method: 'DELETE' });
    router.push(`/view/${token}`);
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-paper">
      <Toaster />
      <header className="sticky top-0 z-20 border-b border-edge bg-paper/85 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 md:px-8 h-14 flex items-center gap-3">
          <BrandMark size={30} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate">{ownerName ? `${ownerName}'s debts` : 'Private view'}</p>
            <p className="text-[11px] text-ink-mute flex items-center gap-1"><Icon name="shield" size={11} /> Read-only shared view</p>
          </div>
          <PrivacyToggle compact />
          <ThemeToggle compact />
          <button type="button" onClick={leave} className="btn-ghost btn-sm">
            <Icon name="logout" size={14} />
            Leave
          </button>
        </div>
      </header>
      <div className="pb-12">{children}</div>
    </div>
  );
}
