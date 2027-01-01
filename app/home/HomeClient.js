'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import Icon from '@/components/Icon';
import { toast } from '@/components/Toast';
import DebtTimeline from '@/components/DebtTimeline';
import { exportDashboardWorkbook, exportOutflowWorkbook } from '@/lib/export';
import { inr, inrShort, inrInterest, rateLabel, fmtDate } from '@/lib/format';
import { buildSnapshotFilename, copyOrDownloadElementImage, TILE_SNAPSHOT_BG } from '@/lib/clipboardImage';

function instrumentTagLabel(value) {
  if (value === 'temp') return 'Temp';
  if (value === 'short_term') return 'Short term';
  if (value === 'long_term') return 'Long term';
  return value || '';
}

function pct(value, max) {
  if (!max) return 0;
  return Math.max(6, Math.round((Number(value || 0) / Number(max || 1)) * 100));
}

function todayInput() {
  return new Date().toISOString().slice(0, 10);
}
const DEFAULT_RANGE_DATE = todayInput();

function toPaymentDateStr(value) {
  return value ? String(value).slice(0, 10) : null;
}

function comparePaymentSchedule(left, right) {
  const leftTargetDate = toPaymentDateStr(left.target_date);
  const rightTargetDate = toPaymentDateStr(right.target_date);

  if (leftTargetDate && rightTargetDate && leftTargetDate !== rightTargetDate) {
    return leftTargetDate < rightTargetDate ? -1 : 1;
  }
  if (leftTargetDate && !rightTargetDate) return -1;
  if (!leftTargetDate && rightTargetDate) return 1;

  const leftInterestRate = Number(left.interest_rate || 0);
  const rightInterestRate = Number(right.interest_rate || 0);
  if (leftInterestRate !== rightInterestRate) {
    return leftInterestRate > rightInterestRate ? -1 : 1;
  }

  const statusDiff = (PAYMENT_SCHEDULE_RANK[left._scheduleStatus] ?? DEFAULT_SCHEDULE_RANK)
    - (PAYMENT_SCHEDULE_RANK[right._scheduleStatus] ?? DEFAULT_SCHEDULE_RANK);
  if (statusDiff !== 0) return statusDiff;

  return String(left.lender_name || '').localeCompare(String(right.lender_name || ''), undefined, { sensitivity: 'base' });
}

function getPaymentScheduleStatus(debt) {
  const now = new Date();
  const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const lastPaymentDate = toPaymentDateStr(debt.last_payment_date);
  const lastTopupDate = toPaymentDateStr(debt.last_topup_date);
  const paidThisMonth = lastPaymentDate ? lastPaymentDate.slice(0, 7) === currentYM : false;
  const toppedUpThisMonth = lastTopupDate ? lastTopupDate.slice(0, 7) === currentYM : false;

  if (debt.urgency_status === 'overdue') return 'overdue';
  if (paidThisMonth) return 'paid';
  if (debt.urgency_status === 'upcoming') return 'near';
  if (!paidThisMonth && Number(debt.unpaid_interest || 0) > 0) return 'overdue';
  if (toppedUpThisMonth) return 'topup';
  return 'neutral';
}

const PAYMENT_SCHEDULE_RANK = { overdue: 0, near: 1, topup: 2, neutral: 3, paid: 4 };
const DEFAULT_SCHEDULE_RANK = 9;

function StructuredTooltip({ title, rows, footer, width = 240 }) {
  return (
    <div
      className="absolute z-20 left-1/2 bottom-[calc(100%+8px)] -translate-x-1/2 pointer-events-none opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:translate-y-0 transition duration-150 bg-paper-card text-ink border border-edge text-[11px] rounded-xl px-3 py-2.5 shadow-pop leading-relaxed"
      style={{ width, minWidth: width }}
    >
      {title && <p className="font-semibold text-[12px] mb-1.5">{title}</p>}
      <div className="space-y-1">
        {rows.map((row) => (
          <p key={row.label} className="flex justify-between gap-3">
            <span className="text-ink-mute shrink-0">{row.label}</span>
            <span className={`font-medium text-right ${String(row.value).includes('₹') ? 'sensitive' : ''}`}>{row.value}</span>
          </p>
        ))}
      </div>
      {footer && <p className="text-ink-mute text-[10px] mt-2 pt-2 border-t border-edge">{footer}</p>}
    </div>
  );
}

function formatRate(rate) {
  const value = Number(rate || 0);
  const formatted = Number.isInteger(value) ? String(value) : String(parseFloat(value.toFixed(3)));
  return `${formatted}%`;
}

function groupDebtsByInterestRate(debts) {
  const groups = new Map();
  for (const debt of debts) {
    const rate = Number(debt.interest_rate || 0);
    const key = debt.no_interest ? 'none' : rate.toFixed(3);
    if (!groups.has(key)) {
      groups.set(key, { key, rate, noInterest: Boolean(debt.no_interest), debts: [], totalMonthlyInterest: 0 });
    }
    const group = groups.get(key);
    group.debts.push(debt);
    group.totalMonthlyInterest += Number(debt.current_monthly_interest || 0);
  }
  return [...groups.values()].sort((a, b) => b.rate - a.rate);
}

