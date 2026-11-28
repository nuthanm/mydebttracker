'use client';

import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';

let _resolveQueue = [];

export function appConfirm(message) {
  return new Promise(resolve => {
    _resolveQueue.push(resolve);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('app:confirm', { detail: { message } }));
    }
  });
}

const DESTRUCTIVE = /\b(delete|remove|revoke|disable)\b/i;

export default function ConfirmDialog() {
  const [state, setState] = useState({ open: false, message: '' });
  const confirmRef = useRef(null);

  useEffect(() => {
    const handle = (e) => setState({ open: true, message: e.detail.message });
    window.addEventListener('app:confirm', handle);
    return () => window.removeEventListener('app:confirm', handle);
  }, []);

  const resolve = (result) => {
    setState(s => ({ ...s, open: false }));
    const fn = _resolveQueue.shift();
    if (fn) fn(result);
  };

  useEffect(() => {
    if (!state.open) return undefined;
    confirmRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') resolve(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open]);

  if (!state.open) return null;

  const destructive = DESTRUCTIVE.test(state.message);

  return (
    <div
      className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-ink/40 backdrop-blur-[2px] p-4"
      onClick={(e) => { if (e.target === e.currentTarget) resolve(false); }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className="bg-paper-card border border-edge rounded-3xl p-5 max-w-sm w-full shadow-pop animate-pop-in"
      >
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${destructive ? 'bg-danger/10 text-danger' : 'bg-mint-50 text-mint-700'}`}>
          <Icon name={destructive ? 'alert' : 'info'} size={19} />
        </div>
        <p id="confirm-title" className="text-[15px] font-medium text-ink mb-5 leading-relaxed">{state.message}</p>
        <div className="flex gap-2.5">
          <button onClick={() => resolve(false)} className="btn-ghost btn-md flex-1">
            Cancel
          </button>
          <button
            ref={confirmRef}
            onClick={() => resolve(true)}
            className={`${destructive ? 'btn-danger' : 'btn-primary'} btn-md flex-1`}
          >
            {destructive ? 'Yes, continue' : 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
