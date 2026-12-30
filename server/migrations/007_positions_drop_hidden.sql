-- app.positions as in the report (4.6, Appendix D, ER; decided 30 Dec 2026):
-- the original columns only and exactly four rows. Drops the hidden positions
-- and the is_active / sort_order columns added by 006. No profile references a
-- deleted row (checked 30 Dec 2026); the FK would stop the DELETE if one did.
-- Idempotent; schema app only; one transaction.
BEGIN;

DELETE FROM app.positions
 WHERE name_en NOT IN ('Urban Planner', 'Urban Planning Analyst', 'Spatial Data Analyst', 'Other');

ALTER TABLE app.positions
  DROP COLUMN IF EXISTS is_active,
  DROP COLUMN IF EXISTS sort_order;

COMMIT;
