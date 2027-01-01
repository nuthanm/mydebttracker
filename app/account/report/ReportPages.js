import { useMemo } from 'react';
import { BrandMark } from '@/components/Icon';
import { simulatePayoff } from '@/lib/debtReport';
import { fmtDate, inr, inrInterest, inrShort } from '@/lib/format';
import {
  Bars, Card, C_INTEREST, C_PRINCIPAL, fmtRate, Key, LineChart, MonthColumns, monthName, percent, Split, tableMoney, Tile,
} from './ReportParts';

/* Row limits keep every section inside its A4 page however many debts there are.
   The last page always lists every active debt. */
const MAX_BARS = 10;
const MAX_GROUPS = 8;
const MAX_ALERTS = 5;
const ROWS_PER_PAGE = 16;
const ROWS_WITH_NOTES = 11;
const FEW_DEBTS = 2;

const total = (list, pick) => list.reduce((sum, item) => sum + pick(item), 0);
const sortBy = (list, pick) => [...list].sort((a, b) => pick(b) - pick(a));
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const lifetimeInterest = (debt) => debt.interestPaid + debt.interestDue + debt.futureInterest;

const More = ({ n, children }) => (n > 0 ? <p className="cs more">+ {n} more {children}</p> : null);

function MoneySplit({ report }) {
  return (
    <Split parts={[
      { label: 'Principal', kind: 'k3', value: report.principalPaid, text: inrShort(report.principalPaid) },
      { label: 'Interest', kind: 'k4', value: report.interestPaid, text: inrShort(report.interestPaid) },
      { label: 'Full clearance (not split)', kind: 'k5', value: report.clearancePaid, text: inrShort(report.clearancePaid) },
    ]} />
  );
}

