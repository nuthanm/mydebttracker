'use client';

import { useEffect, useMemo, useState } from 'react';

function formatEvent(value) {
  return String(value || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function SecurityActivityClient() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [total, setTotal] = useState(0);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
        if (query) params.set('q', query);
        if (status !== 'all') params.set('status', status);
        const res = await fetch(`/api/auth/security-events?${params.toString()}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load security activity.');
        setEvents(data.events || []);
        setTotal(Number(data.total || 0));
      } catch (err) {
        setError(err.message || 'Could not load security activity.');
      }
      setLoading(false);
    };
    load();
  }, [query, status, page]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(total / pageSize)), [total]);

  const applySearch = () => {
    setPage(1);
    setQuery(queryInput.trim());
  };

  const changeStatus = (value) => {
    setStatus(value);
    setPage(1);
  };

  return (
    <div className="px-4 md:px-8 py-5 md:py-8 max-w-6xl mx-auto w-full">
      <div className="mb-4">
        <h1 className="text-2xl md:text-[28px] font-semibold tracking-tight mb-1">Security activity</h1>
        <p className="text-sm text-ink-mute">Review sign-in and security actions on your account.</p>
      </div>

      <div className="card p-3 mb-4">
        <div className="grid md:grid-cols-[1fr_180px_120px] gap-3">
          <input
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') applySearch(); }}
            className="field-input"
            placeholder="Search event, IP, device, or metadata"
          />
          <select value={status} onChange={(e) => changeStatus(e.target.value)} className="field-input">
            <option value="all">All status</option>
            <option value="success">Success</option>
            <option value="failed">Failed</option>
          </select>
          <button onClick={applySearch} className="btn-primary btn-md">Search</button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table min-w-full !text-sm">
            <thead>
              <tr>
                <th className="!px-4">Time</th>
                <th className="!px-4">Event</th>
                <th className="!px-4">Status</th>
                <th className="!px-4">IP Address</th>
                <th className="!px-4">Device</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td className="px-4 py-4 text-ink-soft" colSpan={5}>Loading activity...</td>
                </tr>
              ) : error ? (
                <tr>
                  <td className="px-4 py-4 text-danger" colSpan={5}>{error}</td>
                </tr>
              ) : events.length === 0 ? (
                <tr>
                  <td className="px-4 py-4 text-ink-soft" colSpan={5}>No matching activity found.</td>
                </tr>
              ) : (
                events.map((event, index) => (
                  <tr key={`${event.created_at}-${index}`}>
                    <td className="px-4 py-3 text-xs text-ink-soft">{new Date(event.created_at).toLocaleString()}</td>
                    <td className="px-4 py-3">{formatEvent(event.event_type)}</td>
                    <td className="px-4 py-3">
                      <span className={`badge capitalize ${event.status === 'failed' ? 'bg-danger/10 text-danger' : 'bg-mint-50 text-mint-700'}`}>
                        {event.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-soft">{event.ip_address || '-'}</td>
                    <td className="px-4 py-3 text-xs text-ink-soft max-w-[280px] truncate" title={event.user_agent || ''}>{event.user_agent || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-edge px-4 py-3 flex items-center justify-between gap-3">
          <p className="text-xs text-ink-soft">Showing page {page} of {totalPages} ({total} records)</p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="btn-ghost btn-sm"
            >
              Previous
            </button>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="btn-ghost btn-sm"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
