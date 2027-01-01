function makeUtcDate(year, month, day = 1) {
  return new Date(Date.UTC(year, month, day));
}

function parseDateValue(value) {
  if (!value) return null;

  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    return makeUtcDate(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  }

  if (typeof value === 'string') {
    const match = value.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
    if (match) {
      return makeUtcDate(Number(match[1]), Number(match[2]) - 1, Number(match[3] || 1));
    }
  }

  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) return null;
  return makeUtcDate(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

function toMonthDate(value) {
  const date = parseDateValue(value);
  return date ? makeUtcDate(date.getUTCFullYear(), date.getUTCMonth(), 1) : null;
}

function addMonths(date, months) {
  return makeUtcDate(date.getUTCFullYear(), date.getUTCMonth() + months, 1);
}

function compareMonthDates(a, b) {
  return a.getTime() - b.getTime();
}

function monthDiffInclusive(start, end) {
  if (!start || !end) return 0;
  const diff =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth()) +
    1;
  return diff > 0 ? diff : 0;
}

function formatMonthDate(value) {
  const date = toMonthDate(value);
  if (!date) return null;
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

// Business rule: interest starts only from the month after the debt start date.
export function getFirstInterestMonth(startDate) {
  const startMonth = toMonthDate(startDate);
  return startMonth ? addMonths(startMonth, 1) : null;
}

export function getCurrentMonth(value = new Date()) {
  return toMonthDate(value);
}

export function getLastCompletedInterestMonth(value = new Date()) {
  const currentMonth = getCurrentMonth(value);
  return currentMonth ? addMonths(currentMonth, -1) : null;
}

export function normalizeEffectiveMonth(value, fallback = new Date()) {
  return formatMonthDate(value || getCurrentMonth(fallback));
}

export function compareEffectiveMonths(left, right) {
  const leftMonth = toMonthDate(left);
  const rightMonth = toMonthDate(right);
  if (!leftMonth || !rightMonth) return 0;
  return compareMonthDates(leftMonth, rightMonth);
}

/** Normalizes a YYYY-MM-DD (or YYYY-MM) value to YYYY-MM-DD, or null when invalid. */
export function normalizeDate(value) {
  const date = parseDateValue(value);
  return date ? date.toISOString().slice(0, 10) : null;
}

/**
 * Sorts rate changes oldest-first. Changes dated before interest starts are
 * treated as effective from the first interest day.
 */
function prepareRateChanges(rateChanges, firstInterestMonth) {
  return rateChanges
    .map((change) => {
      // The column is named effective_month but holds the exact effective date.
      const originalDate = parseDateValue(change.effective_month);
      if (!originalDate) {
        console.warn('Skipping debt_rate_changes row with invalid effective_month', change?.debt_id || 'unknown-debt');
        return null;
      }
      return {
        originalDate,
        effectiveDate: firstInterestMonth && originalDate < firstInterestMonth ? firstInterestMonth : originalDate,
        interestRate: Number(change.interest_rate || 0),
        createdAt: change.created_at ? new Date(change.created_at).getTime() : 0,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.originalDate - b.originalDate || a.createdAt - b.createdAt);
}

function rateOnDate(preparedChanges, date, fallbackRate) {
  let rate = preparedChanges.length ? preparedChanges[0].interestRate : fallbackRate;
  for (const change of preparedChanges) {
    if (change.effectiveDate <= date) rate = change.interestRate;
  }
  return rate;
}

/** Average monthly rate over the first `days` days of a month, weighted by day. */
function averageRateForDays(preparedChanges, month, days, fallbackRate) {
  const first = rateOnDate(preparedChanges, month, fallbackRate);
  let total = 0;
  let varies = false;
  for (let day = 1; day <= days; day += 1) {
    const rate = rateOnDate(preparedChanges, makeUtcDate(month.getUTCFullYear(), month.getUTCMonth(), day), fallbackRate);
    if (rate !== first) varies = true;
    total += rate;
  }
  return varies ? total / days : first;
}

/** Returns the monthly rate in effect for a debt on a given date. */
export function getDebtRateOnDate({ debt, rateChanges = [], date = new Date() }) {
  const firstInterestMonth = getFirstInterestMonth(debt.start_date);
  const target = parseDateValue(date);
  const fallbackRate = Number(debt.interest_rate || 0);
  const effective = firstInterestMonth && target < firstInterestMonth ? firstInterestMonth : target;
  return rateOnDate(prepareRateChanges(rateChanges, firstInterestMonth), effective, fallbackRate);
}

/** Lets databases created before undated entries were supported store an empty date. */
export async function ensureOptionalPaymentDate(sql) {
  await sql`ALTER TABLE debt_payments ALTER COLUMN payment_date DROP NOT NULL`;
}

/** Day a payment counts from: its date, or the day it was recorded when undated. */
function getPaymentDate(payment) {
  return parseDateValue(payment.payment_date || payment.created_at);
}

export async function ensureDebtRateChangesTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS debt_rate_changes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      debt_id UUID NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
      effective_month DATE NOT NULL,
      interest_rate NUMERIC(6,3) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS idx_debt_rate_changes_debt
    ON debt_rate_changes(debt_id, effective_month)
  `;
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_debt_rate_changes_month
    ON debt_rate_changes(debt_id, effective_month)
  `;
}

/**
 * Ensures a debt has a starting rate-change row so later edits preserve the
 * original rate for historical month-by-month interest calculations.
 */
export async function ensureInitialRateChange(sql, debt) {
  await ensureDebtRateChangesTable(sql);

  const existing = await sql`
    SELECT id
    FROM debt_rate_changes
    WHERE debt_id = ${debt.id}
    LIMIT 1
  `;

  if (existing.length) return;

  const firstInterestMonth = formatMonthDate(getFirstInterestMonth(debt.start_date));
  if (!firstInterestMonth) return;

  await sql`
    INSERT INTO debt_rate_changes (debt_id, effective_month, interest_rate)
    VALUES (${debt.id}, ${firstInterestMonth}, ${Number(debt.interest_rate) || 0})
  `;
}

/**
 * Builds the debt interest timeline month by month.
 * Accrued interest includes only completed months, while unpaid interest is the
 * remaining accrued amount after recorded interest payments are applied oldest-first.
 * A rate change, repayment or top-up in the middle of a month splits that month's
 * interest by day; the balance changes from the day after the payment.
 * A clearance settles all interest up to its date, so borrowing again afterwards
 * starts from zero. `payments` must include interest entries for that to work.
 * Undated entries count from the day they were recorded.
 */
export function calculateDebtInterestSummary({ debt, payments = [], rateChanges = [], now = new Date() }) {
  const firstInterestMonth = getFirstInterestMonth(debt.start_date);
  const currentMonth = getCurrentMonth(now);
  const lastCompletedMonth = getLastCompletedInterestMonth(now);
  const totalTopupAmount = Number(
    debt.total_topup_amount ??
    payments
      .filter((payment) => payment.payment_type === 'topup')
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
  );
  const totalInterestPaid = Number(
    debt.total_interest_paid ??
    payments
      .filter((payment) => payment.payment_type === 'interest')
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
  );

  const fallbackRate = Number(debt.interest_rate || 0);
  const preparedRateChanges = prepareRateChanges(rateChanges, firstInterestMonth);
  const today = parseDateValue(now);
  const currentRate = getDebtRateOnDate({ debt, rateChanges, date: now });
  const upcomingChange = preparedRateChanges.find(
    (change) => change.effectiveDate > today && change.interestRate !== currentRate
  );
  const rateSummary = {
    // Overrides the stored rate so scheduled changes take effect on their date.
    interest_rate: currentRate,
    // True when the debt has never had, and is not scheduled to have, interest.
    no_interest: currentRate === 0 && preparedRateChanges.every((change) => change.interestRate === 0),
    upcoming_rate_change: upcomingChange
      ? { effective_date: normalizeDate(upcomingChange.effectiveDate), interest_rate: upcomingChange.interestRate }
      : null,
  };

  const emptySummary = {
    ...rateSummary,
    current_monthly_interest: 0,
    current_month_daily_interest: 0,
    current_month_accrued_interest: 0,
    current_month_elapsed_days: 0,
    current_month_days: 0,
    accrued_interest: 0,
    unpaid_interest: 0,
    interest_balance: 0,
    accrued_interest_months: 0,
    interest_start_month: formatMonthDate(firstInterestMonth),
    interest_to_month: formatMonthDate(lastCompletedMonth),
    interest_months: [],
    interest_periods: [],
  };

  if (!firstInterestMonth || !currentMonth || compareMonthDates(firstInterestMonth, currentMonth) > 0) {
    return emptySummary;
  }

  const principalPayments = [...payments]
    .filter((payment) => ['principal', 'clearance', 'topup'].includes(payment.payment_type))
    .map((payment) => ({
      ...payment,
      paymentDate: getPaymentDate(payment),
      createdAt: payment.created_at ? new Date(payment.created_at).getTime() : getPaymentDate(payment)?.getTime() || 0,
    }))
    .filter((payment) => payment.paymentDate)
    // Same-day entries are replayed in the order they were recorded.
    .sort((a, b) => a.paymentDate.getTime() - b.paymentDate.getTime() || a.createdAt - b.createdAt);

  if (totalTopupAmount > Number(debt.principal || 0)) {
    console.warn('Debt top-up total exceeds stored principal for debt', debt?.id || 'unknown-debt');
  }
  // `debt.principal` is the latest total borrowed amount and already includes any
  // recorded top-ups, so we subtract them here to recover the opening principal
  // before replaying top-ups and repayments month by month.
  let principal = Math.max(0, Number(debt.principal || 0) - totalTopupAmount);
  let paymentIndex = 0;
  const applyPaymentsBefore = (date) => {
    while (paymentIndex < principalPayments.length && principalPayments[paymentIndex].paymentDate < date) {
      const { payment_type: type, amount } = principalPayments[paymentIndex];
      if (type === 'topup') principal += Number(amount || 0);
      else if (type === 'clearance') principal = 0;
      else principal = Math.max(0, principal - Number(amount || 0));
      paymentIndex += 1;
    }
  };

  const lastClearance = principalPayments.filter((payment) => payment.payment_type === 'clearance').at(-1)?.paymentDate || null;
  const elapsedDays = today.getUTCDate();
  let currentMonthAccruedInterest = 0;

  const timelineMonths = [];
  for (let month = firstInterestMonth; compareMonthDates(month, currentMonth) <= 0; month = addMonths(month, 1)) {
    const year = month.getUTCFullYear();
    const monthIndex = month.getUTCMonth();
    const lastDay = makeUtcDate(year, monthIndex + 1, 0);
    const daysInMonth = lastDay.getUTCDate();
    const isCurrent = compareMonthDates(month, currentMonth) === 0;
    const rate = averageRateForDays(preparedRateChanges, month, daysInMonth, fallbackRate);

    applyPaymentsBefore(month);
    // Average balance over the month, or the exact balance when it never changes.
    let chargedPrincipal = principal;
    let isAverage = false;
    let interest = principal * (rate / 100);
    let settledInterest = lastClearance && month <= lastClearance ? interest : 0;

    if (paymentIndex < principalPayments.length && principalPayments[paymentIndex].paymentDate < lastDay) {
      chargedPrincipal = 0;
      isAverage = true;
      interest = 0;
      settledInterest = 0;
      for (let day = 1; day <= daysInMonth; day += 1) {
        const date = makeUtcDate(year, monthIndex, day);
        applyPaymentsBefore(date);
        const dayInterest = (principal * (rateOnDate(preparedRateChanges, date, fallbackRate) / 100)) / daysInMonth;
        chargedPrincipal += principal / daysInMonth;
        interest += dayInterest;
        if (lastClearance && date <= lastClearance) settledInterest += dayInterest;
        else if (isCurrent && day <= elapsedDays) currentMonthAccruedInterest += dayInterest;
      }
    } else if (isCurrent && !settledInterest) {
      const elapsedRate = averageRateForDays(preparedRateChanges, month, elapsedDays, fallbackRate);
      currentMonthAccruedInterest = (principal * (elapsedRate / 100) * elapsedDays) / daysInMonth;
    }

    timelineMonths.push({
      month: formatMonthDate(month),
      principal: chargedPrincipal,
      is_average_principal: isAverage,
      interest_rate: Number(rate.toFixed(3)),
      interest,
      settled_interest: settledInterest,
      is_accrued: !isCurrent,
    });
  }
  applyPaymentsBefore(addMonths(currentMonth, 1));

  const accruedMonths = timelineMonths.filter((month) => month.is_accrued);
  const accruedInterest = accruedMonths.reduce((sum, month) => sum + month.interest, 0);
  const settledInterest = accruedMonths.reduce((sum, month) => sum + month.settled_interest, 0);
  // Interest paid up to the last clearance belongs to what that clearance settled.
  const interestPaidBeforeClearance = lastClearance
    ? payments
        .filter((payment) => payment.payment_type === 'interest' && getPaymentDate(payment) <= lastClearance)
        .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
    : 0;
  const openInterestPaid = Math.max(0, totalInterestPaid - interestPaidBeforeClearance);
  // Negative when interest has been paid ahead.
  const interestBalance = accruedInterest - settledInterest - openInterestPaid;
  const unpaidInterest = Math.max(0, interestBalance);

  const interestPeriods = [];
  for (const month of accruedMonths) {
    const previous = interestPeriods[interestPeriods.length - 1];
    if (
      previous &&
      previous.interest_rate === month.interest_rate &&
      previous.principal === month.principal &&
      previous.is_average_principal === month.is_average_principal
    ) {
      previous.to_month = month.month;
      previous.months += 1;
      previous.accrued_interest += month.interest;
      previous.settled_interest += month.settled_interest;
    } else {
      interestPeriods.push({
        from_month: month.month,
        to_month: month.month,
        months: 1,
        principal: month.principal,
        is_average_principal: month.is_average_principal,
        interest_rate: month.interest_rate,
        accrued_interest: month.interest,
        settled_interest: month.settled_interest,
      });
    }
  }

  let remainingInterestPaid = openInterestPaid;
  const periodsWithPayments = interestPeriods.map(({ settled_interest, ...period }) => {
    const paidLater = Math.min(remainingInterestPaid, period.accrued_interest - settled_interest);
    remainingInterestPaid -= paidLater;
    const paid_interest = settled_interest + paidLater;
    return {
      ...period,
      paid_interest,
      unpaid_interest: Math.max(0, period.accrued_interest - paid_interest),
    };
  });

  const currentMonthEntry = timelineMonths[timelineMonths.length - 1];
  const currentMonthDays = makeUtcDate(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth() + 1, 0).getUTCDate();
  const currentMonthlyInterest = currentMonthEntry.interest - currentMonthEntry.settled_interest;
  const currentMonthDailyInterest = (principal * (currentRate / 100)) / currentMonthDays;

  return {
    ...rateSummary,
    current_monthly_interest: currentMonthlyInterest,
    current_month_daily_interest: currentMonthDailyInterest,
    current_month_accrued_interest: currentMonthAccruedInterest,
    current_month_elapsed_days: elapsedDays,
    current_month_days: currentMonthDays,
    accrued_interest: accruedInterest,
    unpaid_interest: unpaidInterest,
    interest_balance: interestBalance,
    accrued_interest_months: accruedMonths.length,
    interest_start_month: formatMonthDate(firstInterestMonth),
    interest_to_month: accruedMonths.length ? accruedMonths[accruedMonths.length - 1].month : null,
    interest_months: accruedMonths,
    interest_periods: periodsWithPayments,
  };
}

/**
 * Sums accrued interest rows between two YYYY-MM or YYYY-MM-DD month values, inclusive.
 */
export function sumInterestForMonthRange(interestMonths, fromMonth, toMonth) {
  const start = normalizeEffectiveMonth(fromMonth);
  const end = normalizeEffectiveMonth(toMonth);
  if (!start || !end || compareEffectiveMonths(start, end) > 0) return 0;

  return interestMonths.reduce((sum, month) => {
    if (compareEffectiveMonths(month.month, start) >= 0 && compareEffectiveMonths(month.month, end) <= 0) {
      return sum + Number(month.interest || 0);
    }
    return sum;
  }, 0);
}

/**
 * Returns the inclusive count of accrued months between two month values.
 */
export function getAccruedMonthsCount(startMonth, endMonth) {
  return monthDiffInclusive(toMonthDate(startMonth), toMonthDate(endMonth));
}

/**
 * Minimum balance in rupees below which a debt is considered fully closed.
 * 0.005 rupees (half a paise) is sufficient to absorb floating-point rounding
 * in monthly interest and principal calculations without masking a genuinely
 * open balance.
 */
const BALANCE_EPSILON = 0.005;

/**
 * Calculates an EMI amortization schedule starting from a given opening principal.
 *
 * Each entry shows:
 *   - month_number: 1-based sequence
 *   - opening_balance: principal at the start of the month
 *   - interest: interest charged for the month
 *   - principal_portion: part of EMI applied to principal (EMI − interest)
 *   - emi: actual installment paid (may be less in the final month)
 *   - closing_balance: principal remaining after this month's payment
 *
 * The schedule stops when the balance reaches 0 or after maxMonths months.
 * If the EMI does not cover the monthly interest, only one entry is added
 * (showing the insufficient EMI) and the schedule ends, since the balance
 * would never reduce.
 * Returns an empty array when emiAmount <= 0, interestRate < 0, or principal <= 0.
 */
export function calculateEmiSchedule({ principal, interestRate, emiAmount, maxMonths = 360 }) {
  const p = Number(principal) || 0;
  const rate = Number(interestRate) || 0;
  const emi = Number(emiAmount) || 0;

  if (emi <= 0 || rate < 0 || p <= 0) return [];

  const schedule = [];
  let balance = p;

  for (let i = 1; i <= maxMonths && balance > BALANCE_EPSILON; i++) {
    const interest = balance * (rate / 100);
    const principalPortion = emi - interest;

    if (principalPortion <= 0) {
      // EMI does not cover interest; debt will never reduce — record one entry and stop.
      schedule.push({
        month_number: i,
        opening_balance: balance,
        interest,
        principal_portion: 0,
        emi,
        closing_balance: balance,
      });
      break;
    }

    const actualPrincipal = Math.min(principalPortion, balance);
    const actualEmi = interest + actualPrincipal;
    const closing = Math.max(0, balance - actualPrincipal);

    schedule.push({
      month_number: i,
      opening_balance: balance,
      interest,
      principal_portion: actualPrincipal,
      emi: actualEmi,
      closing_balance: closing,
    });

    balance = closing;
  }

  return schedule;
}

/**
 * Returns the number of months required to clear a principal at a given
 * monthly interest rate with a fixed EMI. Returns null if the EMI cannot
 * reduce the principal (i.e. EMI ≤ monthly interest).
 */
export function getMonthsToCloseWithEmi({ principal, interestRate, emiAmount }) {
  const schedule = calculateEmiSchedule({ principal, interestRate, emiAmount });
  if (!schedule.length) return null;
  const last = schedule[schedule.length - 1];
  if (last.closing_balance > BALANCE_EPSILON) return null; // did not converge
  return schedule.length;
}