/* ── 1. Summary ── */
function summaryPage(r) {
  if (!(r.outstanding > 0)) {
    const debts = r.cleared.length + r.active.length;
    return {
      title: `You owe nothing: ${debts === 1 ? 'your only debt is' : debts === 2 ? 'both debts are' : `all ${debts} debts are`} repaid`,
      lead: `You have paid ${inr(r.totalPaidEver)} in total.`,
      body: (
        <>
          <div className="tiles">
            <Tile label="Total outstanding" value={inr(0)}>No principal or unpaid interest left</Tile>
            <Tile label="Total borrowed" value={inrShort(total(r.cleared, (d) => d.borrowed) + r.borrowed)}>Across all your debts</Tile>
            <Tile label="Total paid" value={inrShort(r.totalPaidEver)}>Everything you have recorded</Tile>
          </div>
          <PrincipalChart report={r} />
          <ClearedCard cleared={r.cleared} limit={8} />
          {r.active.length > 0 && (
            <Card title="Repaid, but still marked active" note="Record a full clearance in the app to mark these as cleared">
              <div className="cl">{r.active.slice(0, 4).map((d) => <p key={d.id}><b>{d.name}</b> {inrShort(d.borrowed)} borrowed</p>)}</div>
              <More n={r.active.length - 4}>debts</More>
            </Card>
          )}
        </>
      ),
    };
  }

  const overdue = r.active.filter((d) => d.urgency === 'overdue' && d.plan !== 'done');
  const short = r.active.filter((d) => d.plan === 'short');
  const urgent = new Set([...overdue, ...short].map((d) => d.id)).size;
  const highest = sortBy(r.active.filter((d) => d.principal > 0), (d) => d.rate)[0];
  const alerts = [
    ...overdue.map((d) => ['bad', '!', 'Overdue', d, `${inrShort(d.outstanding)} was due ${fmtDate(d.targetDate)} (${d.urgencyMessage}).`]),
    ...r.active.filter((d) => d.urgency === 'upcoming' && d.plan !== 'done').map((d) => ['warn', '◷', 'Due soon', d, `${inrShort(d.outstanding)} is due ${fmtDate(d.targetDate)} (${d.urgencyMessage.toLowerCase()}).`]),
    ...short.map((d) => ['bad', '!', 'Never clears', d, d.emi < d.monthlyInterest
      ? `The ${inr(d.emi)} EMI is less than the ${inr(d.monthlyInterest)} monthly interest, so ${inr(d.monthlyInterest - d.emi)} is added to what you owe each month.`
      : `The ${inr(d.emi)} EMI only covers the monthly interest, so the principal never goes down.`]),
  ];
  const shown = alerts.slice(0, highest?.rate > 0 && r.active.length > 1 ? MAX_ALERTS - 1 : MAX_ALERTS);
  if (highest?.rate > 0 && r.active.length > 1) {
    shown.push(['info', '%', 'Highest rate', highest, `${fmtRate(highest.rate)} a month on ${inrShort(highest.principal)}. Your average is ${fmtRate(Number(r.averageRate.toFixed(2)))}.`]);
  }
  const hidden = alerts.length + (highest?.rate > 0 && r.active.length > 1 ? 1 : 0) - shown.length;
  const interestPart = total(r.active, (d) => Math.min(d.monthly, d.monthlyInterest));
  const undatedText = `${count(r.undated.length, 'debt')} ${r.undated.length === 1 ? 'has' : 'have'} no workable plan.`;
  const amount = inr(r.outstanding);

  return {
    title: urgent
      ? `You owe ${inrShort(r.outstanding)}, and ${count(urgent, 'debt')} ${urgent === 1 ? 'needs' : 'need'} action now`
      : `You owe ${inrShort(r.outstanding)} ${r.active.length === 1 ? 'on one debt' : `across ${r.active.length} debts`}`,
    lead: `${count(r.active.length, 'active debt')}. ${r.cleared.length ? `${r.cleared.length} more ${r.cleared.length === 1 ? 'is' : 'are'} already cleared and not counted in these totals.` : 'Totals include principal and unpaid interest.'}`,
    body: (
      <>
        <div className="hero">
          <div>
            <p className="eb">Total outstanding</p>
            <p className={amount.length > 14 ? 'big big-long' : 'big'}>{amount}</p>
            <p className="cs">{inr(r.principal)} principal + {inr(r.unpaidInterest)} unpaid interest</p>
          </div>
          <div>
            <p><b>{percent(r.repaid, r.borrowed)}%</b> of the borrowed principal is repaid</p>
            <div className="track"><b style={{ width: `${Math.min(100, (r.repaid / (r.borrowed || 1)) * 100)}%` }} /></div>
            <p className="cs">{inrShort(r.repaid)} repaid of {inrShort(r.borrowed)} borrowed</p>
          </div>
        </div>
        <div className="tiles">
          <Tile label="Total borrowed" value={inrShort(r.borrowed)}>On active debts, including top-ups</Tile>
          <Tile label="Paid so far" value={inrShort(r.paid)}>
            {inrShort(r.principalPaid)} principal, {inrShort(r.interestPaid)} interest{r.clearancePaid > 0 && `, ${inrShort(r.clearancePaid)} full clearance`}
          </Tile>
          <Tile label="Average interest rate" value={<>{fmtRate(Number(r.averageRate.toFixed(2)))} <em>a month</em></>}>Weighted by principal left</Tile>
          <Tile label="Monthly outgo" value={inr(r.monthlyOutgo)}>
            {r.monthlyOutgo - r.emiTotal >= 0.5 ? `${inr(r.emiTotal)} EMIs + ${inr(r.monthlyOutgo - r.emiTotal)} interest on debts with no EMI` : 'EMIs you have set'}
          </Tile>
          <Tile label="Expected debt-free date" value={r.undated.length || !r.lastFinish ? 'Not known yet' : monthName(r.lastFinish)}>
            {r.undated.length
              ? `${r.dated.length ? `${r.dated.length} of ${r.dated.length + r.undated.length} debts clear by ${monthName(r.lastFinish)}. ` : ''}${undatedText}`
              : 'If every payment is made as planned'}
          </Tile>
          <Tile label="Interest this month" value={inr(r.interestThisMonth)}>Charged on principal left</Tile>
        </div>
        {r.monthlyOutgo > 0 && (
          <Card title="What your monthly outgo does" note={`Of the ${inr(r.monthlyOutgo)} you pay each month at today’s balances`}>
            <Split parts={[
              { label: 'Reduces principal', kind: 'k3', value: r.monthlyOutgo - interestPart, text: inr(r.monthlyOutgo - interestPart) },
              { label: 'Interest', kind: 'k4', value: interestPart, text: inr(interestPart) },
            ]} />
          </Card>
        )}
        <h2>What needs attention</h2>
        {shown.length === 0 && <p className="note">Nothing is overdue or due in the next 14 days.</p>}
        <div className="att">
          {shown.map(([tone, mark, label, debt, text]) => (
            <div key={`${label}-${debt.id}`} className={tone}>
              <span aria-hidden="true">{mark}</span>
              <p className="at">{label}</p>
              <p className="ab"><b>{debt.name}</b>{text}</p>
            </div>
          ))}
        </div>
        <More n={hidden}>overdue, due soon or never clearing. See the full table.</More>
      </>
    ),
  };
}

