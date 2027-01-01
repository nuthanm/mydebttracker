'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Shell from '@/components/Shell';
import Icon from '@/components/Icon';
import BulkPaymentForm from '@/components/BulkPaymentForm';
import { toast } from '@/components/Toast';
import { appConfirm } from '@/components/ConfirmDialog';
import { exportDebtWorkbook } from '@/lib/export';
import { buildSnapshotFilename, copyOrDownloadElementImage, shareOrDownloadElementImage, TILE_SNAPSHOT_BG } from '@/lib/clipboardImage';
import { inr, inrShort, inrRaw, inrInterest, rateLabel, fmtDate, fmtMonthYear, statusColor, statusLabel } from '@/lib/format';
import { getAccruedMonthsCount, sumInterestForMonthRange, calculateEmiSchedule, getMonthsToCloseWithEmi } from '@/lib/debtInterest';

const PAYMENT_TYPES = [
  { value: 'interest',   label: 'Interest payment' },
  { value: 'principal',  label: 'Principal repayment' },
  { value: 'clearance',  label: 'Full clearance' },
  { value: 'topup',      label: 'Borrowed more' },
];
const INSTRUMENT_TAG_OPTIONS = [
  { value: '', label: 'Select tag' },
  { value: 'temp', label: 'Temp' },
  { value: 'short_term', label: 'Short term' },
  { value: 'long_term', label: 'Long term' },
];

function instrumentTagLabel(value) {
  if (value === 'temp') return 'Temp';
  if (value === 'short_term') return 'Short term';
  if (value === 'long_term') return 'Long term';
  return value || '';
}

function DetailFrame({ readOnly, user, children }) {
  if (readOnly) return children;
  return <Shell user={user}>{children}</Shell>;
}

/** Returns the number of whole months covered by a YYYY-MM range (inclusive). */
function monthsInRange(fromYM, toYM) {
  if (!fromYM || !toYM) return 0;
  const [fy, fm] = fromYM.split('-').map(Number);
  const [ty, tm] = toYM.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm) + 1;
}

/** First day of the current month, or the debt's start date when that is later. */
function defaultRateDate(currentMonth, startDate) {
  const monthStart = `${currentMonth}-01`;
  const start = startDate?.slice(0, 10) || '';
  return start > monthStart ? start : monthStart;
}

