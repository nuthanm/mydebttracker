'use client';

import AuthFrame from '@/components/AuthFrame';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import PinInput from '@/components/PinInput';

export default function LoginPage() {
  const router = useRouter();
  const [mobile, setMobile] = useState('');
  const [pin, setPin] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [step, setStep] = useState('mobile');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submitMobile = (e) => {
    e.preventDefault();
    setError('');
    if (!mobile.trim()) { setError('Enter your mobile number.'); return; }
    setStep('pin');
  };

  const submitPin = async (currentPin) => {
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile, pin: currentPin }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not log in.');

      if (data.mfaRequired && data.challengeToken) {
        setChallengeToken(data.challengeToken);
        setStep('mfa');
        setLoading(false);
        return;
      }

      router.push('/home');
      router.refresh();
    } catch (err) {
      setError(err.message);
      setPin('');
      setLoading(false);
    }
  };

  const submitMfa = async (e) => {
    e.preventDefault();
    setError('');
    if (!mfaCode.trim()) { setError('Enter your authenticator code.'); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken, code: mfaCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not verify MFA.');
      router.push('/home');
      router.refresh();
    } catch (err) {
      setError(err.message);
      setMfaCode('');
      setLoading(false);
    }
  };

  const onPinChange = (next) => {
    setPin(next);
    if (next.length === 6 && !loading) submitPin(next);
  };

  return (
    <AuthFrame>
{step === 'mobile' && (
          <form onSubmit={submitMobile}>
            <h1 className="text-2xl font-semibold tracking-tight text-center">Welcome back</h1>
            <p className="text-sm text-ink-soft text-center mt-1.5 mb-6">Log in with your mobile and PIN</p>

            <label className="field-label">Mobile number<span className="text-danger ml-0.5">*</span></label>
            <input
              type="tel"
              inputMode="tel"
              autoFocus
              autoComplete="tel"
              placeholder="+91 98XXX XXXXX"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              className="field-input"
            />

            {error && <p className="mt-3 text-xs text-danger" role="alert">{error}</p>}

            <button type="submit" className="btn-primary btn-lg w-full mt-5">
              Continue
            </button>

            <div className="flex items-center gap-3 my-5 text-[11px] text-ink-mute uppercase tracking-wider">
              <div className="flex-1 h-px bg-edge" /> new here? <div className="flex-1 h-px bg-edge" />
            </div>

            <p className="text-sm text-ink-soft text-center">
              Don&apos;t have an account?{' '}
              <Link href="/signup" className="text-mint-600 font-semibold hover:underline underline-offset-2">Sign up</Link>
            </p>
            <p className="text-xs text-ink-mute text-center mt-4">
              <Link href="/">← Back to home</Link>
            </p>
          </form>
        )}

        {step === 'pin' && (
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-center">Enter your PIN</h1>
            <p className="text-sm text-ink-soft text-center mt-1.5 mb-5">{mobile}</p>

            <PinInput value={pin} onChange={onPinChange} autoFocus />

            {error && <p className="mt-3 text-xs text-danger text-center" role="alert">{error}</p>}
            {loading && <p className="mt-3 text-xs text-ink-mute text-center">Verifying…</p>}

            <button
              type="button"
              onClick={() => { setStep('mobile'); setPin(''); setError(''); }}
              className="text-xs font-medium text-ink-mute hover:text-ink mt-6 mx-auto block"
            >
              ← change mobile number
            </button>
          </div>
        )}

        {step === 'mfa' && (
          <form onSubmit={submitMfa}>
            <h1 className="text-xl font-semibold tracking-tight text-center">Authenticator code</h1>
            <p className="text-sm text-ink-soft text-center mt-1.5 mb-5">Enter the 6-digit code from your authenticator app</p>

            <input
              type="text"
              inputMode="numeric"
              autoFocus
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="field-input text-center tracking-[0.3em] text-lg"
              placeholder="123456"
            />

            {error && <p className="mt-3 text-xs text-danger text-center" role="alert">{error}</p>}

            <button type="submit" disabled={loading} className="btn-primary btn-lg w-full mt-5">
              {loading ? 'Verifying…' : 'Verify and continue'}
            </button>

            <button
              type="button"
              onClick={() => { setStep('pin'); setPin(''); setMfaCode(''); setChallengeToken(''); setError(''); }}
              className="text-xs font-medium text-ink-mute hover:text-ink mt-6 mx-auto block"
            >
              ← back to PIN
            </button>
          </form>
        )}
    </AuthFrame>
  );
}