/* ── 2. What I owe ── */
function owedPage(r) {
  const groupRows = (all, limit) => {
    const groups = all.filter((g) => g.value > 0);
    const top = groups.length > limit ? groups.slice(0, limit - 1) : groups;
    const rest = groups.slice(top.length);
    const rows = top.map((g) => ({ name: g.name, sub: g.count > 1 ? `${g.count} debts` : '', value: g.value }));
    if (rest.length) rows.push({ name: `${rest.length} others`, value: total(rest, (g) => g.value) });
    return rows.map((row) => ({ ...row, text: inrShort(row.value), note: `${percent(row.value, r.outstanding)}%` }));
  };
  const owing = r.active.filter((d) => d.outstanding > 0);
  const top = owing.slice(0, owing.length > 3 ? 3 : 1);
  const share = percent(total(top, (d) => d.outstanding), r.outstanding);
  const rates = sortBy(owing, (d) => d.rate);
  const maxRate = rates[0].rate;
  let title = `Three debts make up ${share}% of what you owe`;
  if (owing.length === 1) title = 'One debt makes up everything you owe';
  else if (owing.length <= 3) title = `Your largest debt is ${share}% of what you owe`;
  return {
    title,
    lead: `${top.map((d) => d.name).join(', ')}. Amounts include unpaid interest.`,
    body: (
      <>
        <div className="two">
          <Card title="By debt type" note="The category you gave each debt"><Bars rows={groupRows(r.byCategory, MAX_GROUPS)} label={132} value={92} /></Card>
          <Card title="By person" note="The group or person on each debt"><Bars rows={groupRows(r.byPerson, MAX_GROUPS)} label={132} value={92} /></Card>
        </div>
        <Card title="By lender" note="Largest first"><Bars rows={groupRows(r.byLender, MAX_BARS)} /></Card>
        <Card
          title={rates.length > MAX_BARS ? `The ${MAX_BARS} highest interest rates` : 'Interest rate on each debt'}
          note={`Monthly rate on the reducing balance.${maxRate > 0 && rates.length > 1 ? ` The dashed line is your ${fmtRate(Number(r.averageRate.toFixed(2)))} average.` : ''}`}
        >
          <div className="ratew">
            <Bars
              rows={rates.slice(0, MAX_BARS).map((d) => ({ name: d.name, value: d.rate, text: d.rate > 0 ? fmtRate(d.rate) : 'No interest', note: d.rate > 0 ? '/mo' : '' }))}
              color={C_INTEREST}
            />
            {maxRate > 0 && rates.length > 1 && <div className="avgw"><s style={{ left: `${(r.averageRate / maxRate) * 100}%` }} /></div>}
          </div>
        </Card>
      </>
    ),
  };
}

/* ── 3. Payoff progress ── */
function ClearedCard({ cleared, limit }) {
  if (!cleared.length) return null;
  return (
    <Card title="Already cleared">
      <div className="cl">
        {cleared.slice(0, limit).map((d) => <p key={d.id}>✓ <b>{d.name}</b> {inrShort(d.borrowed)} borrowed{d.date ? `, cleared ${monthName(d.date)}` : ''}</p>)}
      </div>
      <More n={cleared.length - limit}>cleared debts</More>
    </Card>
  );
}

const PLAN_TEXT = {
  done: 'principal repaid', short: 'EMI too small', long: 'over 30 years', overdue: 'past target date', none: 'no end date set',
};

function PrincipalChart({ report: r }) {
  const values = r.history.map((point) => point.value);
  const peak = Math.max(...values, 0);
  const peakIndex = values.indexOf(peak);
  const today = values.length - 1;
  const down = peak - r.principal;
  const end = r.projection.at(-1);
  const notes = ({ x, y, top, bottom, left, right }) => {
    const now = x(today);
    const flip = now > right - 110;
    const px = x(peakIndex);
    const showPeak = down > 0.5 && now - px > (flip ? 230 : 40);
    const peakLeft = px - left > 110;
    const below = end && y(end.value) + 17 < bottom;
    // A lump sum in the last month makes the line drop steeply through the usual label spot.
    const before = r.projection.at(-2)?.value ?? r.principal;
    const steep = end && !below && before - end.value > peak * 0.15;
    const endX = steep ? x(today + r.projection.length - 1) - 6 : right;
    const endY = below ? y(end.value) + 17 : y(end?.value ?? 0) - (steep ? 8 : 26);
    return (
      <>
        <line x1={now} x2={now} y1={top - 6} y2={bottom} stroke="#67736D" />
        <text x={now + (flip ? -6 : 6)} y={top - 8} textAnchor={flip ? 'end' : 'start'} className="nl">Today {inrShort(r.principal)}</text>
        {down > 0.5 && <circle cx={px} cy={y(peak)} r="4" fill={C_PRINCIPAL} stroke="#fff" strokeWidth="2" />}
        {showPeak && <text x={px + (peakLeft ? -8 : 8)} y={y(peak) - 6} textAnchor={peakLeft ? 'end' : 'start'} className="nl">Peak {inrShort(peak)}</text>}
        {end && !flip && <text x={endX} y={endY} textAnchor="end" className="nl">{end.value > 0.5 ? `${inrShort(end.value)} left` : 'All repaid'}</text>}
      </>
    );
  };
  return (
    <Card title="Principal left over time" note="All debts, including cleared ones. Unpaid interest is not in this chart.">
      {values.length + r.projection.length > 1 ? (
        <>
          <Key items={[['k1', 'Recorded'], ...(end ? [['k2', 'Projected from your EMIs and target dates']] : [])]} />
          <LineChart
            height={270}
            first={r.history[0].month}
            label="Principal left over time"
            series={[
              { from: 0, values, color: C_PRINCIPAL, fill: '#E8F1FB' },
              ...(end ? [{ from: today, values: [r.principal, ...r.projection.map((p) => p.value)], color: C_PRINCIPAL, dash: '5 4', fill: '#F7F9FC' }] : []),
            ]}
            notes={notes}
          />
        </>
      ) : <p className="note">The chart starts next month, once there is more than one month to show.</p>}
    </Card>
  );
}