export default function DebtDetailClient({
  user,
  debtId,
  readOnly = false,
  initialDebt = null,
  initialPayments = null,
  backHref = '/debts',
}) {
  const router = useRouter();
  const shareRef = useRef(null);
  const [currentMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const seeded = initialDebt != null && Array.isArray(initialPayments);

  const [debt, setDebt] = useState(seeded ? initialDebt : null);
  const [payments, setPayments] = useState(seeded ? initialPayments : []);
  const [loading, setLoading] = useState(!seeded && !readOnly);

  // Payment form
  const [showForm, setShowForm] = useState(false);
  const [showBulk, setShowBulk] = useState(false);
  const [pForm, setPForm] = useState({
    payment_date: new Date().toISOString().slice(0, 10),
    payment_type: 'interest',
    amount: '',
    notes: '',
  });
  const [pSaving, setPSaving] = useState(false);
  const [pError, setPError] = useState('');

  // Month-range interest payment
  const [multiMonth, setMultiMonth] = useState(false);
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');

  // Edit debt form
  const [showEdit, setShowEdit] = useState(false);
  const [eForm, setEForm] = useState({
    lender_name: '',
    group_person_name: '',
    principal: '',
    start_date: '',
    interest_rate: '',
    no_interest: false,
    rate_effective_month: `${currentMonth}-01`,
    category: '',
    instrument_tag: '',
    priority: '',
    target_date: '',
    notes: '',
    emi_amount: '',
  });
  const [eSaving, setESaving] = useState(false);
  const [eError, setEError] = useState('');

  // EMI amortization toggle
  const [showEmiSchedule, setShowEmiSchedule] = useState(false);

  useEffect(() => {
    if (readOnly && !seeded && process.env.NODE_ENV !== 'production') {
      console.warn('DebtDetailClient: pass initialDebt and initialPayments when readOnly=true (view links have no auth for /api/debts).');
    }
  }, [readOnly, seeded]);

  const loadData = useCallback(async () => {
    if (readOnly) return;
    const [dr, pr] = await Promise.all([
      fetch(`/api/debts/${debtId}`).then(r => r.json()),
      fetch(`/api/debts/${debtId}/payments`).then(r => r.json()),
    ]);
    if (dr.debt) {
      setDebt(dr.debt);
      if (dr.debt.no_interest) setPForm(f => (f.payment_type === 'interest' ? { ...f, payment_type: 'principal' } : f));
      setEForm({
        lender_name: dr.debt.lender_name || '',
        group_person_name: dr.debt.group_person_name || '',
        principal: dr.debt.principal || '',
        start_date: dr.debt.start_date?.slice(0, 10) || '',
        interest_rate: dr.debt.no_interest ? '' : dr.debt.interest_rate ?? '',
        no_interest: Boolean(dr.debt.no_interest),
        rate_effective_month: defaultRateDate(currentMonth, dr.debt.start_date),
        category: dr.debt.category || '',
        instrument_tag: dr.debt.instrument_tag || '',
        priority: dr.debt.priority ?? '',
        target_date: dr.debt.target_date ? dr.debt.target_date.slice(0, 10) : '',
        notes: dr.debt.notes || '',
        emi_amount: dr.debt.emi_amount != null ? String(dr.debt.emi_amount) : '',
      });
    }
    if (pr.payments) setPayments(pr.payments);
    setLoading(false);
  }, [currentMonth, debtId, readOnly]);

  useEffect(() => {
    if (seeded || readOnly) return undefined;
    loadData();
    return undefined;
  }, [seeded, readOnly, loadData]);

  const setP = (k, v) => setPForm(f => ({ ...f, [k]: v }));
  const setE = (k, v) => setEForm(f => ({ ...f, [k]: v }));

  // When month range changes, auto-fill amount
  useEffect(() => {
    if (!multiMonth || !rangeFrom || !rangeTo || !debt) return;
    const amount = sumInterestForMonthRange(debt.interest_months || [], rangeFrom, rangeTo);
    if (amount <= 0) return;
    setPForm(f => ({ ...f, amount: String(Math.round(amount)) }));
  }, [multiMonth, rangeFrom, rangeTo, debt]);

  const handlePaymentSubmit = async (e) => {
    e.preventDefault();
    if (readOnly) return;
    setPError('');
    setPSaving(true);
    try {
      let submitForm = { ...pForm };

      if (multiMonth && pForm.payment_type === 'interest') {
        if (!rangeFrom || !rangeTo) throw new Error('Please select both from and to months.');
        if (monthsInRange(rangeFrom, rangeTo) <= 0) throw new Error('"To" month must be on or after "From" month.');
        const [ty, tm] = rangeTo.split('-').map(Number);
        const fromLabel = fmtMonthYear(new Date(rangeFrom.split('-')[0], rangeFrom.split('-')[1] - 1, 1));
        const toLabel   = fmtMonthYear(new Date(ty, tm - 1, 1));
        submitForm = {
          ...submitForm,
          payment_date: `${ty}-${String(tm).padStart(2, '0')}-01`,
          notes: submitForm.notes || `Interest for ${fromLabel} – ${toLabel}`,
        };
      }

      const res = await fetch(`/api/debts/${debtId}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(submitForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not record transaction.');
      toast('Transaction recorded!');
      setShowForm(false);
      setMultiMonth(false);
      setRangeFrom('');
      setRangeTo('');
      setPForm({ payment_date: new Date().toISOString().slice(0, 10), payment_type: debt.no_interest ? 'principal' : 'interest', amount: '', notes: '' });
      loadData();
    } catch (err) {
      setPError(err.message);
    } finally {
      setPSaving(false);
    }
  };

  const handleDeletePayment = async (paymentId) => {
    if (readOnly) return;
    if (!await appConfirm('Delete this payment record?')) return;
    try {
      const res = await fetch(`/api/debts/${debtId}/payments/${paymentId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete payment.');
      toast('Record deleted.', 'info');
      loadData();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleMarkCleared = async () => {
    if (readOnly) return;
    if (!await appConfirm('Mark this debt as fully cleared?')) return;
    const res = await fetch(`/api/debts/${debtId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cleared' }),
    });
    if (res.ok) { toast('Debt cleared! 🎉'); loadData(); }
    else toast('Could not update.', 'error');
  };

  const handleDeleteDebt = async () => {
    if (readOnly) return;
    if (!await appConfirm('Delete this debt permanently? All payment records will also be deleted.')) return;
    const res = await fetch(`/api/debts/${debtId}`, { method: 'DELETE' });
    if (res.ok) { toast('Debt deleted.', 'info'); router.push('/debts'); }
    else toast('Could not delete.', 'error');
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (readOnly) return;
    setEError('');
    const removesInterest = eForm.no_interest && !debt.no_interest;
    if (removesInterest && Number(debt.accrued_interest) > 0
      && !await appConfirm('Mark this debt as having no interest? Its rate history is cleared and all interest charged so far is dropped. Recorded payments stay.')) return;
    setESaving(true);
    try {
      // Leave the rate history alone unless the rate or its date was edited.
      const rateEdited = !eForm.no_interest && (
        debt.no_interest ||
        Number(eForm.interest_rate) !== Number(debt.interest_rate) ||
        eForm.rate_effective_month !== defaultRateDate(currentMonth, debt.start_date)
      );
      const res = await fetch(`/api/debts/${debtId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lender_name: eForm.lender_name,
          group_person_name: eForm.group_person_name || null,
          principal: eForm.principal,
          start_date: eForm.start_date,
          ...(removesInterest && { no_interest: true }),
          ...(rateEdited && {
            interest_rate: eForm.interest_rate,
            rate_effective_month: eForm.rate_effective_month,
          }),
          category: eForm.category || null,
          instrument_tag: eForm.instrument_tag || null,
          priority: eForm.priority || null,
          target_date: eForm.target_date || null,
          notes: eForm.notes || null,
          emi_amount: eForm.emi_amount || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update debt.');
      toast('Debt updated!');
      setShowEdit(false);
      loadData();
    } catch (err) {
      setEError(err.message);
    } finally {
      setESaving(false);
    }
  };

  const handleCopyShareImage = async () => {
    if (!debt || !shareRef.current) {
      toast('No summary section to copy.', 'error');
      return;
    }

    try {
      const result = await copyOrDownloadElementImage(
        shareRef.current,
        buildSnapshotFilename(debt.lender_name, 'summary'),
        { padding: 16, backgroundColor: TILE_SNAPSHOT_BG }
      );
      if (result === 'copied') toast('Summary section copied as image. Paste anywhere.');
      else toast('Clipboard unavailable. Summary image downloaded.', 'info');
    } catch (err) {
      toast('Could not copy summary image.', 'error');
    }
  };

  const handleShare = async () => {
    if (!debt || !shareRef.current) {
      toast('No summary section to share.', 'error');
      return;
    }

    try {
      const result = await shareOrDownloadElementImage(
        shareRef.current,
        buildSnapshotFilename(debt.lender_name, 'summary'),
        {
          padding: 16,
          backgroundColor: TILE_SNAPSHOT_BG,
          shareTitle: `Debt: ${debt.lender_name}`,
        }
      );
      if (result === 'shared') toast('Summary image ready to share.');
      else toast('Share unavailable. Summary image downloaded.', 'info');
    } catch (err) {
      if (err?.name === 'AbortError') toast('Share cancelled.', 'info');
      else {
        console.error('Could not share summary image:', err);
        toast('Could not share summary image.', 'error');
      }
    }
  };

  if (loading) {
    return (
      <DetailFrame readOnly={readOnly} user={user}>
        <div className="px-4 md:px-8 py-6 md:py-8 max-w-6xl mx-auto w-full space-y-4" aria-busy="true">
          <div className="skeleton h-4 w-24" />
          <div className="skeleton h-8 w-64" />
          <div className="skeleton h-44 w-full rounded-3xl" />
          <div className="grid lg:grid-cols-[1.6fr,1fr] gap-5">
            <div className="skeleton h-64" /><div className="skeleton h-64" />
          </div>
        </div>
      </DetailFrame>
    );
  }

  if (!debt) {
    return (
      <DetailFrame readOnly={readOnly} user={user}>
        <div className="px-4 py-24 text-center">
          <p className="text-lg font-semibold">Debt not found</p>
          <p className="text-sm text-ink-mute mt-1">It may have been deleted.</p>
          {!readOnly && <Link href="/debts" className="btn-ghost btn-md mt-5">Back to all debts</Link>}
        </div>
      </DetailFrame>
    );
  }

  const months = getAccruedMonthsCount(debt.interest_start_month, debt.interest_to_month);
  const monthly = Number(debt.current_monthly_interest || 0);
  const dailyInterest = Number(debt.current_month_daily_interest || 0);
  const currentMonthAccruedInterest = Number(debt.current_month_accrued_interest || 0);
  const currentMonthElapsedDays = Number(debt.current_month_elapsed_days || 0);
  const currentMonthDays = Number(debt.current_month_days || 0);
  const unpaidInterest = Number(debt.unpaid_interest || 0);
  const principalPaid = Number(debt.total_principal_paid || 0);
  const interestPaid = Number(debt.total_interest_paid || 0);
  const totalTopupAmount = Number(debt.total_topup_amount || 0);
  const totalPaid = Number(debt.total_paid || 0);
  const totalOwed = Number(debt.current_principal) + unpaidInterest;
  const payableThisMonth = totalOwed + monthly;

  // EMI calculations
  const emiAmount = debt.emi_amount != null ? Number(debt.emi_amount) : null;
  const currentPrincipal = Number(debt.current_principal || 0);
  // On today's balance, like the schedule; `monthly` can include days before a repayment.
  const emiInterestPortion = emiAmount != null ? currentPrincipal * (Number(debt.interest_rate) / 100) : null;
  const emiPrincipalPortion = emiAmount != null ? Math.max(0, emiAmount - emiInterestPortion) : null;
  const emiMonthsToClose = emiAmount != null && emiPrincipalPortion > 0
    ? getMonthsToCloseWithEmi({ principal: currentPrincipal, interestRate: Number(debt.interest_rate), emiAmount })
    : null;
  const emiSchedule = emiAmount != null
    ? calculateEmiSchedule({ principal: currentPrincipal, interestRate: Number(debt.interest_rate), emiAmount, maxMonths: 120 })
    : [];
  const detailTooltip = [
    `Monthly interest: ${inrInterest(debt, monthly)}`,
    `Daily interest: ${inrInterest(debt, dailyInterest)}`,
    `Interest accrued this month: ${inrInterest(debt, currentMonthAccruedInterest)}${debt.no_interest ? '' : ` (${currentMonthElapsedDays}/${currentMonthDays} days)`}`,
    `Interest paid: ${inrInterest(debt, interestPaid)}`,
    `Principal paid: ${inr(principalPaid)}`,
    `Borrowed later: ${inr(totalTopupAmount)}`,
    `Unpaid interest: ${inrInterest(debt, unpaidInterest)}`,
    `Total owed (excluding current month interest): ${inr(totalOwed)}`,
    `Payable with current month interest: ${inr(payableThisMonth)}`,
  ].join('\n');
  const shareSummaryText = `📋 Debt Summary
━━━━━━━━━━━━━━━━━━━━━━━
👤 Lender      : ${debt.lender_name}
👥 Group       : ${debt.group_person_name || '—'}
📅 Since       : ${fmtDate(debt.start_date)}${debt.target_date ? '\n🎯 Target      : ' + fmtDate(debt.target_date) : ''}
💰 Borrowed    : ${inr(debt.principal)}
➕ Borrowed later: ${inr(totalTopupAmount)}
📉 Current bal : ${inr(debt.current_principal)}
📈 Interest    : ${debt.no_interest ? 'NA' : `${debt.interest_rate}% /month (${inr(monthly)}/mo)`}${emiAmount != null ? '\n📐 EMI         : ' + inr(emiAmount) + (emiMonthsToClose != null ? ' · clears in ' + emiMonthsToClose + ' month' + (emiMonthsToClose !== 1 ? 's' : '') : '') : ''}
✅ Paid total  : ${inr(totalPaid)}
🏦 Principal pd: ${inr(principalPaid)}
💠 Interest pd : ${inrInterest(debt, interestPaid)}
⚠️  Unpaid int  : ${inrInterest(debt, unpaidInterest)}${!debt.no_interest && debt.interest_start_month && debt.interest_to_month ? ` (${fmtMonthYear(debt.interest_start_month)} – ${fmtMonthYear(debt.interest_to_month)}, ${months} mo)` : ''}
🏦 Total owed  : ${inr(totalOwed)}
📊 Status      : ${statusLabel(debt.status)}
━━━━━━━━━━━━━━━━━━━━━━━
via My Debt Tracker`;

  const borrowedTotal = Number(debt.principal || 0) + totalTopupAmount;
  const repaidPct = borrowedTotal > 0 ? Math.min(100, Math.round((principalPaid / borrowedTotal) * 100)) : 0;
  const breakdown = [
    { label: 'Current principal', val: Number(debt.current_principal), color: 'bg-danger' },
    { label: 'Unpaid interest', val: unpaidInterest, interest: true, color: 'bg-honey-600' },
    { label: 'Principal paid', val: principalPaid, color: 'bg-mint-600' },
    { label: 'Interest paid', val: interestPaid, interest: true, color: 'bg-sky-600' },
    { label: 'Borrowed later', val: totalTopupAmount, color: 'bg-plum-600' },
  ];
  const breakdownMax = Math.max(1, ...breakdown.map((b) => b.val));
  const unpaidRangeNote = debt.no_interest ? 'No interest on this debt' : debt.interest_start_month && debt.interest_to_month
    ? `${fmtMonthYear(debt.interest_start_month)} – ${fmtMonthYear(debt.interest_to_month)} · ${months} mo`
    : debt.interest_start_month
      ? `Starts ${fmtMonthYear(debt.interest_start_month)}`
      : 'Nothing accrued yet';

  return (
    <DetailFrame readOnly={readOnly} user={user}>
      <div className="px-4 md:px-8 py-5 md:py-8 max-w-6xl mx-auto w-full space-y-5">
        <Link href={readOnly ? backHref : '/debts'} className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-mute hover:text-ink">
          <Icon name="arrow-left" size={14} /> {readOnly ? 'Back to debts' : 'All debts'}
        </Link>

        {readOnly && (
          <div className="callout callout-info">
            <Icon name="shield" size={17} className="mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-ink">View only</p>
              <p className="text-xs mt-0.5">These details match the owner&apos;s record. Changes are turned off.</p>
            </div>
          </div>
        )}

        {/* ── Header ── */}
        <header className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl md:text-[28px] font-semibold tracking-tight">{debt.lender_name}</h1>
              <span className={`badge ${statusColor(debt.status)}`}>{statusLabel(debt.status)}</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap mt-2">
              {debt.category && <span className="badge bg-sky-50 text-sky-700">{debt.category}</span>}
              {debt.instrument_tag && <span className="badge bg-honey-50 text-honey-700">{instrumentTagLabel(debt.instrument_tag)}</span>}
              {debt.priority != null && <span className="badge bg-plum-50 text-plum-700"><Icon name="flag" size={10} strokeWidth={2.2} />P{debt.priority}</span>}
              {debt.group_person_name && <span className="badge bg-teal-50 text-teal-700"><Icon name="users" size={11} />{debt.group_person_name}</span>}
              <span className="text-xs text-ink-mute ml-1">
                Since {fmtDate(debt.start_date)}{debt.target_date ? ` · Target ${fmtDate(debt.target_date)}` : ''}{debt.upcoming_rate_change ? ` · ${debt.upcoming_rate_change.interest_rate}% from ${fmtDate(debt.upcoming_rate_change.effective_date)}` : ''}
              </span>
            </div>
            {debt.notes && <p className="text-sm text-ink-soft mt-2 max-w-2xl">{debt.notes}</p>}
          </div>

          {!readOnly && (
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <button onClick={() => { setShowForm(v => !v); setShowEdit(false); setShowBulk(false); }} className="btn-primary btn-md" aria-expanded={showForm}>
                <Icon name={showForm ? 'x' : 'plus'} size={15} strokeWidth={2.2} />
                {showForm ? 'Close' : 'Record entry'}
              </button>
              <button onClick={() => { setShowBulk(v => !v); setShowForm(false); setShowEdit(false); }} className="btn-ghost btn-md" aria-expanded={showBulk}>
                <Icon name={showBulk ? 'x' : 'rows'} size={15} />
                {showBulk ? 'Close' : 'Add many'}
              </button>
              {debt.status === 'active' && (
                <button onClick={handleMarkCleared} className="btn-ghost btn-md">
                  <Icon name="check" size={15} /> Mark cleared
                </button>
              )}
              <div className="flex items-center gap-1.5" role="group" aria-label="More actions">
                <button onClick={() => { setShowEdit(v => !v); setShowForm(false); setShowBulk(false); }} className="icon-btn" title="Edit debt" aria-label="Edit debt" aria-expanded={showEdit}>
                  <Icon name="edit" size={16} />
                </button>
                <button onClick={handleShare} className="icon-btn" title="Share as image" aria-label="Share as image">
                  <Icon name="share" size={16} />
                </button>
                <button onClick={handleCopyShareImage} className="icon-btn" title="Copy summary as image" aria-label="Copy summary as image">
                  <Icon name="copy" size={16} />
                </button>
                <button
                  onClick={() => {
                    try {
                      exportDebtWorkbook({ debt, payments });
                      toast('Debt export ready.');
                    } catch (err) {
                      toast('Could not export debt.', 'error');
                    }
                  }}
                  className="icon-btn"
                  title="Export Excel"
                  aria-label="Export Excel"
                >
                  <Icon name="download" size={16} />
                </button>
                <button onClick={handleDeleteDebt} className="icon-btn is-danger" title="Delete debt" aria-label="Delete debt">
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </div>
          )}
        </header>

        {debt.urgency_status !== 'none' && (
          <div className={`callout ${debt.urgency_status === 'overdue' ? 'callout-danger' : 'callout-warn'}`}>
            <Icon name={debt.urgency_status === 'overdue' ? 'alert' : 'clock'} size={17} className="mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold">{debt.urgency_message}</p>
              <p className="text-xs mt-0.5 opacity-90">
                Target date: {fmtDate(debt.target_date)}.{readOnly ? '' : ' Update the target or clear the debt to remove this alert.'}
              </p>
            </div>
          </div>
        )}

        {/* ── Record entry form ── */}
        {!readOnly && showForm && (
          <form onSubmit={handlePaymentSubmit} className="card card-pad space-y-4 animate-pop-in">
            <div>
              <h2 className="section-title">Record an entry</h2>
              <p className="section-sub mt-0.5">Log a payment, a full clearance, or extra borrowing.</p>
            </div>

            <div>
              <span className="field-label">Entry type<span className="text-danger ml-0.5">*</span></span>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {PAYMENT_TYPES.filter(t => !(debt.no_interest && t.value === 'interest')).map(t => (
                  <button key={t.value} type="button"
                    aria-pressed={pForm.payment_type === t.value}
                    onClick={() => { setP('payment_type', t.value); setMultiMonth(false); }}
                    className={`chip text-xs ${pForm.payment_type === t.value ? 'on' : ''}`}>
                    {t.label}
                  </button>
                ))}
              </div>
              {pForm.payment_type === 'principal' && (
                <p className="field-hint">This reduces the outstanding principal; future interest is calculated on the new lower amount.</p>
              )}
              {pForm.payment_type === 'clearance' && (
                <p className="field-hint text-mint-600">Full clearance will mark this debt as settled.</p>
              )}
              {pForm.payment_type === 'topup' && (
                <p className="field-hint text-plum-600">This adds extra borrowed amount to the same debt and increases future interest on the higher balance.</p>
              )}
            </div>

            {pForm.payment_type === 'interest' && (
              <label className="inline-flex items-center gap-2 text-xs text-ink-soft cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={multiMonth}
                  onChange={() => { setMultiMonth(v => !v); setRangeFrom(''); setRangeTo(''); setP('amount', ''); }}
                />
                Cover multiple months in one payment
              </label>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              {pForm.payment_type === 'interest' && multiMonth ? (
                <>
                  <div>
                    <label className="field-label" htmlFor="range-from">From month<span className="text-danger ml-0.5">*</span></label>
                    <input id="range-from" type="month" value={rangeFrom} onChange={e => setRangeFrom(e.target.value)} required className="field-input" />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="range-to">To month<span className="text-danger ml-0.5">*</span></label>
                    <input id="range-to" type="month" value={rangeTo} onChange={e => setRangeTo(e.target.value)} required className="field-input" />
                  </div>
                </>
              ) : (
                <div>
                  <label className="field-label" htmlFor="p-date">Date <span className="text-ink-mute font-normal">(optional)</span></label>
                  <input id="p-date" type="date" value={pForm.payment_date} onChange={e => setP('payment_date', e.target.value)} className="field-input" />
                  {!pForm.payment_date && <p className="field-hint">Saved without a date. If the debt charges interest, it counts from today.</p>}
                </div>
              )}

              <div>
                <label className="field-label" htmlFor="p-amount">Amount (₹)<span className="text-danger ml-0.5">*</span></label>
                <input id="p-amount" type="number" inputMode="decimal" min="0.01" step="0.01"
                  placeholder={inrRaw(monthly)}
                  value={pForm.amount}
                  onChange={e => setP('amount', e.target.value)} required className="field-input" />
                {multiMonth && rangeFrom && rangeTo && (() => {
                  const n = monthsInRange(rangeFrom, rangeTo);
                  const amount = sumInterestForMonthRange(debt.interest_months || [], rangeFrom, rangeTo);
                  return n > 0 ? (
                    <p className="field-hint">
                      {n} month{n > 1 ? 's' : ''} total = <span className="text-danger font-semibold sensitive">{inr(amount)}</span>
                    </p>
                  ) : null;
                })()}
              </div>

              <div className="sm:col-span-2">
                <label className="field-label" htmlFor="p-notes">Notes <span className="text-ink-mute font-normal">(optional)</span></label>
                <input id="p-notes" type="text"
                  placeholder={multiMonth && rangeFrom && rangeTo ? 'Auto-filled on save' : 'e.g. July interest payment'}
                  value={pForm.notes} onChange={e => setP('notes', e.target.value)} className="field-input" />
              </div>
            </div>

            {pError && <p className="text-xs text-danger flex items-center gap-1.5"><Icon name="alert" size={13} />{pError}</p>}

            <div className="flex gap-2.5 justify-end">
              <button type="button" onClick={() => { setShowForm(false); setMultiMonth(false); setRangeFrom(''); setRangeTo(''); }} className="btn-ghost btn-md">Cancel</button>
              <button type="submit" disabled={pSaving} className="btn-primary btn-md min-w-[8rem]">
                {pSaving ? 'Saving…' : 'Save entry'}
              </button>
            </div>
          </form>
        )}

        {/* ── Bulk entry form ── */}
        {!readOnly && showBulk && (
          <BulkPaymentForm
            debtId={debtId}
            currentPrincipal={debt.current_principal}
            noInterest={debt.no_interest}
            onSaved={() => { setShowBulk(false); loadData(); }}
            onCancel={() => setShowBulk(false)}
          />
        )}

        {/* ── Edit form ── */}
        {!readOnly && showEdit && (
          <form onSubmit={handleEditSubmit} className="card card-pad space-y-4 animate-pop-in">
            <div>
              <h2 className="section-title">Edit debt details</h2>
              <p className="section-sub mt-0.5">Changes to the rate apply from the date you choose onward.</p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="field-label" htmlFor="e-lender">Lender name<span className="text-danger ml-0.5">*</span></label>
                <input id="e-lender" type="text" value={eForm.lender_name} onChange={e => setE('lender_name', e.target.value)} required className="field-input" />
              </div>
              <div>
                <label className="field-label" htmlFor="e-principal">Principal amount<span className="text-danger ml-0.5">*</span></label>
                <input id="e-principal" type="number" inputMode="decimal" min="0.01" step="0.01" value={eForm.principal} onChange={e => setE('principal', e.target.value)} required className="field-input" />
              </div>
              <div>
                <label className="field-label" htmlFor="e-start">Start date<span className="text-danger ml-0.5">*</span></label>
                <input id="e-start" type="date" value={eForm.start_date} onChange={e => setE('start_date', e.target.value)} required className="field-input" />
                <p className="field-hint">When you borrowed. Interest is recalculated from the month after this.</p>
              </div>
              <div>
                <label className="field-label" htmlFor="e-rate">Monthly interest rate (%){!eForm.no_interest && <span className="text-danger ml-0.5">*</span>}</label>
                <input id="e-rate" type={eForm.no_interest ? 'text' : 'number'} inputMode="decimal" min="0" step="0.01" value={eForm.no_interest ? 'NA' : eForm.interest_rate} onChange={e => setE('interest_rate', e.target.value)} disabled={eForm.no_interest} required className="field-input disabled:opacity-60" />
                <label className="inline-flex items-center gap-2 mt-2 text-xs text-ink-soft cursor-pointer select-none">
                  <input type="checkbox" checked={eForm.no_interest} onChange={e => setE('no_interest', e.target.checked)} />
                  No interest on this debt
                </label>
              </div>
              {!eForm.no_interest && <div>
                <label className="field-label" htmlFor="e-rate-from">New rate effective from</label>
                <input id="e-rate-from" type="date" value={eForm.rate_effective_month} required onChange={e => setE('rate_effective_month', e.target.value)} className="field-input" />
                <p className="field-hint">Any past or future date. A date before the debt started applies from the start.</p>
                {debt?.upcoming_rate_change && (
                  <p className="field-hint">Scheduled: {debt.upcoming_rate_change.interest_rate}% from {fmtDate(debt.upcoming_rate_change.effective_date)}</p>
                )}
              </div>}
              <div>
                <label className="field-label" htmlFor="e-group">Group person <span className="text-ink-mute font-normal">(optional)</span></label>
                <input id="e-group" type="text" value={eForm.group_person_name} onChange={e => setE('group_person_name', e.target.value)} className="field-input" />
              </div>
              <div>
                <label className="field-label" htmlFor="e-category">Category <span className="text-ink-mute font-normal">(optional)</span></label>
                <input id="e-category" type="text" value={eForm.category} onChange={e => setE('category', e.target.value)} className="field-input" />
              </div>
              <div>
                <label className="field-label" htmlFor="e-tag">Debt tag <span className="text-ink-mute font-normal">(optional)</span></label>
                <select id="e-tag" value={eForm.instrument_tag} onChange={e => setE('instrument_tag', e.target.value)} className="field-input">
                  {INSTRUMENT_TAG_OPTIONS.map((option) => (
                    <option key={option.value || 'blank'} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="e-priority">Priority <span className="text-ink-mute font-normal">(1–10, optional)</span></label>
                <input id="e-priority" type="number" inputMode="numeric" min="1" max="10" step="1" value={eForm.priority} onChange={e => setE('priority', e.target.value)} className="field-input" />
              </div>
              <div>
                <label className="field-label" htmlFor="e-target">Target date <span className="text-ink-mute font-normal">(optional)</span></label>
                <input id="e-target" type="date" value={eForm.target_date} onChange={e => setE('target_date', e.target.value)} className="field-input" />
              </div>
              <div className="sm:col-span-2">
                <label className="field-label" htmlFor="e-emi">Monthly EMI <span className="text-ink-mute font-normal">(optional — for loans)</span></label>
                <input id="e-emi" type="number" inputMode="numeric" min="1" step="1" placeholder="e.g. 5000" value={eForm.emi_amount} onChange={e => setE('emi_amount', e.target.value)} className="field-input" />
                <p className="field-hint">Set a fixed monthly EMI to see how your outstanding reduces each month.</p>
              </div>
              <div className="sm:col-span-2">
                <label className="field-label" htmlFor="e-notes">Notes <span className="text-ink-mute font-normal">(optional)</span></label>
                <input id="e-notes" type="text" value={eForm.notes} onChange={e => setE('notes', e.target.value)} className="field-input" />
              </div>
            </div>

            {eError && <p className="text-xs text-danger flex items-center gap-1.5"><Icon name="alert" size={13} />{eError}</p>}

            <div className="flex gap-2.5 justify-end">
              <button type="button" onClick={() => setShowEdit(false)} className="btn-ghost btn-md">Cancel</button>
              <button type="submit" disabled={eSaving} className="btn-primary btn-md min-w-[8rem]">
                {eSaving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        )}

        {/* ── Hero ── */}
        <section className="card rounded-3xl overflow-hidden" title={detailTooltip}>
          <div className="grid md:grid-cols-[1.05fr,1.6fr]">
            <div className="p-5 md:p-6 bg-danger/[0.05] border-b md:border-b-0 md:border-r border-edge">
              <p className="eyebrow !text-danger">Payable this month</p>
              <p className="text-4xl font-semibold tracking-tight text-danger mt-2 sensitive">{inr(payableThisMonth)}</p>
              <p className="text-xs text-ink-soft mt-2 leading-relaxed">
                <span className="sensitive">{inr(totalOwed)}</span> pending{debt.no_interest ? ' · no interest on this debt' : <> + <span className="sensitive">{inr(monthly)}</span> this month’s interest</>}
              </p>
              <div className="mt-5">
                <div className="flex justify-between text-[11px] mb-1.5">
                  <span className="text-ink-soft font-medium">{repaidPct}% of principal repaid</span>
                  <span className="text-ink-mute sensitive">{inrShort(principalPaid)} / {inrShort(borrowedTotal)}</span>
                </div>
                <div className="h-2 rounded-full bg-paper-tint overflow-hidden">
                  <div className="fill-bar h-full bg-mint-600 rounded-full" style={{ width: `${repaidPct}%` }} />
                </div>
              </div>
            </div>
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-edge">
              {[
                { label: 'Current principal', value: inr(debt.current_principal), note: `of ${inr(borrowedTotal)} borrowed`, secretNote: true },
                { label: 'Monthly interest', value: inrInterest(debt, monthly), note: rateLabel(debt, ' per month'), tone: debt.no_interest ? '' : 'text-danger' },
                { label: 'Unpaid interest', value: inrInterest(debt, unpaidInterest), note: unpaidRangeNote, tone: unpaidInterest > 0 ? 'text-danger' : '' },
                { label: 'Accrued this month', value: inrInterest(debt, currentMonthAccruedInterest), note: debt.no_interest ? 'No interest on this debt' : currentMonthDays > 0 ? `${currentMonthElapsedDays}/${currentMonthDays} days · ${inr(dailyInterest)}/day` : 'No accrual yet', secretNote: !debt.no_interest && currentMonthDays > 0, tone: debt.no_interest ? '' : 'text-honey-700' },
                { label: 'Principal paid', value: inr(principalPaid), note: 'since borrowing', tone: 'text-mint-600' },
                { label: 'Interest paid', value: inrInterest(debt, interestPaid), note: 'since borrowing', tone: debt.no_interest ? '' : 'text-sky-600' },
              ].map((stat) => (
                <div key={stat.label} className="bg-paper-card p-4 md:p-5 min-w-0">
                  <dt className="stat-label">{stat.label}</dt>
                  <dd className={`stat-value text-base md:text-lg sensitive ${stat.tone || ''}`}>{stat.value}</dd>
                  <dd className={`stat-note truncate ${stat.secretNote ? 'sensitive' : ''}`}>{stat.note}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <div className="grid lg:grid-cols-[1.6fr,1fr] gap-5 items-start">
          {/* ── Main column ── */}
          <div className="space-y-5 min-w-0">
            {!debt.no_interest && debt.interest_periods?.length > 0 && (
              <section className="card card-pad">
                <div className="section-head">
                  <h2 className="section-title">Interest timeline</h2>
                  <span className="section-sub">{debt.interest_periods.length} period{debt.interest_periods.length !== 1 ? 's' : ''}</span>
                </div>
                <ol className="space-y-2.5">
                  {debt.interest_periods.map((period, index) => (
                    <li key={`${period.from_month}-${period.to_month}-${index}`} className="rounded-xl border border-edge bg-paper-raised p-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold">
                            {fmtMonthYear(period.from_month)}
                            {period.from_month !== period.to_month ? ` – ${fmtMonthYear(period.to_month)}` : ''}
                          </p>
                          <p className="text-[11px] text-ink-mute mt-0.5">
                            {period.months} mo · {period.is_average_principal ? 'average ' : ''}<span className="sensitive">{inr(period.principal)}</span> @ {period.interest_rate}% / mo
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10.5px] text-ink-mute">Pending</p>
                          <p className={`text-sm font-semibold ${Number(period.unpaid_interest) > 0 ? 'text-danger' : 'text-mint-600'} sensitive`}>{inr(period.unpaid_interest)}</p>
                        </div>
                      </div>
                      {period.paid_interest > 0 && (
                        <p className="text-[11px] text-mint-600 mt-2 flex items-center gap-1"><Icon name="check" size={12} strokeWidth={2.4} />Interest paid already: <span className="sensitive">{inr(period.paid_interest)}</span></p>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {emiAmount != null && (
              <section className="card card-pad">
                <div className="section-head">
                  <h2 className="section-title">EMI plan</h2>
                  {emiMonthsToClose != null && <span className="badge bg-mint-50 text-mint-700">Clears in {emiMonthsToClose} mo</span>}
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mb-4">
                  {[
                    { label: 'Monthly EMI', value: inr(emiAmount) },
                    { label: 'Interest portion', value: inrInterest(debt, emiInterestPortion), tone: debt.no_interest ? '' : 'text-danger' },
                    { label: 'Principal portion', value: emiPrincipalPortion > 0 ? inr(emiPrincipalPortion) : '—', tone: emiPrincipalPortion > 0 ? 'text-mint-600' : 'text-danger' },
                    { label: 'Months to close', value: emiMonthsToClose != null ? `${emiMonthsToClose} mo` : 'Never', tone: emiMonthsToClose != null ? '' : 'text-danger' },
                  ].map((s) => (
                    <div key={s.label} className="rounded-xl border border-edge bg-paper-raised p-3">
                      <p className="stat-label">{s.label}</p>
                      <p className={`text-base font-semibold mt-1 ${s.tone || ''} ${String(s.value).includes('₹') ? 'sensitive' : ''}`}>{s.value}</p>
                    </div>
                  ))}
                </div>
                {emiPrincipalPortion <= 0 && (
                  <div className="callout callout-danger mb-3">
                    <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                    <p className="text-xs">Your EMI (<span className="sensitive">{inr(emiAmount)}</span>) does not cover the monthly interest (<span className="sensitive">{inr(monthly)}</span>). Increase the EMI to start reducing the principal.</p>
                  </div>
                )}
                {emiSchedule.length > 0 && (
                  <>
                    <button type="button" onClick={() => setShowEmiSchedule(v => !v)} className="link-action inline-flex items-center gap-1" aria-expanded={showEmiSchedule}>
                      <Icon name="chevron-down" size={14} className={`transition-transform ${showEmiSchedule ? 'rotate-180' : ''}`} />
                      {showEmiSchedule ? 'Hide amortization schedule' : `Show amortization schedule (${emiSchedule.length} month${emiSchedule.length !== 1 ? 's' : ''})`}
                    </button>
                    {showEmiSchedule && (
                      <div className="overflow-x-auto mt-3 border border-edge rounded-xl max-h-[420px] overflow-y-auto scroll-area">
                        <table className="data-table">
                          <thead className="sticky top-0">
                            <tr>
                              <th>Mo.</th>
                              <th className="!text-right">Opening</th>
                              <th className="!text-right">Interest</th>
                              <th className="!text-right">Principal</th>
                              <th className="!text-right">EMI</th>
                              <th className="!text-right">Closing</th>
                            </tr>
                          </thead>
                          <tbody>
                            {emiSchedule.map(row => (
                              <tr key={row.month_number}>
                                <td className="text-ink-mute">{row.month_number}</td>
                                <td className="text-right"><span className="sensitive">{inr(row.opening_balance)}</span></td>
                                <td className="text-right text-danger"><span className="sensitive">{inrInterest(debt, row.interest)}</span></td>
                                <td className="text-right text-mint-600"><span className="sensitive">{inr(row.principal_portion)}</span></td>
                                <td className="text-right"><span className="sensitive">{inr(row.emi)}</span></td>
                                <td className="text-right font-semibold"><span className="sensitive">{inr(row.closing_balance)}</span></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            <section className="card card-pad">
              <div className="section-head">
                <h2 className="section-title">Transaction history</h2>
                <span className="section-sub">{payments.length} entr{payments.length === 1 ? 'y' : 'ies'}</span>
              </div>

              {payments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-edge-strong py-8 text-center">
                  <Icon name="wallet" size={22} className="mx-auto text-ink-mute mb-2" />
                  <p className="text-sm text-ink-soft">No entries recorded yet</p>
                  {!readOnly && <p className="text-xs text-ink-mute mt-0.5">Use “Record entry” to log your first payment.</p>}
                </div>
              ) : (
                <ul className="divide-y divide-edge -mx-1">
                  {payments.map(p => {
                    const meta = PAYMENT_META[p.payment_type] || { label: p.payment_type, icon: 'info', className: 'bg-paper-tint text-ink-mute' };
                    return (
                      <li key={p.id} className="group py-3 px-1 flex items-center gap-3">
                        <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${meta.className}`}>
                          <Icon name={meta.icon} size={16} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">{meta.label}</p>
                          <p className="text-[11px] text-ink-mute truncate">{p.payment_date ? fmtDate(p.payment_date) : 'No date'}{p.notes ? ` · ${p.notes}` : ''}</p>
                        </div>
                        <span className={`text-sm font-semibold whitespace-nowrap sensitive ${p.payment_type === 'topup' ? 'text-plum-600' : ''}`}>
                          {p.payment_type === 'topup' ? '+' : ''}{inr(p.amount)}
                        </span>
                        {!readOnly && (
                          <button
                            onClick={() => handleDeletePayment(p.id)}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-ink-mute hover:text-danger hover:bg-danger/10 transition md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
                            title="Delete record"
                            aria-label={`Delete ${meta.label} entry ${p.payment_date ? `from ${fmtDate(p.payment_date)}` : 'without a date'}`}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* ── Side column ── */}
          <aside className="space-y-5 min-w-0">
            <section className="card card-pad">
              <h2 className="section-title mb-3">Details</h2>
              <dl className="text-sm divide-y divide-edge">
                {[
                  ['Total borrowed', inr(debt.principal)],
                  ['Borrowed later', inr(totalTopupAmount)],
                  ['Category', debt.category || '—'],
                  ['Debt tag', instrumentTagLabel(debt.instrument_tag) || '—'],
                  ['Priority', debt.priority != null ? `P${debt.priority}` : '—'],
                  ['Group person', debt.group_person_name || '—'],
                  ['Started', fmtDate(debt.start_date)],
                  ['Target date', debt.target_date ? fmtDate(debt.target_date) : '—'],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-ink-mute text-xs">{label}</dt>
                    <dd className={`font-medium text-right truncate ${String(value).includes('₹') ? 'sensitive' : ''}`}>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="card card-pad">
              <h2 className="section-title mb-3">Breakdown</h2>
              <div className="space-y-3">
                {breakdown.map((b) => (
                  <div key={b.label}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="flex items-center gap-1.5 text-ink-soft"><span className={`w-2 h-2 rounded-sm ${b.color}`} />{b.label}</span>
                      <span className="font-semibold sensitive">{b.interest ? inrInterest(debt, b.val, inrShort) : inrShort(b.val)}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-paper-tint overflow-hidden">
                      <div className={`fill-bar h-full rounded-full ${b.color}`} style={{ width: `${b.val > 0 ? Math.max(2, Math.round((b.val / breakdownMax) * 100)) : 0}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="card card-pad">
              <div ref={shareRef} className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="section-title">{readOnly ? 'Summary' : 'Shareable summary'}</h2>
                  {!readOnly && <span className="section-sub">Copy as text or image</span>}
                </div>
                <div className="font-mono text-[11.5px] leading-relaxed bg-paper-tint rounded-xl p-3.5 whitespace-pre-wrap text-ink-soft select-all overflow-x-auto sensitive">
{shareSummaryText}
                </div>
              </div>
              {!readOnly && (
                <div className="grid grid-cols-2 gap-2 mt-3">
                  <button onClick={handleCopyShareImage} className="snapshot-action rounded-xl px-3 py-2 text-xs font-medium">
                    <Icon name="copy" size={13} /> Copy image
                  </button>
                  <button onClick={handleShare} className="snapshot-action rounded-xl px-3 py-2 text-xs font-medium">
                    <Icon name="share" size={13} /> Share
                  </button>
                </div>
              )}
            </section>
          </aside>
        </div>
      </div>
    </DetailFrame>
  );
}

const PAYMENT_META = {
  interest: { label: 'Interest payment', icon: 'clock', className: 'bg-sky-50 text-sky-700' },
  principal: { label: 'Principal repayment', icon: 'check-circle', className: 'bg-mint-50 text-mint-700' },
  clearance: { label: 'Full clearance', icon: 'check', className: 'bg-mint-100 text-mint-700' },
  topup: { label: 'Borrowed more', icon: 'arrow-up', className: 'bg-plum-50 text-plum-700' },
};
