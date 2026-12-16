-- Cash adjustments become editable: the owner can now correct a wrong delta
-- or delete an erroneous entry directly (PATCH/DELETE on
-- /api/direction/cash-adjustments) instead of only compensating with the
-- opposite operation. The audit trail keeps who touched what and when.
alter table direction_cash_adjustments
  add column if not exists updated_by text,
  add column if not exists updated_at timestamptz;