function progressPage(r) {
  const values = r.history.map((point) => point.value);
  const peak = Math.max(...values, 0);
  const peakIndex = values.indexOf(peak);
  const down = peak - r.principal;
  const byShare = sortBy(r.active, (d) => d.repaid / (d.borrowed || 1));
  let title = `Principal is at its highest so far, ${inrShort(r.principal)}`;
  if (down > 0.5) title = r.principal > 0
    ? `Principal is down ${inrShort(down)} from its ${monthName(r.history[peakIndex].month)} peak`
    : `All principal is repaid, down from a ${inrShort(peak)} peak`;
  let lead = 'Only unpaid interest is left.';
  if (r.principal > 0) {
    if (!r.lastFinish) lead = 'No debt has a workable plan yet, so nothing can be projected.';
    else if (r.undated.length) lead = `On the current plan, ${inrShort(total(r.undated, (d) => d.principal))} is still left in ${monthName(r.lastFinish)}, because ${count(r.undated.length, 'debt')} ${r.undated.length === 1 ? 'has' : 'have'} no workable plan.`;
    else lead = `On the current plan, everything is repaid by ${monthName(r.lastFinish)}.`;
  }
  return {
    title,
    lead,
    body: (
      <>
        <PrincipalChart report={r} />
        {byShare.length > 0 && r.principal > 0 && (
          <Card title="Share of principal repaid on each debt" note="Principal repaid ÷ total borrowed. Interest payments do not count here.">
            <Bars
              max={100}
              value={212}
              rows={byShare.slice(0, MAX_BARS).map((d) => ({
                name: d.name,
                value: (d.repaid / (d.borrowed || 1)) * 100,
                text: `${percent(d.repaid, d.borrowed)}%`,
                note: `of ${inrShort(d.borrowed)} · ${d.finish ? `clears ${monthName(d.finish)}` : PLAN_TEXT[d.plan]}`,
              }))}
            />
            <More n={byShare.length - MAX_BARS}>in the full table</More>
          </Card>
        )}
        {r.principal > 0 && <ClearedCard cleared={r.cleared} limit={3} />}
      </>
    ),
  };
}

