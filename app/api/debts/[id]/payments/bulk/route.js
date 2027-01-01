import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { ensureOptionalPaymentDate } from '@/lib/debtInterest';
import { BULK_PAYMENT_TYPES, MAX_BULK_PAYMENTS, parseFlexibleDate, toPaise } from '@/lib/bulkPayments';

/** Records several entries in one statement: either all of them are saved or none. */
export async function POST(req, { params }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const existing = await sql`SELECT * FROM debts WHERE id = ${params.id} AND user_id = ${user.id} LIMIT 1`;
    if (!existing.length) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    const debt = existing[0];

    const { payments } = await req.json();
    if (!Array.isArray(payments) || !payments.length || payments.length > MAX_BULK_PAYMENTS) {
      return NextResponse.json({ error: `Provide between 1 and ${MAX_BULK_PAYMENTS} entries.` }, { status: 400 });
    }

    const entries = [];
    let repaidPaise = 0;
    let topupPaise = 0;
    for (const [index, payment] of payments.entries()) {
      const date = parseFlexibleDate(payment?.payment_date);
      const paise = toPaise(payment?.amount);
      if (payment?.payment_date && !date) return NextResponse.json({ error: `Row ${index + 1}: enter a valid date or leave it empty.` }, { status: 400 });
      if (!BULK_PAYMENT_TYPES.includes(payment?.payment_type)) {
        return NextResponse.json({ error: `Row ${index + 1}: choose a valid entry type.` }, { status: 400 });
      }
      if (!(paise > 0)) return NextResponse.json({ error: `Row ${index + 1}: enter an amount above zero.` }, { status: 400 });

      if (payment.payment_type === 'principal') repaidPaise += paise;
      if (payment.payment_type === 'topup') topupPaise += paise;
      entries.push({
        position: index,
        payment_date: date,
        payment_type: payment.payment_type,
        amount: paise / 100,
        notes: typeof payment.notes === 'string' ? payment.notes.trim() || null : null,
      });
    }

    if (repaidPaise > toPaise(debt.current_principal) + topupPaise) {
      return NextResponse.json(
        { error: 'These repayments add up to more than the current principal. Check the debt’s principal amount first.' },
        { status: 400 }
      );
    }

    if (entries.some((entry) => !entry.payment_date)) await ensureOptionalPaymentDate(sql);

    // created_at is spaced out so same-day entries keep the order they were listed in.
    await sql`
      WITH inserted AS (
        INSERT INTO debt_payments (debt_id, payment_date, payment_type, amount, notes, created_at)
        SELECT ${params.id}::uuid, r.payment_date, r.payment_type, r.amount, r.notes,
               now() + r.position * interval '1 millisecond'
        FROM jsonb_to_recordset(${JSON.stringify(entries)}::jsonb)
          AS r(position int, payment_date date, payment_type text, amount numeric, notes text)
      )
      UPDATE debts SET
        principal = principal + ${topupPaise / 100}::numeric,
        current_principal = GREATEST(0, current_principal + ${topupPaise / 100}::numeric - ${repaidPaise / 100}::numeric),
        status = CASE WHEN ${topupPaise > 0}::boolean THEN 'active' ELSE status END
      WHERE id = ${params.id}::uuid
    `;

    return NextResponse.json({ count: entries.length }, { status: 201 });
  } catch (err) {
    console.error('POST /api/debts/[id]/payments/bulk error', err);
    return NextResponse.json({ error: 'Could not record the entries.' }, { status: 500 });
  }
}
