-- Allow payments whose date is not known.
-- The app also applies this itself the first time an undated entry is saved.

ALTER TABLE debt_payments
  ALTER COLUMN payment_date DROP NOT NULL;