/* ── 4. Cost of interest ── */
function interestPage(r) {
  const still = r.interestDue + r.futureInterest;
  const openMonthly = total(r.undated, (d) => d.monthlyInterest);
  const costs = sortBy(r.active.filter((d) => lifetimeInterest(d) > 0.5 || d.monthlyInterest > 0), lifetimeInterest);
  const monthly = sortBy(r.active.filter((d) => d.interestThisMonth > 0), (d) => d.interestThisMonth);
  const top = monthly.slice(0, monthly.length > 3 ? 2 : 1);
  let title = 'Your debts cost you no interest';
  if (still > 0.5) title = `${inrShort(still)} of interest still to pay${openMonthly > 0 ? `, plus ${inr(openMonthly)} a month with no end date` : ''}`;
  else if (openMonthly > 0) title = `Interest costs ${inr(openMonthly)} a month with no end date`;
  else if (r.interestPaid > 0) title = 'No interest left to pay';
  return {
    title,
    lead: r.interestPaid > 0 ? `You have already paid ${inrShort(r.interestPaid)} in interest on your active debts.` : 'No interest payments are recorded on your active debts.',
    body: (
      <>
        <div className="tiles">
          <Tile label="Interest paid" value={inr(r.interestPaid)}>Recorded on active debts</Tile>
          <Tile label="Interest owed to date" value={inr(r.interestDue)}>Unpaid to the end of this month</Tile>
          <Tile label="Interest still to come" value={inr(r.futureInterest)}>
            {r.dated.length ? `Projected on ${count(r.dated.length, 'debt')} with an end date` : 'No debt has an end date, so this cannot be projected'}
          </Tile>
        </div>
        {r.paid > 0 && <Card title="Where your payments have gone" note={`Everything paid on active debts: ${inr(r.paid)}`}><MoneySplit report={r} /></Card>}
        {costs.length > 0 && (
          <Card title="Interest cost of each debt" note="Paid so far, owed now and still to come">
            <Key items={[['c1', 'Paid'], ['c2', 'Owed to date'], ['c3', 'Still to come (projected)']]} />
            <Bars
              value={155}
              rows={costs.slice(0, MAX_BARS).map((d) => ({
                name: d.name,
                value: lifetimeInterest(d),
                segments: [['c1', d.interestPaid], ['c2', d.interestDue], ['c3', d.futureInterest]],
                text: inrShort(lifetimeInterest(d)),
                note: d.finish || !(d.monthlyInterest > 0) ? '' : `+ ${inrShort(d.monthlyInterest)}/mo`,
              }))}
            />
            <More n={costs.length - MAX_BARS}>in the full table</More>
          </Card>
        )}
        {monthly.length > 0 && (
          <Card
            title={`This month’s interest: ${inr(r.interestThisMonth)}`}
            note={monthly.length > 1 ? `${top.map((d) => d.name).join(' and ')} ${top.length > 1 ? 'account' : 'accounts'} for ${percent(total(top, (d) => d.interestThisMonth), r.interestThisMonth)}% of it` : ''}
          >
            <Bars
              color={C_INTEREST}
              value={110}
              rows={monthly.slice(0, MAX_BARS).map((d) => ({ name: d.name, value: d.interestThisMonth, text: inr(d.interestThisMonth), note: `${percent(d.interestThisMonth, r.interestThisMonth)}%` }))}
            />
            <More n={monthly.length - MAX_BARS}>debts</More>
          </Card>
        )}
      </>
    ),
  };
}

/* ── 5. Payoff options ── */
function Saving({ label, value, format }) {
  return <><dt>{value < 0 ? `Extra ${label.toLowerCase()}` : `${label} saved`}</dt><dd>{value === null ? '–' : format(Math.abs(value))}</dd></>;
}

