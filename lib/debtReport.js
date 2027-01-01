import { calculateEmiSchedule, getMonthsToCloseWithEmi } from './debtInterest';

/**
 * Figures for the PDF report. Input is the /api/debts response, so balances,
 * interest and urgency are the ones the screens show; only projections and
 * groupings are worked out here. Months are "YYYY-MM" strings.
 */

const EPSILON = 0.005;
const MAX_PAYOFF_MONTHS = 600;

const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
const num = (value) => Number(value || 0);

/** "YYYY-MM-DD" from an API date. */
export function toDateString(value) {
  return value ? String(value).slice(0, 10) : null;
}

export function addMonths(month, count) {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1 + count, 1)).toISOString().slice(0, 7);
}

/**
 * Adds a payoff plan to an active debt. `plan` is one of:
 *   done    nothing left to pay
 *   emi     clears through its EMI
 *   short   EMI does not cover the monthly interest
 *   long    EMI would take longer than the schedule limit (30 years)
 *   target  no EMI, cleared in full in its target month
 *   overdue no EMI and the target date has passed
 *   none    no EMI and no target date
 */
function planDebt(raw, currentMonth) {
  const principal = num(raw.current_principal);
  const rate = num(raw.interest_rate);
  const debt = {
    id: raw.id,
    name: raw.lender_name,
    category: raw.category,
    person: raw.group_person_name,
    borrowed: num(raw.principal),
    principal,
    repaid: Math.max(0, num(raw.principal) - principal),
    unpaidInterest: num(raw.unpaid_interest),
    outstanding: num(raw.outstanding_total),
    rate,
    no_interest: Boolean(raw.no_interest),
    emi: raw.emi_amount == null ? null : num(raw.emi_amount),
    interestThisMonth: num(raw.current_monthly_interest),
    monthlyInterest: principal * (rate / 100),
    interestPaid: num(raw.total_interest_paid),
    principalPaid: num(raw.total_principal_paid),
    clearancePaid: num(raw.total_clearance_paid),
    totalPaid: num(raw.total_paid),
    targetDate: toDateString(raw.target_date),
    urgency: raw.urgency_status,
    urgencyMessage: raw.urgency_message,
    upcomingRate: raw.upcoming_rate_change || null,
    // Unpaid interest up to the end of this month, not just completed months.
    interestDue: Math.max(0, num(raw.interest_balance) + num(raw.current_monthly_interest)),
    schedule: [],
    finish: null,
    plan: 'none',
  };
  debt.monthly = debt.emi ?? debt.monthlyInterest;

  if (principal <= EPSILON) {
    debt.plan = 'done';
    debt.monthly = 0;
  } else if (debt.emi) {
    const terms = { principal, interestRate: rate, emiAmount: debt.emi };
    const months = getMonthsToCloseWithEmi(terms);
    if (months) {
      debt.plan = 'emi';
      debt.finish = addMonths(currentMonth, months);
      debt.schedule = calculateEmiSchedule(terms).map((row) => ({
        month: addMonths(currentMonth, row.month_number),
        pay: row.emi,
        interest: row.interest,
        balance: row.closing_balance,
      }));
    } else {
      debt.plan = debt.emi > debt.monthlyInterest ? 'long' : 'short';
    }
  } else if (debt.targetDate && debt.urgency === 'overdue') {
    debt.plan = 'overdue';
  } else if (debt.targetDate) {
    debt.plan = 'target';
    debt.finish = debt.targetDate.slice(0, 7);
    for (let month = addMonths(currentMonth, 1); month < debt.finish; month = addMonths(month, 1)) {
      debt.schedule.push({ month, pay: debt.monthlyInterest, interest: debt.monthlyInterest, balance: principal });
    }
    debt.schedule.push({ month: debt.finish, pay: principal + debt.interestDue, interest: 0, balance: 0, lump: true });
  }
  debt.futureInterest = sum(debt.schedule, (row) => row.interest);
  return debt;
}

function groupByOutstanding(debts, pick, emptyLabel) {
  const groups = new Map();
  for (const debt of debts) {
    const name = pick(debt) || emptyLabel;
    const group = groups.get(name) || { name, value: 0, count: 0 };
    group.value += debt.outstanding;
    group.count += 1;
    groups.set(name, group);
  }
  return [...groups.values()].sort((a, b) => b.value - a.value);
}

