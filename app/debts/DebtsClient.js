'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import Icon from '@/components/Icon';
import { toast } from '@/components/Toast';
import { inr, inrShort, inrInterest, rateLabel, fmtDate, fmtMonthYear, statusColor, statusLabel } from '@/lib/format';
import { getAccruedMonthsCount } from '@/lib/debtInterest';
import { buildSnapshotFilename, copyOrDownloadElementImage, TILE_SNAPSHOT_BG } from '@/lib/clipboardImage';

function instrumentTagLabel(value) {
  if (value === 'temp') return 'Temp';
  if (value === 'short_term') return 'Short term';
  if (value === 'long_term') return 'Long term';
  return value || '';
}

function priorityLabel(value) {
  if (value === 'all') return 'All priorities';
  if (value === 'none') return 'No priority';
  return `P${value}`;
}

export default function DebtsClient({
  user,
  readOnly = false,
  linkBase = '/debts',
  initialDebts = null,
  initialCategories = null,
  initialInstrumentTags = null,
  initialPriorities = null,
}) {
  const seeded = Array.isArray(initialDebts);
  const [debts, setDebts] = useState(seeded ? initialDebts : []);
  const [categories, setCategories] = useState(seeded && Array.isArray(initialCategories) ? initialCategories : []);
  const [instrumentTags, setInstrumentTags] = useState(seeded && Array.isArray(initialInstrumentTags) ? initialInstrumentTags : []);
  const [priorities, setPriorities] = useState(seeded && Array.isArray(initialPriorities) ? initialPriorities : []);
  const [loading, setLoading] = useState(!seeded && !readOnly);
  const [filter, setFilter] = useState('active'); // all | active | cleared
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [viewMode, setViewMode] = useState('list');
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkGroupPerson, setBulkGroupPerson] = useState('');
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkTag, setBulkTag] = useState('');
  const [bulkPriority, setBulkPriority] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);

  const loadDebts = useCallback(() => {
    if (readOnly) return;
    setLoading(true);
    fetch('/api/debts')
      .then(r => r.json())
      .then((data) => {
        setDebts(data.debts || []);
        setCategories(data.categories || []);
        setInstrumentTags(data.instrument_tags || []);
        setPriorities(data.priorities || []);
        setSelectedIds([]);
        setLoading(false);
      });
  }, [readOnly]);

  useEffect(() => {
    if (readOnly && !seeded && process.env.NODE_ENV !== 'production') {
      console.warn('DebtsClient: pass initialDebts when readOnly=true (view links have no auth for /api/debts).');
    }
  }, [readOnly, seeded]);

  useEffect(() => {
    if (seeded || readOnly) return undefined;
    loadDebts();
    return undefined;
  }, [seeded, readOnly, loadDebts]);

  const debtHref = (id) => (readOnly ? `${linkBase}/debts/${id}` : `/debts/${id}`);

  const alerts = useMemo(
    () => debts.filter((debt) => debt.status === 'active' && debt.urgency_status !== 'none'),
    [debts]
  );

  const filtered = debts
    .filter(d => filter === 'all' ? true : filter === 'active' ? d.status === 'active' : d.status === 'cleared')
    .filter(d => categoryFilter === 'all' ? true : d.category === categoryFilter)
    .filter(d => tagFilter === 'all' ? true : d.instrument_tag === tagFilter)
    .filter(d => {
      if (priorityFilter === 'all') return true;
      if (priorityFilter === 'none') return d.priority == null;
      return Number(d.priority) === Number(priorityFilter);
    })
    .filter(d => {
      const term = search.trim().toLowerCase();
      if (!term) return true;
      return [d.lender_name, d.group_person_name, d.notes, d.category, d.instrument_tag, instrumentTagLabel(d.instrument_tag)]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(term));
    });

  const groupedDebts = useMemo(() => {
    const groups = new Map();

    for (const debt of filtered) {
      const key = String(debt.group_person_name || '').trim();
      if (!key) continue;
      if (!groups.has(key)) {
        groups.set(key, {
          group_person_name: key,
          debts: [],
          total_principal: 0,
          total_current_principal: 0,
          total_unpaid_interest: 0,
          total_interest_paid: 0,
          total_monthly_interest: 0,
          total_owed: 0,
        });
      }

      const group = groups.get(key);
      const currentPrincipal = Number(debt.current_principal || 0);
      const unpaidInterest = Number(debt.unpaid_interest || 0);
      const interestPaid = Number(debt.total_interest_paid || 0);
      const monthlyInterest = Number(debt.current_monthly_interest || 0);

      group.debts.push(debt);
      group.total_principal += Number(debt.principal || 0);
      group.total_current_principal += currentPrincipal;
      group.total_unpaid_interest += unpaidInterest;
      group.total_interest_paid += interestPaid;
      group.total_monthly_interest += monthlyInterest;
      group.total_owed += currentPrincipal + unpaidInterest;
    }

    return Array.from(groups.values())
      .map((group) => ({
        ...group,
        debts: [...group.debts].sort((left, right) => Number(right.outstanding_total || 0) - Number(left.outstanding_total || 0)),
      }))
      .sort((left, right) => right.total_owed - left.total_owed);
  }, [filtered]);

  const ungroupedDebts = useMemo(
    () => filtered.filter((debt) => !String(debt.group_person_name || '').trim()),
    [filtered]
  );

  const allVisibleSelected = filtered.length > 0 && filtered.every((debt) => selectedIds.includes(debt.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((existing) => existing.filter((id) => !filtered.some((debt) => debt.id === id)));
      return;
    }
    setSelectedIds((existing) => {
      const merged = new Set(existing);
      filtered.forEach((debt) => merged.add(debt.id));
      return Array.from(merged);
    });
  };

  const toggleSelectDebt = (debtId) => {
    setSelectedIds((existing) => existing.includes(debtId)
      ? existing.filter((id) => id !== debtId)
      : [...existing, debtId]);
  };

  const handleBulkApply = async () => {
    if (readOnly) return;
    if (!selectedIds.length) {
      toast('Select at least one debt.', 'error');
      return;
    }
    if (bulkGroupPerson.trim() === '' && bulkCategory.trim() === '' && bulkTag === '' && bulkPriority === '') {
      toast('Choose a group, category, tag, or priority to update.', 'error');
      return;
    }

    setBulkSaving(true);
    try {
      const payload = {};
      if (bulkGroupPerson.trim() !== '') payload.group_person_name = bulkGroupPerson.trim();
      if (bulkCategory.trim() !== '') payload.category = bulkCategory.trim();
      if (bulkTag !== '') payload.instrument_tag = bulkTag === 'none' ? null : bulkTag;
      if (bulkPriority !== '') payload.priority = bulkPriority === 'none' ? null : Number(bulkPriority);

      const responses = await Promise.all(
        selectedIds.map((id) => fetch(`/api/debts/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }))
      );

      const failures = [];
      responses.forEach((response, index) => {
        if (!response.ok) {
          const failedId = selectedIds[index];
          const debtName = debts.find((debt) => debt.id === failedId)?.lender_name || failedId;
          failures.push({ name: debtName, status: response.status });
        }
      });
      const failed = failures.length;
      if (failed > 0) {
        console.error('Bulk debt update failed for:', failures);
        const failedLabel = failures.slice(0, 2).map((entry) => `${entry.name} (${entry.status})`).join(', ');
        toast(`Updated ${selectedIds.length - failed}/${selectedIds.length} debts.`, failed === selectedIds.length ? 'error' : 'info');
        toast(`Failed: ${failedLabel}${failed > 2 ? ` +${failed - 2} more` : ''}`, 'error');
      } else {
        toast(`Updated ${selectedIds.length} debts.`);
      }

      setBulkGroupPerson('');
      setBulkCategory('');
      setBulkTag('');
      setBulkPriority('');
      loadDebts();
    } catch (err) {
      toast('Could not apply bulk update.', 'error');
    } finally {
      setBulkSaving(false);
    }
  };

  const handleCopyDebtsList = async () => {
    const element = document.querySelector('[data-copy-tile="debts-list"]');
    if (!element) {
      toast('Could not find section to copy.', 'error');
      return;
    }

    try {
      const result = await copyOrDownloadElementImage(
        element,
        buildSnapshotFilename('debts-list', 'section'),
        { padding: 14, backgroundColor: TILE_SNAPSHOT_BG }
      );
      if (result === 'copied') toast('Section copied as image. Paste anywhere.');
      else toast('Clipboard unavailable. Section image downloaded.', 'info');
    } catch (finalErr) {
      toast('Could not copy section image.', 'error');
    }
  };

  const totalVisibleOwed = filtered.reduce((sum, d) => sum + Number(d.outstanding_total || 0), 0);
  const clearBulk = () => {
    setSelectedIds([]);
    setBulkGroupPerson('');
    setBulkCategory('');
    setBulkTag('');
    setBulkPriority('');
  };

  const content = (
      <div className="px-4 md:px-8 py-5 md:py-8 max-w-5xl mx-auto w-full space-y-5">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-2xl md:text-[28px] font-semibold tracking-tight">All debts</h1>
            <p className="text-sm text-ink-mute mt-1">
              {loading ? 'Loading…' : <>{filtered.length} shown · <span className="sensitive">{inr(totalVisibleOwed)}</span> owed</>}
            </p>
          </div>
          {!readOnly && (
            <Link href="/debts/new" className="btn-primary btn-md">
              <Icon name="plus" size={15} strokeWidth={2.2} /> Add debt
            </Link>
          )}
        </div>

        {alerts.length > 0 && (
          <div className="space-y-2">
            {alerts.slice(0, 3).map((debt) => (
              <Link
                key={debt.id}
                href={debtHref(debt.id)}
                className={`callout ${debt.urgency_status === 'overdue' ? 'callout-danger' : 'callout-warn'} hover:brightness-[0.98] transition`}
              >
                <Icon name={debt.urgency_status === 'overdue' ? 'alert' : 'clock'} size={17} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{debt.lender_name}</p>
                  <p className="text-xs mt-0.5 opacity-90">{debt.urgency_message} · target {fmtDate(debt.target_date)}</p>
                </div>
                <Icon name="chevron-right" size={16} className="self-center shrink-0 opacity-60" />
              </Link>
            ))}
          </div>
        )}

        {/* ── Toolbar ── */}
        <section className="card p-3 space-y-3" aria-label="Search and filters">
          <div className="grid md:grid-cols-[1fr,auto,auto,auto] gap-2">
            <div className="search-field">
              <Icon name="search" size={16} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search lender, person, notes or category"
                aria-label="Search debts"
                className="field-input"
              />
            </div>
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Category" className="field-input md:w-44">
              <option value="all">All categories</option>
              {categories.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
            <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} aria-label="Tag" className="field-input md:w-36">
              <option value="all">All tags</option>
              {instrumentTags.map((tag) => (
                <option key={tag} value={tag}>{instrumentTagLabel(tag)}</option>
              ))}
            </select>
            <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} aria-label="Priority" className="field-input md:w-36">
              <option value="all">All priorities</option>
              <option value="none">No priority</option>
              {priorities.map((priority) => (
                <option key={priority} value={priority}>P{priority}</option>
              ))}
            </select>
          </div>
          <div className="flex gap-2 flex-wrap items-center justify-between">
            <div className="seg" role="group" aria-label="Status">
              {['active', 'cleared', 'all'].map(f => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>
              ))}
            </div>
            <div className="flex gap-2 items-center">
              <div className="seg" role="group" aria-label="Layout">
                <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')} title="List view"><Icon name="rows" size={14} /><span className="hidden sm:inline">List</span></button>
                <button type="button" aria-pressed={viewMode === 'tile'} onClick={() => setViewMode('tile')} title="Tile view"><Icon name="grid" size={14} /><span className="hidden sm:inline">Tiles</span></button>
              </div>
              {!readOnly && (
                <button type="button" onClick={handleCopyDebtsList} className="snapshot-action rounded-lg px-2.5 py-1.5 text-xs font-medium" title="Copy debts list as image">
                  <Icon name="copy" size={13} /> <span className="hidden sm:inline">Copy image</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* ── Bulk edit (only while something is selected) ── */}
        {!readOnly && selectedIds.length > 0 && (
          <section className="sticky top-16 md:top-4 z-10 card p-3 shadow-lift border-mint-600/30 animate-pop-in" aria-label="Bulk update">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <p className="text-sm font-semibold" aria-live="polite">
                {selectedIds.length} selected <span className="text-ink-mute font-normal">· {priorityLabel(priorityFilter)}</span>
              </p>
              <button type="button" onClick={clearBulk} className="text-xs font-medium text-ink-mute hover:text-ink inline-flex items-center gap-1">
                <Icon name="x" size={13} /> Clear
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr,1fr,9rem,9rem,auto]">
              <input type="text" value={bulkGroupPerson} onChange={(e) => setBulkGroupPerson(e.target.value)} placeholder="Set group person" aria-label="Bulk group person" className="field-input" />
              <input type="text" value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} placeholder="Set category" aria-label="Bulk category" className="field-input" />
              <select value={bulkTag} onChange={(e) => setBulkTag(e.target.value)} aria-label="Bulk tag" className="field-input">
                <option value="">Tag: keep</option>
                <option value="none">Clear tag</option>
                <option value="temp">Temp</option>
                <option value="short_term">Short term</option>
                <option value="long_term">Long term</option>
              </select>
              <select value={bulkPriority} onChange={(e) => setBulkPriority(e.target.value)} aria-label="Bulk priority" className="field-input">
                <option value="">Priority: keep</option>
                <option value="none">Clear priority</option>
                {[1,2,3,4,5,6,7,8,9,10].map((value) => (
                  <option key={value} value={value}>P{value}</option>
                ))}
              </select>
              <button onClick={handleBulkApply} disabled={bulkSaving} className="btn-primary btn-md">
                {bulkSaving ? 'Applying…' : 'Apply'}
              </button>
            </div>
          </section>
        )}

        {loading && (
          <div className="space-y-3" aria-busy="true">
            {[1,2,3].map(i => <div key={i} className="skeleton h-28 rounded-2xl" />)}
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="card py-16 px-4 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-paper-tint text-ink-mute flex items-center justify-center mb-3">
              <Icon name="search" size={20} />
            </div>
            <p className="font-semibold">No debts found</p>
            <p className="text-sm text-ink-mute mt-1">Try a different search or filter.</p>
            {!readOnly && (
              <Link href="/debts/new" className="btn-primary btn-md mt-5">
                <Icon name="plus" size={15} strokeWidth={2.2} /> Add a debt
              </Link>
            )}
          </div>
        )}

        {!loading && filtered.length > 0 && !readOnly && (
          <label className="flex items-center gap-2 text-xs text-ink-soft px-1 cursor-pointer select-none w-fit">
            <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAllVisible} />
            Select all {filtered.length} shown
          </label>
        )}

        {!loading && groupedDebts.length > 0 && (
          <section className="space-y-3">
            <h2 className="eyebrow px-1">Grouped by person</h2>
            {groupedDebts.map((group) => (
              <div key={group.group_person_name} className="card overflow-hidden">
                <div className="flex items-start justify-between gap-3 flex-wrap p-4 bg-paper-raised border-b border-edge">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0"><Icon name="users" size={17} /></span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{group.group_person_name}</p>
                      <p className="text-xs text-ink-mute">{group.debts.length} debt{group.debts.length !== 1 ? 's' : ''} · <span className="sensitive">{group.debts.every((debt) => debt.no_interest) ? 'NA' : `${inr(group.total_monthly_interest)}/mo`}</span> interest</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-ink-mute">Group total owed</p>
                    <p className="text-lg font-semibold tracking-tight sensitive">{inr(group.total_owed)}</p>
                  </div>
                </div>

                <div className="px-4 py-2.5 text-[11px] text-ink-mute flex flex-wrap gap-x-5 gap-y-1 border-b border-edge">
                  <span>Borrowed <span className="text-ink font-semibold sensitive">{inr(group.total_principal)}</span></span>
                  <span>Principal <span className="text-ink font-semibold sensitive">{inr(group.total_current_principal)}</span></span>
                  <span>Interest paid <span className="text-sky-600 font-semibold sensitive">{inrInterest({ no_interest: group.debts.every((debt) => debt.no_interest) }, group.total_interest_paid)}</span></span>
                  <span>Unpaid interest <span className="text-danger font-semibold sensitive">{inrInterest({ no_interest: group.debts.every((debt) => debt.no_interest) }, group.total_unpaid_interest)}</span></span>
                </div>

                <ul className="divide-y divide-edge">
                  {group.debts.map((debt) => {
                    const interestMonths = getAccruedMonthsCount(debt.interest_start_month, debt.interest_to_month);
                    return (
                      <li key={debt.id} className="flex items-center gap-3 px-4 hover:bg-paper-raised transition-colors">
                        {!readOnly && (
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(debt.id)}
                            onChange={() => toggleSelectDebt(debt.id)}
                            aria-label={`Select ${debt.lender_name}`}
                          />
                        )}
                        <Link href={debtHref(debt.id)} className="flex-1 min-w-0 flex items-start justify-between gap-3 py-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{debt.lender_name}</p>
                            <p className="text-[11px] text-ink-mute mt-0.5 truncate">
                              {rateLabel(debt)} · <span className="sensitive">{inr(debt.principal)}</span> · from {fmtMonthYear(debt.start_date)}
                              {!debt.no_interest && debt.interest_start_month && debt.interest_to_month ? ` · ${interestMonths} mo accrued` : ''}
                            </p>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <p className="text-sm font-semibold sensitive">{inr(debt.outstanding_total)}</p>
                            <p className="text-[10.5px] text-sky-600"><span className="sensitive">{inrInterest(debt, debt.total_interest_paid, inrShort)}</span> int. paid</p>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        )}

        {!loading && ungroupedDebts.length > 0 && (
          <section className="space-y-3">
            {groupedDebts.length > 0 && <h2 className="eyebrow px-1">Individual debts</h2>}
            <div data-copy-tile="debts-list" className={viewMode === 'tile' ? 'grid sm:grid-cols-2 gap-3' : 'space-y-3'}>
              {ungroupedDebts.map(d => {
                const unpaidInterest = Number(d.unpaid_interest || 0);
                const totalOwed = Number(d.outstanding_total || Number(d.current_principal || 0) + unpaidInterest);
                const interestMonths = getAccruedMonthsCount(d.interest_start_month, d.interest_to_month);
                const selected = selectedIds.includes(d.id);

                return (
                  <div key={d.id} className={`card card-link relative flex flex-col ${selected ? 'ring-2 ring-mint-600/40 border-mint-600/40' : ''}`}>
                    {!readOnly && (
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleSelectDebt(d.id)}
                        aria-label={`Select ${d.lender_name}`}
                        className="absolute left-4 top-[1.15rem] z-10"
                      />
                    )}
                    <Link href={debtHref(d.id)} className={`block flex-1 p-4 ${readOnly ? '' : 'pl-11'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-[15px] truncate">{d.lender_name}</p>
                            <span className={`badge ${statusColor(d.status)}`}>{statusLabel(d.status)}</span>
                          </div>
                          <p className="text-xs text-ink-mute mt-1">
                            {rateLabel(d)} · since {fmtDate(d.start_date)}
                            {d.target_date ? ` · target ${fmtDate(d.target_date)}` : ''}
                          </p>
                          <div className="flex items-center gap-1.5 flex-wrap mt-2">
                            {d.category && <span className="badge bg-sky-50 text-sky-700">{d.category}</span>}
                            {d.instrument_tag && <span className="badge bg-honey-50 text-honey-700">{instrumentTagLabel(d.instrument_tag)}</span>}
                            {d.priority != null && <span className="badge bg-plum-50 text-plum-700">P{d.priority}</span>}
                            {d.group_person_name && <span className="badge bg-teal-50 text-teal-700">{d.group_person_name}</span>}
                          </div>
                          {d.urgency_status !== 'none' && (
                            <p className={`text-[11px] mt-2 font-semibold inline-flex items-center gap-1 ${d.urgency_status === 'overdue' ? 'text-danger' : 'text-honey-700'}`}>
                              <Icon name={d.urgency_status === 'overdue' ? 'alert' : 'clock'} size={12} />
                              {d.urgency_message}
                            </p>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-lg font-semibold tracking-tight sensitive">{inrShort(totalOwed)}</p>
                          <p className={`text-[11px] font-medium sensitive ${d.no_interest ? 'text-ink-mute' : 'text-danger'}`}>{d.no_interest ? 'Interest NA' : `${inrShort(d.current_monthly_interest)}/mo`}</p>
                        </div>
                      </div>

                      <div className="mt-3 pt-3 border-t border-edge grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 text-[11px]">
                        <div>
                          <p className="text-ink-mute">Paid</p>
                          <p className="font-semibold text-mint-600 sensitive">{inr(d.total_paid)}</p>
                        </div>
                        <div>
                          <p className="text-ink-mute">Interest paid</p>
                          <p className="font-semibold text-sky-600 sensitive">{inrInterest(d, d.total_interest_paid)}</p>
                        </div>
                        <div title={unpaidInterest > 0 && d.interest_start_month && d.interest_to_month ? `${fmtMonthYear(d.interest_start_month)} – ${fmtMonthYear(d.interest_to_month)} · ${interestMonths} mo` : undefined}>
                          <p className="text-ink-mute">Unpaid interest</p>
                          <p className={`font-semibold sensitive ${unpaidInterest > 0 ? 'text-danger' : ''}`}>{inrInterest(d, unpaidInterest)}</p>
                        </div>
                        <div>
                          <p className="text-ink-mute">This month{Number(d.current_month_days || 0) > 0 ? ` (${d.current_month_elapsed_days || 0}/${d.current_month_days}d)` : ''}</p>
                          <p className="font-semibold text-honey-700 sensitive">{inrInterest(d, d.current_month_accrued_interest)}</p>
                        </div>
                      </div>
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
  );

  if (readOnly) return content;
  return <Shell user={user}>{content}</Shell>;
}
