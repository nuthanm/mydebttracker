'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import PrivacyToggle from '@/components/PrivacyToggle';
import { buildDebtReport } from '@/lib/debtReport';
import { fmtDate } from '@/lib/format';
import ReportPages from './ReportPages';
import './report.css';

const DEFAULT_EXTRA = 10000;
const MAX_EXTRA = 100000000;

export default function ReportClient() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [extraInput, setExtraInput] = useState(String(DEFAULT_EXTRA));
  const [now, setNow] = useState(null);

  const load = useCallback(async () => {
    setError(false);
    setData(null);
    try {
      const res = await fetch('/api/debts', { cache: 'no-store' });
      if (res.status === 401) {
        window.location.assign('/login');
        return;
      }
      if (!res.ok) throw new Error('Could not load debts');
      const body = await res.json();
      if (!Array.isArray(body.debts)) throw new Error('Unexpected response');
      setNow(new Date());
      setData(body);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const report = useMemo(() => (data ? buildDebtReport(data, now) : null), [data, now]);
  const extra = Math.min(MAX_EXTRA, Math.max(0, Math.round(Number(extraInput) || 0)));
  const hasDebts = report && (report.active.length > 0 || report.cleared.length > 0);

  return (
    <div className="rpt">
      {/* Zero page margin removes the browser's own header and footer. Rendered here so it only applies to this page. */}
      <style>{'@page { size: A4; margin: 0; }'}</style>

      <div className="rpt-toolbar bg-paper-card border-b border-edge">
        <a href="/account" className="btn-ghost btn-sm"><Icon name="arrow-left" size={14} /> Account</a>
        <PrivacyToggle compact className="ml-auto" />
        <div className="rpt-toolbar-actions">
          {report?.outstanding > 0 && (
            <label className="rpt-extra text-xs text-ink-soft">
              Extra a month (₹)
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1000"
                value={extraInput}
                onChange={(event) => setExtraInput(event.target.value)}
                className="field-input-compact"
              />
            </label>
          )}
          {hasDebts && (
            <button type="button" onClick={() => window.print()} className="btn-primary btn-sm">
              <Icon name="download" size={14} /> Save as PDF
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rpt-message" role="alert">
          <h1 className="text-lg font-semibold">Could not load your report</h1>
          <p className="text-sm text-ink-soft mt-1 mb-5">Check your connection and try again. Your data is not affected.</p>
          <button type="button" onClick={load} className="btn-primary btn-md">Try again</button>
        </div>
      )}

      {!error && !report && (
        <div className="rpt-message" role="status"><p className="text-sm text-ink-soft">Preparing your report…</p></div>
      )}

      {report && !hasDebts && (
        <div className="rpt-message">
          <h1 className="text-lg font-semibold">No debts to report yet</h1>
          <p className="text-sm text-ink-soft mt-1 mb-5">Add a debt and your report will appear here.</p>
          <a href="/debts/new" className="btn-primary btn-md">Add a debt</a>
        </div>
      )}

      {hasDebts && <ReportPages report={report} extra={extra} asOn={fmtDate(now)} />}
    </div>
  );
}