export function buildDebtReport({ debts = [], summary = {}, timeline = [] }, now = new Date()) {
  const currentMonth = now.toISOString().slice(0, 7);
  const active = debts
    .filter((debt) => debt.status === 'active')
    .map((debt) => planDebt(debt, currentMonth))
    .sort((a, b) => b.outstanding - a.outstanding);
  const clearedOn = new Map(timeline.filter((event) => event.type === 'cleared').map((event) => [event.debt_id, event.date]));
  const cleared = debts
    .filter((debt) => debt.status !== 'active')
    .map((debt) => ({
      id: debt.id,
      name: debt.lender_name,
      borrowed: num(debt.principal),
      totalPaid: num(debt.total_paid),
      date: clearedOn.get(debt.id) || null,
    }))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const principal = num(summary.total_outstanding);
  const dated = active.filter((debt) => debt.finish);
  const undated = active.filter((debt) => !debt.finish && debt.plan !== 'done');
  const lastFinish = dated.map((debt) => debt.finish).sort().at(-1) || null;

  // The same events as the Home timeline, so both charts show the same principal.
  const history = [];
  let owed = 0;
  for (let month = timeline[0]?.date.slice(0, 7); month && month <= currentMonth; month = addMonths(month, 1)) {
    for (const event of timeline) {
      if (event.date.slice(0, 7) === month) owed += event.type === 'added' ? num(event.principal) : -num(event.amount);
    }
    history.push({ month, value: month === currentMonth ? principal : Math.max(0, owed) });
  }
  const scheduleMaps = new Map(dated.map((debt) => [debt.id, new Map(debt.schedule.map((row) => [row.month, row]))]));
  const projection = [];
  for (let month = addMonths(currentMonth, 1); lastFinish && month <= lastFinish; month = addMonths(month, 1)) {
    projection.push({
      month,
      value: sum(undated, (debt) => debt.principal) + sum(dated, (debt) => scheduleMaps.get(debt.id).get(month)?.balance ?? 0),
    });
  }

  const next12 = Array.from({ length: 12 }, (_, index) => {
    const row = { month: addMonths(currentMonth, index + 1), emi: 0, interest: 0, lump: 0 };
    for (const debt of active) {
      const entry = scheduleMaps.get(debt.id)?.get(row.month);
      if (debt.plan === 'emi') row.emi += entry?.pay || 0;
      else if (debt.plan === 'short' || debt.plan === 'long') row.emi += debt.emi;
      else if (debt.plan === 'target') row[entry?.lump ? 'lump' : 'interest'] += entry?.pay || 0;
      else if (debt.plan !== 'done') row.interest += debt.monthlyInterest;
    }
    row.total = row.emi + row.interest + row.lump;
    return row;
  });

  return {
    currentMonth,
    active,
    cleared,
    dated,
    undated,
    lastFinish,
    history,
    projection,
    next12,
    principal,
    unpaidInterest: num(summary.total_unpaid_interest),
    outstanding: num(summary.total_outstanding_with_interest),
    interestThisMonth: num(summary.total_monthly_interest),
    totalPaidEver: num(summary.total_paid),
    borrowed: sum(active, (debt) => debt.borrowed),
    repaid: sum(active, (debt) => debt.repaid),
    paid: sum(active, (debt) => debt.totalPaid),
    principalPaid: sum(active, (debt) => debt.principalPaid),
    interestPaid: sum(active, (debt) => debt.interestPaid),
    clearancePaid: sum(active, (debt) => debt.clearancePaid),
    interestDue: sum(active, (debt) => debt.interestDue),
    futureInterest: sum(dated, (debt) => debt.futureInterest),
    // Every stored rate is monthly on a reducing balance, so they can be averaged.
    averageRate: principal > 0 ? sum(active, (debt) => debt.principal * debt.rate) / principal : 0,
    emiTotal: sum(active, (debt) => (debt.plan === 'done' ? 0 : debt.emi || 0)),
    monthlyOutgo: sum(active, (debt) => debt.monthly),
    dueThisMonth: sum(dated.filter((debt) => debt.finish === currentMonth), (debt) => debt.principal + debt.interestDue),
    byCategory: groupByOutstanding(active, (debt) => debt.category, 'No category'),
    byPerson: groupByOutstanding(active, (debt) => debt.person, 'No person set'),
    byLender: groupByOutstanding(active, (debt) => debt.name, 'No name'),
  };
}

/**
 * Pays a fixed monthly budget until every debt is cleared. Each debt first gets
 * its usual payment (interest before principal), and whatever is left goes to
 * the first debt in `order`: 'rate' (highest first) or 'balance' (smallest first).
 * Returns null when the budget can never clear the debts.
 */
export function simulatePayoff(report, extra, order) {
  const debts = report.active
    .map((debt) => ({ name: debt.name, principal: debt.principal, interest: debt.interestDue, rate: debt.rate / 100, monthly: debt.monthly, done: false }))
    .filter((debt) => debt.principal + debt.interest > EPSILON);
  const budget = report.monthlyOutgo + extra;
  const owed = (debt) => debt.principal + debt.interest;
  const pay = (debt, limit) => {
    const amount = Math.min(limit, owed(debt));
    const toInterest = Math.min(amount, debt.interest);
    debt.interest -= toInterest;
    debt.principal -= amount - toInterest;
    return amount;
  };
  const byBalance = (a, b) => owed(a) - owed(b);
  const compare = order === 'rate' ? (a, b) => b.rate - a.rate || byBalance(a, b) : byBalance;

  let interest = sum(debts, (debt) => debt.interest);
  const balances = [sum(debts, owed)];
  const cleared = [];
  for (let month = 1; month <= MAX_PAYOFF_MONTHS; month += 1) {
    let pool = budget;
    for (const debt of debts) {
      const charged = debt.principal * debt.rate;
      debt.interest += charged;
      interest += charged;
    }
    for (const debt of debts) pool -= pay(debt, Math.min(debt.monthly, pool));
    for (const debt of debts.filter((item) => owed(item) > EPSILON).sort(compare)) {
      if (pool <= 0) break;
      pool -= pay(debt, pool);
    }
    for (const debt of debts) {
      if (!debt.done && owed(debt) <= EPSILON) {
        debt.done = true;
        cleared.push({ name: debt.name, month: addMonths(report.currentMonth, month) });
      }
    }
    balances.push(sum(debts, owed));
    if (debts.every((debt) => debt.done)) {
      return { months: month, finish: addMonths(report.currentMonth, month), interest, balances, cleared };
    }
  }
  return null;
}
