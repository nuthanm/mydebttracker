'use client';

import { useEffect, useState } from 'react';
import Icon from './Icon';

export function toast(message, type = 'success') {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('app:toast', { detail: { message, type } }));
  }
}

const TONE = {
  success: { icon: 'check-circle', className: 'text-mint-600' },
  error: { icon: 'alert', className: 'text-danger' },
  info: { icon: 'info', className: 'text-sky-600' },
};

export default function Toaster() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    const handle = (e) => {
      const { message, type } = e.detail;
      const id = Date.now() + Math.random();
      setItems(prev => [...prev, { id, message, type }]);
      setTimeout(() => setItems(prev => prev.filter(x => x.id !== id)), 3600);
    };
    window.addEventListener('app:toast', handle);
    return () => window.removeEventListener('app:toast', handle);
  }, []);

  return (
    <div
      className="fixed z-[200] top-4 left-1/2 -translate-x-1/2 md:left-auto md:translate-x-0 md:right-6 md:top-6 flex flex-col gap-2 pointer-events-none w-[calc(100%-2rem)] max-w-sm"
      role="status"
      aria-live="polite"
    >
      {items.map(t => {
        const tone = TONE[t.type] || TONE.info;
        return (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-2xl bg-paper-card border border-edge shadow-pop text-sm font-medium text-ink animate-pop-in"
          >
            <Icon name={tone.icon} size={18} className={`shrink-0 mt-px ${tone.className}`} />
            <span className="leading-snug">{t.message}</span>
          </div>
        );
      })}
    </div>
  );
}