function optionsPage(r, extra, plans) {
  const { base, byRate, byBalance } = plans;
  const several = r.active.filter((d) => d.outstanding > 0 || d.interestDue > 0).length > 1;
  const options = [['No extra payment', 'Same monthly total as now', base]];
  options.push([several ? 'Highest rate first' : 'With the extra payment', `+ ${inr(extra)} a month`, byRate]);
  if (several) options.push(['Smallest balance first', `+ ${inr(extra)} a month`, byBalance]);
  const saved = (plan) => (base && plan ? { interest: base.interest - plan.interest, months: base.months - plan.months } : null);
  const best = saved(byRate);
  const gap = byRate && byBalance ? byBalance.interest - byRate.interest : 0;
  const how = (
    <p className="note">
      <b>How this comparison works.</b> It is an estimate. It assumes you keep paying your current {inr(r.monthlyOutgo)} a month until everything is cleared
      {several ? ', so when one debt ends its payment moves to the next. “No extra payment” moves it to the highest rate first' : ''}. Rates stay as they are now. It leaves out one-off target-date payments and includes debts that have no end date, so its interest and dates can differ from the other pages.
    </p>
  );
  if (!byRate) {
    return {
      title: `An extra ${inr(extra)} a month is not enough to clear your debts`,
      lead: `Even with ${inr(r.monthlyOutgo + extra)} a month in total, the debts are not cleared within 50 years.`,
      body: <>{how}<p className="note">Your interest is {inr(total(r.active, (d) => d.monthlyInterest))} a month. The monthly total has to be higher than that before the principal goes down.</p></>,
    };
  }
  let title = `An extra ${inr(extra)} a month clears everything by ${monthName(byRate.finish)}`;
  if (best) {
    const parts = [];
    if (best.interest >= 1) parts.push(inrShort(best.interest));
    if (best.months > 0) parts.push(count(best.months, 'month'));
    title = parts.length ? `An extra ${inr(extra)} a month saves ${several && best.interest >= 1 ? 'up to ' : ''}${parts.join(' and ')}` : `An extra ${inr(extra)} a month makes no real difference`;
  }
  let lead = base ? '' : 'Your current monthly total would never clear what you owe.';
  if (several && byBalance) {
    const compare = Math.abs(gap) < 1 ? 'Both orders cost the same interest.' : `${gap > 0 ? 'Highest rate first' : 'Smallest balance first'} costs ${inr(Math.abs(gap))} less interest than ${gap > 0 ? 'smallest balance first' : 'highest rate first'}.`;
    const finish = byRate.finish === byBalance.finish ? `Both finish in ${monthName(byRate.finish)}.` : `They finish in ${monthName(byRate.finish)} and ${monthName(byBalance.finish)}.`;
    lead = `${lead} ${compare} ${finish}`.trim();
  }
  const largestGap = several && byBalance ? Math.max(...byRate.balances.map((value, i) => Math.abs(value - (byBalance.balances[i] ?? 0)))) : 0;
  const showBalanceLine = largestGap > byRate.balances[0] * 0.05;
  const orders = [['Highest rate first: order cleared', byRate], ['Smallest balance first: order cleared', byBalance]];
  const lines = [
    ...(base ? [{ from: 0, values: base.balances, color: '#67736D', dash: '5 4' }] : []),
    { from: 0, values: byRate.balances, color: C_PRINCIPAL },
    ...(showBalanceLine ? [{ from: 0, values: byBalance.balances, color: C_INTEREST, dash: '2 3' }] : []),
  ];
  return {
    title,
    lead: lead || `Everything is cleared in ${monthName(byRate.finish)}.`,
    body: (
      <>
        <div className="opts" data-count={options.length}>
          {options.map(([name, note, plan], index) => (
            <Card key={name} title={name} note={note}>
              <strong>{plan ? monthName(plan.finish) : 'Never clears'}</strong>
              <p>{plan ? `${count(plan.months, 'month')} to debt-free` : 'Payments never reduce the principal'}</p>
              <dl>
                <dt>Interest to pay</dt><dd>{plan ? inr(plan.interest) : '–'}</dd>
                <Saving label="Interest" value={index && saved(plan) ? Math.round(saved(plan).interest) : null} format={inr} />
                <Saving label="Months" value={index && saved(plan) ? saved(plan).months : null} format={String} />
              </dl>
            </Card>
          ))}
        </div>
        <Card title="Total owed under each option">
          <Key items={[
            ...(base ? [['l0', 'No extra payment']] : []),
            ['l1', `${options[1][0]}, + ${inr(extra)} a month`],
            ...(showBalanceLine ? [['l2', `Smallest balance first, + ${inr(extra)} a month`]] : []),
          ]} />
          <LineChart height={200} first={r.currentMonth} series={lines} label="Total owed under each payoff option" />
          {several && !showBalanceLine && <p className="cs">Smallest balance first runs close to the highest-rate line, so it is left off to keep the chart readable.</p>}
        </Card>
        {several && (
          <div className="two">
            {orders.map(([name, plan]) => (
              <Card key={name} title={name}>
                <ol>{plan.cleared.slice(0, MAX_BARS).map((d, i) => <li key={i}><span>{d.name}</span><b>{monthName(d.month)}</b></li>)}</ol>
                <More n={plan.cleared.length - MAX_BARS}>by {monthName(plan.finish)}</More>
              </Card>
            ))}
          </div>
        )}
        {how}
      </>
    ),
  };
}