function buildDebtTooltipRows(debt) {
  const rows = [
    { label: 'Interest rate', value: debt.no_interest ? 'NA' : `${debt.interest_rate}% /mo` },
    { label: 'Borrowed', value: inr(debt.principal) },
    { label: 'Current principal', value: inr(debt.current_principal) },
    { label: 'Interest paid', value: inrInterest(debt, debt.total_interest_paid) },
    { label: 'Principal paid', value: inr(debt.total_principal_paid) },
    { label: 'Outstanding', value: inr(debt.outstanding_total) },
    { label: 'Unpaid interest', value: inrInterest(debt, debt.unpaid_interest) },
    { label: 'Monthly interest', value: inrInterest(debt, debt.current_monthly_interest) },
  ];
  if (debt.category) rows.push({ label: 'Category', value: debt.category });
  if (debt.instrument_tag) rows.push({ label: 'Tag', value: instrumentTagLabel(debt.instrument_tag) });
  if (debt.target_date) rows.push({ label: 'Target date', value: fmtDate(debt.target_date) });
  if (debt.priority != null) rows.push({ label: 'Payoff priority', value: `P${debt.priority}` });
  if (debt.emi_amount != null) rows.push({ label: 'EMI', value: inr(debt.emi_amount) });
  return rows;
}

function sortDebtsByStartDate(debts) {
  return [...debts].sort((a, b) => {
    const left = a.start_date ? String(a.start_date).slice(0, 10) : '';
    const right = b.start_date ? String(b.start_date).slice(0, 10) : '';
    if (left && right && left !== right) return left < right ? -1 : 1;
    if (left && !right) return -1;
    if (!left && right) return 1;
    return String(a.lender_name || '').localeCompare(String(b.lender_name || ''), undefined, { sensitivity: 'base' });
  });
}

function pieData(items, key) {
  const total = items.reduce((sum, item) => sum + Number(item[key] || 0), 0);
  const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
  if (!total) return { gradient: 'conic-gradient(rgb(var(--c-edge)) 0 100%)', colors: [], total: 0 };
  let cursor = 0;
  const slices = items.slice(0, 6).map((item, index) => {
    const weight = (Number(item[key] || 0) / total) * 100;
    const from = cursor;
    cursor += weight;
    return { color: CHART_COLORS[index % CHART_COLORS.length], from, to: cursor };
  });
  return {
    gradient: `conic-gradient(${slices.map((s) => `${s.color} ${s.from}% ${s.to}%`).join(', ')})`,
    colors: slices.map((s) => s.color),
    total,
  };
}

