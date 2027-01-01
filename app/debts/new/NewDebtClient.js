'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Shell from '@/components/Shell';
import Icon from '@/components/Icon';
import { toast } from '@/components/Toast';
import { inr, monthlyInterest } from '@/lib/format';
import { getMonthsToCloseWithEmi } from '@/lib/debtInterest';

const INSTRUMENT_TAG_OPTIONS = [
  { value: '', label: 'Select tag' },
  { value: 'temp', label: 'Temp' },
  { value: 'short_term', label: 'Short term' },
  { value: 'long_term', label: 'Long term' },
];

function EmiHint({ emiAmount, monthlyAmt, emiMonths }) {
  if (!emiAmount || !(monthlyAmt > 0)) return null;
  const emi = parseFloat(emiAmount) || 0;
  const principalPortion = emi - monthlyAmt;
  if (principalPortion <= 0) {
    return (
      <p className="field-hint !text-danger">
        EMI is less than or equal to monthly interest (<span className="sensitive">{inr(monthlyAmt)}</span>). Loan will not reduce.
      </p>
    );
  }
  return (
    <p className="field-hint">
      Interest: <span className="text-danger font-medium sensitive">{inr(monthlyAmt)}</span>
      {' · '}Principal: <span className="text-mint-600 font-medium sensitive">{inr(principalPortion)}</span>
      {emiMonths !== null && (
        <> · Clears in <span className="font-medium">{emiMonths} month{emiMonths !== 1 ? 's' : ''}</span></>
      )}
    </p>
  );
}