/* ── 6. Next 12 months ── */
function next12Page(r) {
  const rows = r.next12;
  const column = (key) => total(rows, (row) => row[key]);
  const money = tableMoney(column('total'));
  const heaviest = sortBy(rows, (row) => row.total)[0];
  const steady = rows.every((row) => Math.abs(row.total - heaviest.total) < 1);
  const finishing = r.dated.filter((d) => d.finish <= rows[11].month).sort((a, b) => a.finish.localeCompare(b.finish));
  const overdue = r.active.filter((d) => d.plan === 'overdue');
  const ending = finishing.length ? `; ${count(finishing.length, 'debt')} ${finishing.length === 1 ? 'finishes' : 'finish'} in 12 months` : '';
  let title = `${monthName(heaviest.month)} is the heaviest month at ${inrShort(heaviest.total)}${ending}`;
  if (heaviest.total < 0.5) title = 'No payments are planned for the next 12 months';
  else if (steady) title = `${inrShort(heaviest.total)} is due every month for the next 12 months`;
  const lead = [
    `${inrShort(column('total'))} falls due from ${monthName(rows[0].month)} to ${monthName(rows[11].month)}.`,
    r.dueThisMonth > 0 && `${inrShort(r.dueThisMonth)} more reaches its target date this month.`,
    overdue.length > 0 && `On top of that, ${inrShort(total(overdue, (d) => d.outstanding))} is already overdue.`,
  ].filter(Boolean).join(' ');
  return {
    title,
    lead,
    body: (
      <>
        {heaviest.total >= 0.5 && (
          <Card title="Payments due each month">
            <Key items={[['k3', 'EMIs', 'emi'], ['k4', 'Interest on debts with no EMI', 'interest'], ['k5', 'Full payment on target date', 'lump']].filter(([, , part]) => column(part) > 0)} />
            <MonthColumns rows={rows} />
          </Card>
        )}
        <div className="two w">
          <Card title="Month by month">
            <table>
              <thead><tr><th scope="col">Month</th><th scope="col">EMIs</th><th scope="col">Interest</th><th scope="col">Target date</th><th scope="col">Total</th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.month}><td>{monthName(row.month)}</td><td>{money(row.emi)}</td><td>{money(row.interest)}</td><td>{row.lump ? money(row.lump) : '–'}</td><td><b>{money(row.total)}</b></td></tr>
                ))}
              </tbody>
              <tfoot><tr><td>12 months</td><td>{money(column('emi'))}</td><td>{money(column('interest'))}</td><td>{money(column('lump'))}</td><td>{money(column('total'))}</td></tr></tfoot>
            </table>
          </Card>
          <Card title="Debts that will finish" note={finishing.length ? 'If payments are made as planned' : ''}>
            {finishing.length === 0 && <p className="note">None in the next 12 months.</p>}
            <ol className="fi">
              {finishing.slice(0, 8).map((d) => (
                <li key={d.id}>
                  <span>{d.name}<i>{d.plan === 'emi' ? `Frees ${inr(d.emi)} a month` : `${inr(d.principal)} due on ${fmtDate(d.targetDate)}`}</i></span>
                  <b>{monthName(d.finish)}</b>
                </li>
              ))}
            </ol>
            <More n={finishing.length - 8}>debts</More>
          </Card>
        </div>
        <p className="note">The app does not store a due day for EMIs, so payments are shown by month. Overdue balances are not placed in any month; only their monthly payment is included.</p>
      </>
    ),
  };
}

