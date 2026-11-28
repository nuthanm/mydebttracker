'use client';

import AuthFrame from '@/components/AuthFrame';
import Icon from '@/components/Icon';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function ViewUnlockClient({ token }) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const onSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!password.trim()) {
      setError('Enter the view password.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/view/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: password.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not open this view.');
      setPassword('');
      router.refresh();
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <AuthFrame aside={false}>
      <form onSubmit={onSubmit}>
        <div className="w-11 h-11 rounded-2xl bg-mint-50 text-mint-700 ring-1 ring-mint-600/20 flex items-center justify-center mx-auto mb-4">
          <Icon name="shield" size={20} />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-center">Private view</h1>
        <p className="text-sm text-ink-soft text-center mt-1.5 mb-6">
          Enter the password that came with this link. You can look at the debts and payments, and nothing can be changed.
        </p>
        <label className="field-label" htmlFor="view-password">View password</label>
        <input
          id="view-password"
          type="password"
          autoComplete="off"
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="field-input"
        />
        {error && <p className="text-xs text-danger text-center mt-3" role="alert">{error}</p>}
        <button type="submit" disabled={loading} className="btn-primary btn-lg w-full mt-5">
          {loading ? 'Opening…' : 'Open view'}
        </button>
        <p className="text-[11px] text-ink-mute text-center mt-4">
          This stays open on this device for 24 hours. It does not sign you into an account.
        </p>
      </form>
    </AuthFrame>
  );
}
