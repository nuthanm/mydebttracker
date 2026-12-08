'use client';

import { useEffect, useState } from 'react';
import Icon from './Icon';

export const PRIVACY_KEY = 'mdt-privacy';

function apply(on) {
  const root = document.documentElement;
  if (on) root.setAttribute('data-privacy', 'on');
  else root.removeAttribute('data-privacy');
}

/** Eye button that blurs every `.sensitive` value across the app. */
export default function PrivacyToggle({ compact = false, className = '' }) {
  const [on, setOn] = useState(false);

  useEffect(() => {
    setOn(document.documentElement.getAttribute('data-privacy') === 'on');
  }, []);

  const toggle = () => {
    const next = !on;
    setOn(next);
    apply(next);
    try {
      if (next) localStorage.setItem(PRIVACY_KEY, 'on');
      else localStorage.removeItem(PRIVACY_KEY);
    } catch { /* ignore */ }
  };

  const label = on ? 'Show amounts' : 'Hide amounts';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      className={`inline-flex items-center gap-2 rounded-lg transition ${on ? 'text-mint-700' : 'text-ink-mute'} hover:text-ink hover:bg-paper-card/70 ${compact ? 'justify-center w-9 h-9' : 'px-2 py-2 text-xs'} ${className}`}
      aria-label={label}
      title={label}
    >
      <Icon name={on ? 'eye-off' : 'eye'} size={17} />
      {!compact && <span>{label}</span>}
    </button>
  );
}