export default function NewDebtClient({ user }) {
  const router = useRouter();
  const [form, setForm] = useState({
    lender_name: '',
    group_person_name: '',
    principal: '',
    interest_rate: '',
    no_interest: false,
    start_date: new Date().toISOString().slice(0, 10),
    category: '',
    instrument_tag: '',
    priority: '',
    target_date: '',
    notes: '',
    emi_amount: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const rate = form.no_interest ? '0' : form.interest_rate;
  const monthlyAmt = form.principal && rate
    ? monthlyInterest(parseFloat(form.principal) || 0, parseFloat(rate) || 0)
    : 0;

  const emiMonths = form.emi_amount && form.principal && rate
    ? getMonthsToCloseWithEmi({
        principal: parseFloat(form.principal) || 0,
        interestRate: parseFloat(rate) || 0,
        emiAmount: parseFloat(form.emi_amount) || 0,
      })
    : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await fetch('/api/debts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lender_name: form.lender_name,
          group_person_name: form.group_person_name || undefined,
          principal: form.principal,
          interest_rate: rate,
          start_date: form.start_date,
          category: form.category || undefined,
          instrument_tag: form.instrument_tag || undefined,
          priority: form.priority || undefined,
          target_date: form.target_date || undefined,
          notes: form.notes,
          emi_amount: form.emi_amount || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not add debt.');
      toast('Debt added!');
      router.push(`/debts/${data.debt.id}`);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const opt = <span className="text-ink-mute font-normal">(optional)</span>;
  const req = <span className="text-danger ml-0.5">*</span>;
  const principalNum = parseFloat(form.principal) || 0;

  return (
    <Shell user={user}>
      <div className="px-4 md:px-8 py-5 md:py-8 max-w-5xl mx-auto w-full">
        <Link href="/debts" className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-mute hover:text-ink mb-3">
          <Icon name="arrow-left" size={14} /> All debts
        </Link>
        <div className="mb-6">
          <h1 className="text-2xl md:text-[28px] font-semibold tracking-tight">Add a debt</h1>
          <p className="text-sm text-ink-mute mt-1">Record money you borrowed and start tracking interest.</p>
        </div>

        <form onSubmit={handleSubmit} className="grid lg:grid-cols-[1fr,300px] gap-5 items-start">
          <div className="space-y-5 min-w-0">
            <fieldset className="card card-pad space-y-4">
              <legend className="sr-only">Lender and amount</legend>
              <StepHeading n={1} title="Who and how much" />
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="field-label" htmlFor="lender">From whom (lender name){req}</label>
                  <input id="lender" type="text" placeholder="e.g. Uncle Raju, SBI Bank" value={form.lender_name} onChange={e => set('lender_name', e.target.value)} required className="field-input" />
                </div>
                <div>
                  <label className="field-label" htmlFor="principal">Amount borrowed (₹){req}</label>
                  <input id="principal" type="number" inputMode="numeric" min="1" step="1" placeholder="50000" value={form.principal} onChange={e => set('principal', e.target.value)} required className="field-input" />
                </div>
                <div>
                  <label className="field-label" htmlFor="rate">Monthly interest rate (%){!form.no_interest && req}</label>
                  <input id="rate" type={form.no_interest ? 'text' : 'number'} inputMode="decimal" min="0" step="0.01" placeholder="2" value={form.no_interest ? 'NA' : form.interest_rate} onChange={e => set('interest_rate', e.target.value)} disabled={form.no_interest} required className="field-input disabled:opacity-60" />
                  <label className="inline-flex items-center gap-2 mt-2 text-xs text-ink-soft cursor-pointer select-none">
                    <input type="checkbox" checked={form.no_interest} onChange={e => set('no_interest', e.target.checked)} />
                    No interest on this debt
                  </label>
                </div>
                <div>
                  <label className="field-label" htmlFor="start">Start date{req}</label>
                  <input id="start" type="date" value={form.start_date} onChange={e => set('start_date', e.target.value)} required className="field-input" />
                </div>
                <div>
                  <label className="field-label" htmlFor="group">Group person {opt}</label>
                  <input id="group" type="text" placeholder="e.g. Shiva" value={form.group_person_name} onChange={e => set('group_person_name', e.target.value)} className="field-input" />
                  <p className="field-hint">Rolls several loans up under one person.</p>
                </div>
              </div>
            </fieldset>

            <fieldset className="card card-pad space-y-4">
              <legend className="sr-only">Repayment plan</legend>
              <StepHeading n={2} title="Repayment plan" optional />
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="field-label" htmlFor="emi">Monthly EMI</label>
                  <input id="emi" type="number" inputMode="numeric" min="1" step="1" placeholder="e.g. 5000" value={form.emi_amount} onChange={e => set('emi_amount', e.target.value)} className="field-input" />
                  <EmiHint emiAmount={form.emi_amount} monthlyAmt={monthlyAmt} emiMonths={emiMonths} />
                </div>
                <div>
                  <label className="field-label" htmlFor="target">Target clearance date</label>
                  <input id="target" type="date" value={form.target_date} onChange={e => set('target_date', e.target.value)} className="field-input" />
                </div>
              </div>
            </fieldset>

            <fieldset className="card card-pad space-y-4">
              <legend className="sr-only">Organise</legend>
              <StepHeading n={3} title="Organise" optional />
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="field-label" htmlFor="category">Category</label>
                  <input id="category" type="text" placeholder="e.g. Bank, Family" value={form.category} onChange={e => set('category', e.target.value)} className="field-input" />
                </div>
                <div>
                  <label className="field-label" htmlFor="tag">Debt tag</label>
                  <select id="tag" value={form.instrument_tag} onChange={e => set('instrument_tag', e.target.value)} className="field-input">
                    {INSTRUMENT_TAG_OPTIONS.map((option) => (
                      <option key={option.value || 'blank'} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label" htmlFor="priority">Priority</label>
                  <input id="priority" type="number" inputMode="numeric" min="1" max="10" step="1" placeholder="1 = highest" value={form.priority} onChange={e => set('priority', e.target.value)} className="field-input" />
                </div>
                <div className="sm:col-span-3">
                  <label className="field-label" htmlFor="notes">Notes</label>
                  <textarea id="notes" rows={2} placeholder="Any extra details…" value={form.notes} onChange={e => set('notes', e.target.value)} className="field-input resize-none" />
                </div>
              </div>
            </fieldset>
          </div>

          <aside className="lg:sticky lg:top-6 space-y-3">
            <div className="card card-pad">
              <p className="eyebrow">Preview</p>
              <p className="text-lg font-semibold mt-2 truncate">{form.lender_name || 'New debt'}</p>
              <dl className="mt-3 text-sm divide-y divide-edge">
                <div className="flex justify-between py-2"><dt className="text-ink-mute text-xs">Borrowed</dt><dd className="font-semibold sensitive">{inr(principalNum)}</dd></div>
                <div className="flex justify-between py-2"><dt className="text-ink-mute text-xs">Monthly interest</dt><dd className="font-semibold text-danger sensitive">{form.no_interest ? 'NA' : inr(monthlyAmt)}</dd></div>
                <div className="flex justify-between py-2"><dt className="text-ink-mute text-xs">Yearly interest</dt><dd className="font-semibold text-danger sensitive">{form.no_interest ? 'NA' : inr(monthlyAmt * 12)}</dd></div>
                {emiMonths != null && (
                  <div className="flex justify-between py-2"><dt className="text-ink-mute text-xs">Clears with EMI in</dt><dd className="font-semibold text-mint-600">{emiMonths} mo</dd></div>
                )}
              </dl>
            </div>

            {error && (
              <div className="callout callout-danger">
                <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                <p className="text-xs">{error}</p>
              </div>
            )}

            <div className="flex lg:flex-col gap-2.5">
              <button type="submit" disabled={saving} className="btn-primary btn-lg flex-1 lg:w-full">
                {saving ? 'Saving…' : 'Add debt'}
              </button>
              <button type="button" onClick={() => router.back()} className="btn-ghost btn-lg flex-1 lg:w-full">Cancel</button>
            </div>
          </aside>
        </form>
      </div>
    </Shell>
  );
}

function StepHeading({ n, title, optional = false }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-7 h-7 rounded-lg bg-ink text-paper text-xs font-semibold flex items-center justify-center">{n}</span>
      <h2 className="section-title">
        {title}
        {optional && <span className="text-ink-mute font-normal text-sm"> · optional</span>}
      </h2>
    </div>
  );
}