/* ── 7. Every active debt ── */
function DebtTable({ rows, report: r, withTotal, money }) {
  const clears = (d) => (d.finish ? monthName(d.finish) : { done: d.outstanding >= 0.5 ? 'Interest due' : 'Repaid', short: 'Never', long: '30+ years', overdue: 'Overdue', none: 'Not set' }[d.plan]);
  const clearsNote = (d) => ({
    done: d.outstanding >= 0.5 ? 'principal repaid' : '', emi: 'by EMI', target: 'target date', overdue: fmtDate(d.targetDate), short: 'EMI too small', long: 'by EMI', none: 'no end date',
  }[d.plan]);
  const monthlyNote = (d) => (d.plan === 'done' ? '' : d.emi ? 'EMI' : d.monthly > 0 ? 'interest' : 'none set');
  return (
    <div className="scroll">
      <table className="full">
        <thead>
          <tr>
            <th scope="col">Debt</th><th scope="col">Borrowed</th><th scope="col">Principal<br />repaid</th><th scope="col">Interest<br />paid</th>
            <th scope="col">Principal<br />left</th><th scope="col">Unpaid<br />interest</th><th scope="col">Outstanding</th><th scope="col">Rate<br />/mo</th>
            <th scope="col">Monthly<br />payment</th><th scope="col">Clears</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td><b>{d.name}</b><i>{[d.category, d.person].filter(Boolean).join(' · ') || 'No category'}</i></td>
              <td>{money(d.borrowed)}</td><td>{money(d.repaid)}</td><td>{inrInterest(d, d.interestPaid, money)}</td><td>{money(d.principal)}</td>
              <td>{inrInterest(d, d.unpaidInterest, money)}</td><td><b>{money(d.outstanding)}</b></td><td>{d.no_interest ? 'NA' : fmtRate(d.rate)}</td>
              <td>{money(d.monthly)}<i>{monthlyNote(d)}</i></td><td>{clears(d)}<i>{clearsNote(d)}</i></td>
            </tr>
          ))}
        </tbody>
        {withTotal && (
          <tfoot>
            <tr>
              <td>Total</td><td>{money(r.borrowed)}</td><td>{money(r.repaid)}</td><td>{money(r.interestPaid)}</td><td>{money(r.principal)}</td>
              <td>{money(r.unpaidInterest)}</td><td>{money(r.outstanding)}</td><td>{fmtRate(Number(r.averageRate.toFixed(2)))}<i>average</i></td><td>{money(r.monthlyOutgo)}</td><td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function Notes({ report: r }) {
  const changes = r.active.filter((d) => d.upcomingRate);
  return (
    <>
      <h2>How the numbers are worked out</h2>
      <div className="how">
        <p><b>Outstanding</b> is principal left plus unpaid interest, the same as “total owed” on each debt’s page in the app.</p>
        <p><b>Interest</b> is the monthly rate × principal left. It starts the month after you first borrowed. Repayments and top-ups count from the next day. Unpaid interest does not earn more interest.</p>
        <p><b>Unpaid interest</b> counts completed months only, less the interest you have paid. This month’s interest is added on the interest page as “owed to date”.</p>
        <p><b>Average rate</b> is weighted by principal left. Every rate in the app is monthly on a reducing balance, so nothing is converted or mixed.</p>
        <p><b>Projections</b> use the current rate and assume every EMI is paid from next month. Debts with a target date and no EMI are assumed to be cleared in full that month.</p>
        <p><b>No end date</b> means the EMI does not cover the monthly interest, or the target date has passed or was never set. These are left out of projected interest.</p>
        {changes.length > 0 && (
          <p><b>Rate changes not in projections:</b> {changes.slice(0, 3).map((d) => `${d.name} moves to ${fmtRate(Number(d.upcomingRate.interest_rate))} on ${fmtDate(d.upcomingRate.effective_date)}`).join('; ')}{changes.length > 3 ? `; and ${changes.length - 3} more` : ''}.</p>
        )}
      </div>
    </>
  );
}

function tablePages(r) {
  const chunks = [];
  for (let i = 0; i < r.active.length; i += ROWS_PER_PAGE) chunks.push(r.active.slice(i, i + ROWS_PER_PAGE));
  const last = chunks.at(-1);
  const money = tableMoney(r.borrowed);
  const lead = `Largest first. Rates are monthly, on the reducing balance.${money === inrShort ? ' Amounts are rounded: 1 L is ₹1,00,000 and 1 Cr is ₹1,00,00,000.' : ''}`;
  // The notes share the last table page when they fit. If not, a few rows move
  // on with them so that no page is left nearly empty.
  if (last.length > ROWS_WITH_NOTES) chunks.push(last.splice(ROWS_WITH_NOTES - 1));
  return chunks.map((rows, index) => ({
    title: index === 0
      ? (r.active.length === 1 ? `Your one active debt stands at ${inr(r.outstanding)}` : `All ${r.active.length} active debts add up to ${inr(r.outstanding)}`)
      : 'Every active debt, continued',
    lead,
    body: (
      <>
        <DebtTable rows={rows} report={r} withTotal={index === chunks.length - 1} money={money} />
        {index === chunks.length - 1 && <Notes report={r} />}
      </>
    ),
  }));
}

function withTable(page, r) {
  return {
    ...page,
    body: (
      <>
        {page.body}
        <h2>{r.active.length === 1 ? 'Your active debt in full' : 'Every active debt'}</h2>
        <DebtTable rows={r.active} report={r} withTotal={r.active.length > 1} money={tableMoney(r.borrowed)} />
        <Notes report={r} />
      </>
    ),
  };
}

export default function ReportPages({ report, extra, asOn }) {
  const plans = useMemo(() => (extra > 0 && report.outstanding > 0 ? {
    base: simulatePayoff(report, 0, 'rate'),
    byRate: simulatePayoff(report, extra, 'rate'),
    byBalance: simulatePayoff(report, extra, 'balance'),
  } : null), [report, extra]);

  // With only a few debts some pages would be nearly empty, so the table moves
  // up to join one of them, and a page with nothing to compare is left out.
  const pages = [summaryPage(report)];
  if (report.outstanding > 0) {
    const debts = report.active.length;
    const hasInterest = report.active.some((debt) => debt.rate > 0 || lifetimeInterest(debt) > 0);
    if (debts > 1) pages.push(debts <= FEW_DEBTS ? withTable(owedPage(report), report) : owedPage(report));
    pages.push(progressPage(report));
    if (debts === 1) pages.push(withTable(interestPage(report), report));
    else if (hasInterest) pages.push(interestPage(report));
    if (plans) pages.push(optionsPage(report, extra, plans));
    pages.push(next12Page(report));
    if (debts > FEW_DEBTS) pages.push(...tablePages(report));
  }

  return (
    <div className="rpt-pages">
      {pages.map((page, index) => (
        <article className="rpt-page" key={index}>
          <header><BrandMark size={22} /><b>My Debt Tracker</b> Debt report<span className="on">As on {asOn}</span></header>
          <h1>{page.title}</h1>
          <p className="lead">{page.lead}</p>
          <div className="body">{page.body}</div>
          <footer><span>Projections are estimates based on your recorded debts.</span><span>Page {index + 1} of {pages.length}</span></footer>
        </article>
      ))}
    </div>
  );
}