export default function HomeClient({ user }) {
  const [debts, setDebts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [instrumentTags, setInstrumentTags] = useState([]);
  const [priorities, setPriorities] = useState([]);
  const [summary, setSummary] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [fromDate, setFromDate] = useState(DEFAULT_RANGE_DATE);
  const [toDate, setToDate] = useState(DEFAULT_RANGE_DATE);
  const [insightView, setInsightView] = useState('current');
  const [exporting, setExporting] = useState(false);
  const [outflowExporting, setOutflowExporting] = useState(false);
  const [showAllAlerts, setShowAllAlerts] = useState(false);

  const loadDashboard = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (categoryFilter !== 'all') params.set('category', categoryFilter);
    if (tagFilter !== 'all') params.set('instrument_tag', tagFilter);
    if (priorityFilter !== 'all') params.set('priority', priorityFilter);
    if (fromDate) params.set('from_date', fromDate);
    if (toDate) params.set('to_date', toDate);

    fetch(`/api/debts${params.toString() ? `?${params.toString()}` : ''}`)
      .then(r => r.json())
      .then((data) => {
        setDebts(data.debts || []);
        setCategories(data.categories || []);
        setInstrumentTags(data.instrument_tags || []);
        setPriorities(data.priorities || []);
        setSummary(data.summary || null);
        setDashboard(data.dashboard || null);
        setTimeline(data.timeline || []);
        setLoading(false);
      });
  }, [categoryFilter, tagFilter, priorityFilter, fromDate, toDate]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const activeDebts = useMemo(() => debts.filter((debt) => debt.status === 'active'), [debts]);
  const interestRateGroups = useMemo(() => groupDebtsByInterestRate(activeDebts), [activeDebts]);
  const chronologicalDebts = useMemo(() => sortDebtsByStartDate(activeDebts), [activeDebts]);
  const paymentSchedule = useMemo(() => {
    return activeDebts
      .map((debt) => ({ ...debt, _scheduleStatus: getPaymentScheduleStatus(debt) }))
      .sort(comparePaymentSchedule);
  }, [activeDebts]);
  const empty = !loading && debts.length === 0;
  const alerts = dashboard?.alerts || [];
  const visibleAlerts = showAllAlerts ? alerts : alerts.slice(0, 2);
  const hiddenAlertsCount = Math.max(0, alerts.length - visibleAlerts.length);
  const byOutstanding = dashboard?.by_outstanding || [];
  const byInterest = dashboard?.by_monthly_interest || [];
  const byPriority = dashboard?.by_priority || [];
  const paymentDays = dashboard?.payment_range?.days || [];
  const maxOutstanding = Math.max(...byOutstanding.map((debt) => Number(debt.outstanding_total || 0)), 1);
  const maxMonthlyInterest = Math.max(...byInterest.map((debt) => Number(debt.current_monthly_interest || 0)), 1);
  const principalPaidTotal = useMemo(
    () => activeDebts.reduce((sum, debt) => sum + Number(debt.total_principal_paid || 0), 0),
    [activeDebts]
  );
  const interestPaidTotal = useMemo(
    () => activeDebts.reduce((sum, debt) => sum + Number(debt.total_interest_paid || 0), 0),
    [activeDebts]
  );
  const combinedPaidVsOutstanding = useMemo(
    () => activeDebts.reduce((acc, debt) => ({
      paid: acc.paid + Number(debt.total_paid || 0),
      outstanding: acc.outstanding + Number(debt.outstanding_total || 0),
    }), { paid: 0, outstanding: 0 }),
    [activeDebts]
  );
  const paidVsOutstandingPct = Math.max(
    1,
    Math.round((combinedPaidVsOutstanding.paid / Math.max(1, combinedPaidVsOutstanding.paid + combinedPaidVsOutstanding.outstanding)) * 100)
  );

  const handleExport = async () => {
    try {
      setExporting(true);
      exportDashboardWorkbook({
        summary: summary || {},
        debts,
        dashboard: dashboard || {},
        filters: {
          category: categoryFilter,
          instrument_tag: tagFilter,
          priority: priorityFilter,
          from_date: fromDate,
          to_date: toDate,
        },
      });
      toast('Dashboard export ready.');
    } catch (err) {
      toast('Could not export dashboard.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleOutflowExport = async () => {
    try {
      setOutflowExporting(true);
      exportOutflowWorkbook({
        days: paymentDays,
        filters: {
          category: categoryFilter,
          instrument_tag: tagFilter,
          priority: priorityFilter,
          from_date: fromDate,
          to_date: toDate,
        },
      });
      toast('Outflow grid export ready.');
    } catch (err) {
      toast('Could not export outflow.', 'error');
    } finally {
      setOutflowExporting(false);
    }
  };

  const handleCopyPaymentSchedule = async () => {
    const element = document.querySelector('[data-copy-tile="payment-schedule"]');
    if (!element) {
      toast('Could not find section to copy.', 'error');
      return;
    }

    try {
      const result = await copyOrDownloadElementImage(
        element,
        buildSnapshotFilename('payment-schedule', 'section'),
        { padding: 14, backgroundColor: TILE_SNAPSHOT_BG }
      );
      if (result === 'copied') toast('Section copied as image. Paste anywhere.');
      else toast('Clipboard unavailable. Section image downloaded.', 'info');
    } catch (finalErr) {
      toast('Could not copy section image.', 'error');
    }
  };

  const handleCopyInsights = async () => {
    const element = document.querySelector('[data-copy-tile="insights"]');
    if (!element) {
      toast('Could not find section to copy.', 'error');
      return;
    }

    try {
      const result = await copyOrDownloadElementImage(
        element,
        buildSnapshotFilename('insights', 'section'),
        { padding: 14, backgroundColor: TILE_SNAPSHOT_BG }
      );
      if (result === 'copied') toast('Insights copied as image. Paste anywhere.');
      else toast('Clipboard unavailable. Insights image downloaded.', 'info');
    } catch (finalErr) {
      toast('Could not copy insights image.', 'error');
    }
  };

  const firstName = (user?.name || '').split(' ')[0] || 'there';
  const filtersActive = categoryFilter !== 'all' || tagFilter !== 'all' || priorityFilter !== 'all'
    || fromDate !== DEFAULT_RANGE_DATE || toDate !== DEFAULT_RANGE_DATE;
  const resetFilters = () => {
    setCategoryFilter('all');
    setTagFilter('all');
    setPriorityFilter('all');
    setFromDate(DEFAULT_RANGE_DATE);
    setToDate(DEFAULT_RANGE_DATE);
  };

  return (
    <Shell user={user}>
      {loading && (
        <div className="px-4 md:px-8 py-6 md:py-8 max-w-6xl mx-auto w-full space-y-4" aria-busy="true" aria-label="Loading dashboard">
          <div className="skeleton h-4 w-40" />
          <div className="skeleton h-40 w-full rounded-3xl" />
          <div className="skeleton h-12 w-full" />
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="skeleton h-24" /><div className="skeleton h-24" /><div className="skeleton h-24" />
          </div>
        </div>
      )}

      {empty && (
        <div className="flex-1 flex items-center justify-center px-4 py-20">
          <div className="text-center max-w-sm anim-fade">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-mint-50 text-mint-700 ring-1 ring-mint-600/20 flex items-center justify-center text-3xl font-semibold mb-5">₹</div>
            <h2 className="text-2xl font-semibold tracking-tight mb-2">Welcome, {firstName}!</h2>
            <p className="text-sm text-ink-soft mb-7 leading-relaxed">
              Start by adding a debt you want to track — who you borrowed from, the amount, and the monthly interest.
            </p>
            <Link href="/debts/new" className="btn-primary btn-lg">
              <Icon name="plus" size={16} strokeWidth={2.2} />
              Add your first debt
            </Link>
          </div>
        </div>
      )}

      {!loading && !empty && summary && dashboard && (
        <div className="px-4 md:px-8 py-5 md:py-8 max-w-6xl mx-auto w-full space-y-5 md:space-y-6">
          {/* ── Page header ── */}
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <div>
              <p className="text-sm text-ink-mute">Hello, {firstName}</p>
              <h1 className="text-2xl md:text-[28px] font-semibold tracking-tight mt-0.5">Your debt overview</h1>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={handleExport} disabled={exporting} className="btn-ghost btn-sm">
                <Icon name="download" size={14} />
                {exporting ? 'Exporting…' : 'Export'}
              </button>
              <Link href="/debts" className="btn-ghost btn-sm">
                All debts
                <Icon name="chevron-right" size={14} />
              </Link>
            </div>
          </div>

          {/* ── Hero summary ── */}
          <section className="card relative overflow-hidden rounded-3xl">
            <div
              className="pointer-events-none absolute inset-0"
              style={{ background: 'radial-gradient(40rem 16rem at 0% 0%, rgb(var(--c-mint-600) / 0.10), transparent 60%), radial-gradient(30rem 14rem at 100% 100%, rgb(var(--c-honey-200) / 0.18), transparent 60%)' }}
              aria-hidden="true"
            />
            <div className="relative grid lg:grid-cols-[1.1fr,1fr] gap-6 p-5 md:p-7">
              <div className="min-w-0">
                <p className="eyebrow">Total outstanding</p>
                <p className="text-4xl md:text-5xl font-semibold tracking-tight mt-2 break-words sensitive">{inr(summary.total_outstanding_with_interest)}</p>
                <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-danger">
                  <Icon name="trend" size={15} />
                  <span className="sensitive">{inr(summary.total_unpaid_interest)}</span> unpaid interest included
                </p>
                <div className="mt-6 max-w-md">
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-ink-soft font-medium">{paidVsOutstandingPct}% repaid so far</span>
                    <span className="text-ink-mute sensitive">{inrShort(combinedPaidVsOutstanding.paid)} of {inrShort(combinedPaidVsOutstanding.paid + combinedPaidVsOutstanding.outstanding)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-paper-tint overflow-hidden">
                    <div className="fill-bar h-full rounded-full bg-mint-600" style={{ width: `${paidVsOutstandingPct}%` }} />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 self-center">
                {[
                  { label: 'Active debts', value: summary.active_count, tone: 'text-ink', icon: 'list' },
                  { label: 'Monthly interest', value: inrShort(summary.total_monthly_interest), secret: true, tone: 'text-danger', icon: 'clock' },
                  { label: 'Principal paid', value: inrShort(principalPaidTotal), secret: true, tone: 'text-mint-600', icon: 'check-circle' },
                  { label: 'Interest paid', value: inrShort(interestPaidTotal), secret: true, tone: 'text-sky-600', icon: 'wallet' },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-2xl border border-edge bg-paper-card/80 px-3.5 py-3">
                    <p className="stat-label flex items-center gap-1.5"><Icon name={stat.icon} size={13} />{stat.label}</p>
                    <p className={`stat-value ${stat.tone} ${stat.secret ? 'sensitive' : ''}`}>{stat.value}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* ── Filters ── */}
          <section className="card px-3 py-2.5 flex flex-wrap items-center gap-2" aria-label="Dashboard filters">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-ink-mute pl-1 pr-1">
              <Icon name="filter" size={13} /> Filters
            </span>
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Category" className="field-input-compact min-w-0 max-w-[10rem]">
              <option value="all">All categories</option>
              {categories.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
            <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} aria-label="Tag" className="field-input-compact min-w-0 max-w-[8rem]">
              <option value="all">All tags</option>
              {instrumentTags.map((tag) => (
                <option key={tag} value={tag}>{instrumentTagLabel(tag)}</option>
              ))}
            </select>
            <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} aria-label="Priority" className="field-input-compact min-w-0 max-w-[9rem]">
              <option value="all">All priorities</option>
              <option value="none">No priority</option>
              {priorities.map((priority) => (
                <option key={priority} value={priority}>P{priority}</option>
              ))}
            </select>
            <span className="hidden md:block w-px h-5 bg-edge mx-1" aria-hidden="true" />
            <div className="flex items-center gap-1.5">
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label="From date" className="field-input-compact w-auto min-w-0" />
              <span className="text-ink-mute text-xs" aria-hidden="true">→</span>
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} aria-label="To date" className="field-input-compact w-auto min-w-0" />
            </div>
            {filtersActive && (
              <button type="button" onClick={resetFilters} className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-ink-mute hover:text-ink px-2 py-1.5 rounded-lg hover:bg-paper-tint">
                <Icon name="x" size={13} /> Reset
              </button>
            )}
          </section>

          {/* ── Alerts ── */}
          {alerts.length > 0 && (
            <section className="space-y-2" aria-label="Target date alerts">
              {visibleAlerts.map((debt) => (
                <Link
                  key={debt.id}
                  href={`/debts/${debt.id}`}
                  className={`callout ${debt.urgency_status === 'overdue' ? 'callout-danger' : 'callout-warn'} hover:brightness-[0.98] transition`}
                >
                  <Icon name={debt.urgency_status === 'overdue' ? 'alert' : 'clock'} size={17} className="mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold">{debt.lender_name}</p>
                    <p className="text-xs mt-0.5 opacity-90">{debt.urgency_message} · target {fmtDate(debt.target_date)}</p>
                  </div>
                  <span className="badge bg-paper-card/80 ring-1 ring-inset ring-edge">
                    {debt.priority !== null && debt.priority !== undefined ? `P${debt.priority}` : 'No priority'}
                  </span>
                  <Icon name="chevron-right" size={16} className="self-center shrink-0 opacity-60" />
                </Link>
              ))}
              {alerts.length > 2 && (
                <button type="button" onClick={() => setShowAllAlerts((value) => !value)} className="link-action px-1">
                  {showAllAlerts ? 'Show less' : `Show ${hiddenAlertsCount} more alert${hiddenAlertsCount > 1 ? 's' : ''}`}
                </button>
              )}
            </section>
          )}

          {/* ── Payment schedule ── */}
          {paymentSchedule.length > 0 && (
            <section className="card card-pad">
              <div className="section-head">
                <div>
                  <h2 className="section-title">Payment schedule</h2>
                  <p className="section-sub mt-0.5">This month’s status for every active debt</p>
                </div>
                <button type="button" onClick={handleCopyPaymentSchedule} className="snapshot-action rounded-lg px-2.5 py-1.5 text-xs font-medium" title="Copy payment schedule as image">
                  <Icon name="copy" size={13} /> Copy image
                </button>
              </div>
              <div data-copy-tile="payment-schedule" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {paymentSchedule.map((debt) => {
                  const meta = SCHEDULE_META[debt._scheduleStatus] || SCHEDULE_META.neutral;
                  const status = debt._scheduleStatus;
                  const lastPayDate = debt.last_payment_date ? toPaymentDateStr(debt.last_payment_date) : null;
                  return (
                    <Link
                      key={debt.id}
                      href={`/debts/${debt.id}`}
                      className={`card-link group block rounded-2xl border p-3.5 ${meta.tile}`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{debt.lender_name}</p>
                          <p className="text-[11px] text-ink-mute truncate mt-0.5">{debt.category || 'Uncategorized'}{debt.instrument_tag ? ` · ${instrumentTagLabel(debt.instrument_tag)}` : ''}</p>
                        </div>
                        <span className={`badge ${meta.badge}`}>
                          <Icon name={meta.icon} size={11} strokeWidth={2.4} />
                          {meta.label}
                        </span>
                      </div>
                      <div className="flex justify-between items-end gap-2">
                        <div className="min-w-0 text-[11px]">
                          {status === 'overdue' && Number(debt.unpaid_interest || 0) > 0 && (
                            <p className="text-danger font-medium">Unpaid interest <span className="sensitive">{inrShort(debt.unpaid_interest)}</span></p>
                          )}
                          {status === 'paid' && lastPayDate && <p className="text-mint-600 font-medium">Paid {fmtDate(lastPayDate)}</p>}
                          {status === 'near' && debt.urgency_message && <p className="text-honey-700 font-medium">{debt.urgency_message}</p>}
                          {status === 'topup' && <p className="text-ember-600 font-medium">Topped up — no payment yet</p>}
                          {status === 'neutral' && lastPayDate && <p className="text-ink-mute">Last paid {fmtDate(lastPayDate)}</p>}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-base font-semibold tracking-tight sensitive">{inrShort(debt.outstanding_total)}</p>
                          <p className="text-[10.5px] text-ink-mute">{rateLabel(debt)}</p>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <DebtTimeline events={timeline} />

          {/* ── Insights ── */}
          <div className="flex items-center justify-between flex-wrap gap-3 pt-2">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">Insights</h2>
              <p className="section-sub mt-0.5">Where your money and interest are concentrated</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="seg" role="group" aria-label="Chart style">
                {[['current', 'Bars'], ['bar', 'Columns'], ['pie', 'Donut']].map(([mode, label]) => (
                  <button key={mode} type="button" aria-pressed={insightView === mode} onClick={() => setInsightView(mode)}>{label}</button>
                ))}
              </div>
              <button type="button" onClick={handleCopyInsights} className="snapshot-action rounded-lg px-2.5 py-1.5 text-xs font-medium" title="Copy insights as image">
                <Icon name="copy" size={13} /> Copy
              </button>
            </div>
          </div>

          <div data-copy-tile="insights" className="grid xl:grid-cols-2 gap-4 md:gap-5">
            <section className="card card-pad">
              <div className="section-head">
                <h3 className="section-title">Largest balances</h3>
                <span className="section-sub">Outstanding total</span>
              </div>
              {insightView === 'pie' ? (
                <Donut items={byOutstanding} valueKey="outstanding_total" centerLabel="Total" />
              ) : insightView === 'bar' ? (
                <ColumnChart items={byOutstanding} valueKey="outstanding_total" max={maxOutstanding} barClass="bg-danger/85" />
              ) : (
                <div className="space-y-3.5">
                  {byOutstanding.slice(0, 6).map((debt) => {
                    const width = pct(debt.outstanding_total, maxOutstanding);
                    return (
                      <Link key={debt.id} href={`/debts/${debt.id}`} className="block group">
                        <div className="flex justify-between text-xs mb-1.5 gap-2">
                          <span className="text-ink font-medium truncate group-hover:underline underline-offset-2">{debt.lender_name}</span>
                          <span className="font-semibold sensitive">{inrShort(debt.outstanding_total)}</span>
                        </div>
                        <div className="h-2 bg-paper-tint rounded-full overflow-hidden">
                          <div className="fill-bar h-full bg-danger/85 rounded-full" style={{ width: `${width}%` }} />
                        </div>
                        <div className="flex justify-between text-[10.5px] text-ink-mute mt-1">
                          <span>{debt.category || 'Uncategorized'}{debt.priority != null ? ` · P${debt.priority}` : ''}</span>
                          <span className="sensitive">{debt.no_interest ? 'No interest' : `${inrShort(debt.current_monthly_interest)}/mo`}</span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="card card-pad">
              <div className="section-head">
                <h3 className="section-title">Interest burden per month</h3>
                <span className="section-sub">Rate and monthly cost</span>
              </div>
              {insightView === 'pie' ? (
                <Donut items={byInterest} valueKey="current_monthly_interest" centerLabel="/month" />
              ) : insightView === 'bar' ? (
                <ColumnChart items={byInterest} valueKey="current_monthly_interest" max={maxMonthlyInterest} barClass="bg-sky-600/85" />
              ) : (
                <div className="space-y-2.5">
                  {byInterest.slice(0, 6).map((debt) => {
                    const width = pct(debt.current_monthly_interest, maxMonthlyInterest);
                    return (
                      <Link key={debt.id} href={`/debts/${debt.id}`} className="flex items-center gap-3 group">
                        <div className="w-28 sm:w-32 text-xs font-medium truncate group-hover:underline underline-offset-2">{debt.lender_name}</div>
                        <div className="flex-1 h-8 bg-paper-tint rounded-lg overflow-hidden relative">
                          <div className="fill-bar absolute inset-y-0 left-0 bg-sky-600/20 border-r-2 border-sky-600 rounded-lg" style={{ width: `${width}%` }} />
                          <div className="relative z-10 h-full px-2.5 flex items-center justify-between text-[11px]">
                            <span className="text-sky-700 font-semibold">{rateLabel(debt)}</span>
                            <span className="font-semibold text-ink sensitive">{inrInterest(debt, debt.current_monthly_interest, inrShort)}</span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="card card-pad">
              <div className="section-head">
                <h3 className="section-title">Repaid vs remaining</h3>
                <span className="section-sub">Top active debts</span>
              </div>
              {insightView === 'pie' ? (
                <div className="flex flex-col sm:flex-row items-center gap-6">
                  <div className="relative w-36 h-36 flex-shrink-0">
                    <div className="w-36 h-36 rounded-full" style={{ background: `conic-gradient(var(--chart-3) 0 ${paidVsOutstandingPct}%, var(--chart-1) 0 100%)` }} />
                    <div className="absolute inset-[22%] rounded-full bg-paper-card flex flex-col items-center justify-center">
                      <span className="text-lg font-semibold text-mint-600 leading-none">{paidVsOutstandingPct}%</span>
                      <span className="text-[10px] text-ink-mute mt-1">repaid</span>
                    </div>
                  </div>
                  <div className="space-y-2 text-xs">
                    <LegendRow color="var(--chart-3)" label="Paid" value={inrShort(combinedPaidVsOutstanding.paid)} />
                    <LegendRow color="var(--chart-1)" label="Remaining" value={inrShort(combinedPaidVsOutstanding.outstanding)} />
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {byOutstanding.slice(0, 5).map((debt) => {
                    const outstanding = Number(debt.outstanding_total || 0);
                    const paid = Number(debt.total_paid || 0);
                    const total = Math.max(outstanding + paid, 1);
                    const paidPct = Math.round((paid / total) * 100);
                    return (
                      <Link key={debt.id} href={`/debts/${debt.id}`} className="block group">
                        <div className="flex justify-between text-xs mb-1.5 gap-2">
                          <span className="font-medium truncate group-hover:underline underline-offset-2">{debt.lender_name}</span>
                          <span className="text-ink-mute whitespace-nowrap"><span className="text-mint-600 font-medium sensitive">{inrShort(paid)}</span> paid · <span className="text-danger font-medium sensitive">{inrShort(outstanding)}</span> left</span>
                        </div>
                        <div className="h-2.5 flex gap-0.5 rounded-full overflow-hidden bg-paper-tint">
                          <div className="fill-bar bg-mint-600 rounded-l-full" style={{ width: `${paidPct}%` }} />
                          <div className="bg-danger/80 flex-1 rounded-r-full" />
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="card card-pad">
              <div className="section-head">
                <h3 className="section-title">Priority queue</h3>
                <span className="section-sub">Your payoff order</span>
              </div>
              <ol className="space-y-2">
                {byPriority.slice(0, 6).map((debt, index) => (
                  <li key={debt.id}>
                    <Link href={`/debts/${debt.id}`} className="flex items-center gap-3 rounded-xl border border-edge px-3 py-2.5 hover:bg-paper-raised hover:border-edge-strong transition-colors">
                      <span className="w-6 h-6 shrink-0 rounded-lg bg-paper-tint text-[11px] font-semibold flex items-center justify-center text-ink-soft">{index + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold truncate">{debt.lender_name}</p>
                        <p className="text-[10.5px] text-ink-mute mt-0.5 truncate">{debt.category || 'Uncategorized'}{debt.urgency_message ? ` · ${debt.urgency_message}` : ''}</p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-[11px] font-semibold text-plum-600">{debt.priority != null ? `P${debt.priority}` : '—'}</p>
                        <p className="text-[11px] text-danger font-medium sensitive">{inrShort(debt.outstanding_total)}</p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          {/* ── Rates + chronology ── */}
          <div className="grid xl:grid-cols-2 gap-4 md:gap-5">
            {interestRateGroups.length > 0 && (
              <section className="card card-pad">
                <div className="section-head">
                  <h2 className="section-title">Interest by rate</h2>
                  <span className="section-sub">Highest first · hover for lenders</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {interestRateGroups.map((group, index) => (
                    <div key={group.key} tabIndex={0} className="group relative rounded-xl border border-edge bg-paper-raised p-3 outline-none focus-visible:ring-2 focus-visible:ring-mint-600/30">
                      <div className="flex items-start justify-between gap-1">
                        <p className="text-lg font-semibold text-danger leading-tight">{group.noInterest ? 'NA' : formatRate(group.rate)}</p>
                        {index < 3 && <span className="text-[10px] font-semibold text-ink-mute">#{index + 1}</span>}
                      </div>
                      <p className="text-xs font-medium mt-1">{group.noInterest ? 'No interest' : <><span className="sensitive">{inrShort(group.totalMonthlyInterest)}</span><span className="text-ink-mute font-normal"> /mo</span></>}</p>
                      <p className="text-[10.5px] text-ink-mute mt-0.5">{group.debts.length} debt{group.debts.length !== 1 ? 's' : ''}</p>
                      <StructuredTooltip
                        title="From"
                        width={220}
                        rows={group.debts.map((debt) => ({ label: debt.lender_name, value: debt.no_interest ? 'NA' : `${inrShort(debt.current_monthly_interest)}/mo` }))}
                        footer={`${group.debts.length} debt${group.debts.length !== 1 ? 's' : ''} ${group.noInterest ? 'with no interest' : `at ${formatRate(group.rate)}`}`}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {chronologicalDebts.length > 0 && (
              <section className="card card-pad">
                <div className="section-head">
                  <h2 className="section-title">Borrowing timeline</h2>
                  <span className="section-sub">Oldest first · hover for details</span>
                </div>
                <ol className="relative border-l border-edge ml-1.5 space-y-3">
                  {chronologicalDebts.map((debt) => (
                    <li key={debt.id} className="relative pl-5">
                      <span className="absolute -left-[5px] top-3.5 w-2.5 h-2.5 rounded-full bg-paper-card border-2 border-mint-600" aria-hidden="true" />
                      <Link href={`/debts/${debt.id}`} className="group relative flex items-center justify-between gap-3 rounded-xl px-3 py-2 hover:bg-paper-raised transition-colors outline-none focus-visible:ring-2 focus-visible:ring-mint-600/30">
                        <div className="min-w-0">
                          <p className="text-[11px] text-ink-mute">{fmtDate(debt.start_date)}</p>
                          <p className="text-sm font-semibold truncate">{debt.lender_name}</p>
                        </div>
                        <p className="text-sm font-semibold shrink-0 sensitive">{inrShort(debt.outstanding_total)}</p>
                        <StructuredTooltip title={debt.lender_name} width={260} rows={buildDebtTooltipRows(debt)} footer={debt.urgency_message || undefined} />
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>

          {/* ── Outflow ── */}
          <section className="card card-pad">
            <div className="section-head">
              <div>
                <h2 className="section-title">Day-wise outflow</h2>
                <p className="section-sub mt-0.5">Payments made in the selected date range (today by default)</p>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-[10.5px] text-ink-mute">Range total</p>
                  <p className="text-sm font-semibold text-plum-600 sensitive">{inr(dashboard.payment_range.total_outflow)}</p>
                </div>
                <button onClick={handleOutflowExport} disabled={outflowExporting} className="btn-ghost btn-sm">
                  <Icon name="download" size={14} />
                  {outflowExporting ? 'Exporting…' : 'Export'}
                </button>
              </div>
            </div>

            {paymentDays.length === 0 ? (
              <div className="rounded-xl border border-dashed border-edge-strong py-8 text-center">
                <Icon name="calendar" size={22} className="mx-auto text-ink-mute mb-2" />
                <p className="text-sm text-ink-soft">No payments in this range</p>
                <p className="text-xs text-ink-mute mt-0.5">Widen the date filters above to see more.</p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-edge rounded-xl">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="!text-right">Payments</th>
                      <th className="!text-right">Outflow</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentDays.map((day) => (
                      <tr key={day.payment_date} className="align-top">
                        <td className="font-medium whitespace-nowrap">{fmtDate(day.payment_date)}</td>
                        <td className="text-right">{day.payment_count}</td>
                        <td className="text-right font-semibold text-plum-600 whitespace-nowrap"><span className="sensitive">{inr(day.total_amount)}</span></td>
                        <td>
                          <div className="space-y-1 max-w-sm">
                            {day.items.slice(0, 4).map((item, index) => (
                              <p key={`${day.payment_date}-${item.debt_id}-${index}`} className="text-[11px] text-ink-mute truncate">
                                <span className="text-ink-soft">{item.lender_name}</span> · {item.payment_type} · <span className="sensitive">{inr(item.amount)}</span>
                              </p>
                            ))}
                            {day.items.length > 4 && <p className="text-[11px] text-ink-mute">+{day.items.length - 4} more</p>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {activeDebts.length === 0 && (
            <div className="callout callout-info justify-center">
              <Icon name="check-circle" size={17} className="text-mint-600" />
              <p className="text-sm">No active debts — everything is cleared.</p>
            </div>
          )}
        </div>
      )}
    </Shell>
  );
}

const SCHEDULE_META = {
  overdue: { label: 'Overdue', icon: 'alert', tile: 'border-danger/30 bg-danger/[0.04]', badge: 'bg-danger/10 text-danger' },
  near: { label: 'Due soon', icon: 'clock', tile: 'border-honey-600/25 bg-honey-50/60', badge: 'bg-honey-100 text-honey-700' },
  paid: { label: 'Paid', icon: 'check', tile: 'border-mint-600/25 bg-mint-50/60', badge: 'bg-mint-100 text-mint-700' },
  topup: { label: 'Borrowed', icon: 'arrow-up', tile: 'border-ember-600/25 bg-ember-50/60', badge: 'bg-ember-100 text-ember-700' },
  neutral: { label: 'Scheduled', icon: 'calendar', tile: 'border-edge bg-paper-raised', badge: 'bg-paper-tint text-ink-soft' },
};

function LegendRow({ color, label, value, share }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 min-w-0">
        <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: color }} />
        <span className="truncate text-ink-soft">{label}</span>
      </span>
      <span className="flex items-center gap-2 flex-shrink-0">
        <span className="font-semibold sensitive">{value}</span>
        {share != null && <span className="text-[10.5px] text-ink-mute w-8 text-right">{share}%</span>}
      </span>
    </div>
  );
}

function Donut({ items, valueKey, centerLabel }) {
  const pd = pieData(items, valueKey);
  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-36 h-36 flex-shrink-0">
        <div className="w-36 h-36 rounded-full" style={{ background: pd.gradient }} />
        <div className="absolute inset-[22%] rounded-full bg-paper-card flex flex-col items-center justify-center">
          <span className="text-sm font-semibold leading-none sensitive">{inrShort(pd.total)}</span>
          <span className="text-[10px] text-ink-mute mt-1">{centerLabel}</span>
        </div>
      </div>
      <div className="w-full space-y-2 text-xs">
        {items.slice(0, 6).map((debt, index) => (
          <LegendRow
            key={debt.id}
            color={pd.colors[index]}
            label={debt.lender_name}
            value={inrShort(debt[valueKey])}
            share={pd.total > 0 ? Math.round((Number(debt[valueKey]) / pd.total) * 100) : 0}
          />
        ))}
      </div>
    </div>
  );
}

function ColumnChart({ items, valueKey, max, barClass }) {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 items-end min-h-[190px]">
      {items.slice(0, 6).map((debt) => (
        <Link key={debt.id} href={`/debts/${debt.id}`} className="flex flex-col items-center gap-1.5 min-w-0 group">
          <span className="text-[10.5px] font-semibold text-ink-soft sensitive">{inrShort(debt[valueKey])}</span>
          <div className="w-full h-28 bg-paper-tint rounded-lg overflow-hidden flex items-end">
            <div className={`fill-bar w-full rounded-lg ${barClass} group-hover:opacity-80`} style={{ height: `${pct(debt[valueKey], max)}%` }} />
          </div>
          <span className="text-[10.5px] text-ink-mute text-center leading-tight w-full truncate">{debt.lender_name}</span>
        </Link>
      ))}
    </div>
  );
}
