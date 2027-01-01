'use client';

import { useRef, useState } from 'react';
import Icon from './Icon';
import { toast } from './Toast';
import { parsePastedPayments, toPaise } from '@/lib/bulkPayments';

const TYPE_OPTIONS = [
  { value: 'principal', label: 'Principal repayment' },
  { value: 'interest', label: 'Interest payment' },
  { value: 'topup', label: 'Borrowed more' },
];
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const isBlank = (row) => !row.payment_date && !row.amount && !row.notes.trim();

export default function BulkPaymentForm({ debtId, currentPrincipal, noInterest, onSaved, onCancel }) {
  const nextId = useRef(1);
  const makeRow = (row) => ({ payment_date: '', payment_type: 'principal', amount: '', notes: '', ...row, id: nextId.current++ });

  const [pasted, setPasted] = useState('');
  const [rows, setRows] = useState(() => [makeRow()]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const entries = rows.filter((row) => !isBlank(row));
  const missingDates = entries.filter((row) => !row.payment_date).length;

  let balance = toPaise(currentPrincipal);
  const balances = rows.map((row) => {
    if (row.payment_type === 'principal') balance -= toPaise(row.amount);
    if (row.payment_type === 'topup') balance += toPaise(row.amount);
    return balance;
  });

  const setRow = (id, key, value) => setRows((list) => list.map((row) => (row.id === id ? { ...row, [key]: value } : row)));

  const handleReadTable = () => {
    setError('');
    const { rows: parsed, skipped } = parsePastedPayments(pasted);
    if (!parsed.length) {
      setMessage('');
      setError('No amounts found. Copy the table rows themselves, with the amount after the description.');
      return;
    }
    const added = parsed.map(makeRow);
    setRows((list) => [...list.filter((row) => !isBlank(row)), ...added]);
    setPasted('');
    setMessage(`${parsed.length} row${parsed.length === 1 ? '' : 's'} added${skipped ? `, ${skipped} without a payment skipped` : ''}.`);
  };

  const handleFillDates = () => setRows((list) => {
    let previous = '';
    return list.map((row) => {
      if (row.payment_date) previous = row.payment_date;
      return row.payment_date || isBlank(row) ? row : { ...row, payment_date: previous };
    });
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!entries.length) { setError('Add at least one entry.'); return; }
    setSaving(true);
    try {
      const res = await fetch(`/api/debts/${debtId}/payments/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payments: entries.map(({ id, ...row }) => row) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not record the entries.');
      toast(`${data.count} entr${data.count === 1 ? 'y' : 'ies'} recorded!`);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="card card-pad space-y-4 animate-pop-in">
      <div>
        <h2 className="section-title">Add many entries</h2>
        <p className="section-sub mt-0.5">Paste a table, check the rows, then save them together.</p>
      </div>

      <div>
        <label className="field-label" htmlFor="bulk-paste">Paste from a table <span className="text-ink-mute font-normal">(optional)</span></label>
        <textarea id="bulk-paste" rows={3} value={pasted} onChange={(e) => setPasted(e.target.value)}
          placeholder="Copy rows from GitHub, Excel or Google Sheets: date, description, amount, balance"
          className="field-input font-mono text-xs" />
        <button type="button" onClick={handleReadTable} disabled={!pasted.trim()} className="btn-ghost btn-sm mt-2">Read table</button>
        {message && <p className="field-hint" role="status">{message}</p>}
      </div>

      {missingDates > 0 && (
        <div className="rounded-xl border border-edge bg-paper-raised p-3 flex gap-2.5 text-ink-soft">
          <Icon name="calendar" size={16} className="mt-0.5 shrink-0" />
          <div>
            <p className="text-xs">{missingDates} row{missingDates === 1 ? ' has' : 's have'} no date. You can save {missingDates === 1 ? 'it' : 'them'} without one{noInterest ? '.' : '; for interest, an undated entry counts from today.'}</p>
            <button type="button" onClick={handleFillDates} className="link-action mt-1">Fill blank dates from above</button>
          </div>
        </div>
      )}

      <ul className="space-y-2.5">
        {rows.map((row, index) => {
          const required = !isBlank(row);
          return (
            <li key={row.id} className="grid grid-cols-2 lg:grid-cols-[9.5rem,11rem,8rem,1fr,7.5rem,2rem] gap-2 items-center rounded-xl border border-edge bg-paper-raised p-2.5">
              <input type="date" aria-label={`Row ${index + 1} date (optional)`} value={row.payment_date}
                onChange={(e) => setRow(row.id, 'payment_date', e.target.value)}
                className="field-input" />
              <select aria-label={`Row ${index + 1} type`} value={row.payment_type}
                onChange={(e) => setRow(row.id, 'payment_type', e.target.value)} className="field-input">
                {TYPE_OPTIONS.filter((type) => !(noInterest && type.value === 'interest')).map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
              </select>
              <input type="number" inputMode="decimal" min="0.01" step="0.01" placeholder="Amount" aria-label={`Row ${index + 1} amount`}
                value={row.amount} required={required} onChange={(e) => setRow(row.id, 'amount', e.target.value)} className="field-input" />
              <input type="text" placeholder="Notes" aria-label={`Row ${index + 1} notes`} title={row.notes}
                value={row.notes} onChange={(e) => setRow(row.id, 'notes', e.target.value)} className="field-input" />
              <p className="text-xs text-ink-mute lg:text-right">
                Principal left <span className={`block font-semibold sensitive ${balances[index] < 0 ? 'text-danger' : 'text-ink'}`}>{rupees.format(balances[index] / 100)}</span>
              </p>
              <button type="button" onClick={() => setRows((list) => list.filter((item) => item.id !== row.id))}
                aria-label={`Remove row ${index + 1}`} title="Remove row"
                className="w-8 h-8 rounded-lg flex items-center justify-center justify-self-end text-ink-mute hover:text-danger hover:bg-danger/10 transition">
                <Icon name="x" size={14} />
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => setRows((list) => [...list, makeRow()])} className="btn-ghost btn-sm">
        <Icon name="plus" size={13} /> Add row
      </button>

      {balance < 0 && (
        <p className="text-xs text-danger flex items-center gap-1.5">
          <Icon name="alert" size={13} />Repayments are more than the current principal. Set the debt’s principal to the full amount borrowed first.
        </p>
      )}
      {error && <p role="alert" className="text-xs text-danger flex items-center gap-1.5"><Icon name="alert" size={13} />{error}</p>}

      <div className="flex gap-2.5 justify-end">
        <button type="button" onClick={onCancel} className="btn-ghost btn-md">Cancel</button>
        <button type="submit" disabled={saving || !entries.length || balance < 0} className="btn-primary btn-md min-w-[8rem]">
          {saving ? 'Saving…' : `Save ${entries.length || ''} entr${entries.length === 1 ? 'y' : 'ies'}`.replace('  ', ' ')}
        </button>
      </div>
    </form>
  );
}
