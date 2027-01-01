export const BULK_PAYMENT_TYPES = ['principal', 'interest', 'topup'];
export const MAX_BULK_PAYMENTS = 200;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const AMOUNT_PATTERN = /^(?:₹|rs\.?)?\s*\d[\d,]*(?:\.\d+)?$/i;

/** Works in paise so repeated additions stay exact. */
export const toPaise = (value) => Math.round(Number(value || 0) * 100);

function toIsoDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** Reads 2024-08-31, 31/08/2024 (day first) or 31-Aug-2024 as YYYY-MM-DD; null for anything else. */
export function parseFlexibleDate(value) {
  const text = String(value ?? '').trim();
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) return toIsoDate(Number(match[1]), Number(match[2]), Number(match[3]));
  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (match) return toIsoDate(Number(match[3]), Number(match[2]), Number(match[1]));
  match = text.match(/^(\d{1,2})(?:st|nd|rd|th)?[-\s]([a-z]{3,9})[-\s,]+(\d{4})$/i);
  if (match) {
    const month = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1;
    return month ? toIsoDate(Number(match[3]), month, Number(match[1])) : null;
  }
  return null;
}

/**
 * Turns a copied table (tab- or pipe-separated) into payment rows. The amount is
 * the first of the numbers that end a line, so a balance column after it is
 * ignored. Text that is not a date is kept in the notes and the date left blank.
 */
export function parsePastedPayments(text) {
  const rows = [];
  let skipped = 0;

  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const separator = line.includes('\t') ? '\t' : line.includes('|') ? '|' : / {2,}/;
    const cells = line.split(separator).map((cell) => cell.trim()).filter(Boolean);

    let amountIndex = cells.length;
    while (amountIndex > 0 && AMOUNT_PATTERN.test(cells[amountIndex - 1])) amountIndex -= 1;
    const amount = amountIndex < cells.length ? Number(cells[amountIndex].replace(/[^\d.]/g, '').replace(/^\./, '')) : 0;
    if (!(amount > 0)) {
      skipped += 1;
      continue;
    }

    const details = cells.slice(0, amountIndex);
    if (/^\d+$/.test(details[0] || '')) details.shift(); // row number
    const dateIndex = details.findIndex((cell) => parseFlexibleDate(cell));
    rows.push({
      payment_date: dateIndex >= 0 ? parseFlexibleDate(details[dateIndex]) : '',
      payment_type: 'principal',
      amount: String(amount),
      notes: details.filter((_, index) => index !== dateIndex).join(' · '),
    });
  }

  return { rows, skipped };
}
