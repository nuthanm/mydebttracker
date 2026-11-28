'use client';

import { useEffect, useState } from 'react';
import Icon from './Icon';

const KEY = 'mdt-theme';
const ORDER = ['system', 'light', 'dark'];
const LABEL = { system: 'System theme', light: 'Light theme', dark: 'Dark theme' };
const ICON = { system: 'monitor', light: 'sun', dark: 'moon' };

function apply(mode) {
  const root = document.documentElement;
  if (mode === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', mode);
}

export default function ThemeToggle({ compact = false, className = '' }) {
  const [mode, setMode] = useState('system');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved === 'light' || saved === 'dark') setMode(saved);
    } catch { /* storage unavailable: stay on system */ }
  }, []);

  const cycle = () => {
    const next = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length];
    setMode(next);
    apply(next);
    try {
      if (next === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch { /* ignore */ }
  };

  return (
    <button
      type="button"
      onClick={cycle}
      className={`inline-flex items-center gap-2 rounded-lg text-ink-mute hover:text-ink hover:bg-paper-card/70 transition ${compact ? 'justify-center w-9 h-9' : 'px-2 py-2 text-xs'} ${className}`}
      aria-label={`${LABEL[mode]} — click to change`}
      title={LABEL[mode]}
    >
      <Icon name={ICON[mode]} size={17} />
      {!compact && <span>{LABEL[mode]}</span>}
    </button>
  );
}
