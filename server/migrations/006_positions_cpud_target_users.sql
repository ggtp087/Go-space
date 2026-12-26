-- Positions for the decided target users (IRB, 22 Dec 2026): three positions
-- at CPUD, plus Other. app.positions had no active or order column, so this
-- adds both. Rows are never deleted (user_profiles references them): the old
-- generic positions are only hidden from the lists (is_active = false), so an
-- account that saved one keeps it and it still displays.
-- Idempotent; schema app only.
BEGIN;

ALTER TABLE app.positions ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE app.positions ADD COLUMN IF NOT EXISTS sort_order smallint;

INSERT INTO app.positions (name_th, name_en) VALUES
  ('นักผังเมือง', 'Urban Planner'),
  ('นักวิเคราะห์ผังเมือง', 'Urban Planning Analyst'),
  ('นักวิเคราะห์ข้อมูลพื้นที่', 'Spatial Data Analyst'),
  ('อื่น ๆ', 'Other')
ON CONFLICT (name_en) DO NOTHING;

-- The four listed positions, in dropdown order; Other stays last.
UPDATE app.positions p
   SET is_active = true, sort_order = v.sort_order
  FROM (VALUES ('Urban Planner', 1), ('Urban Planning Analyst', 2), ('Spatial Data Analyst', 3), ('Other', 4)) AS v(name_en, sort_order)
 WHERE p.name_en = v.name_en
   AND (p.is_active IS DISTINCT FROM true OR p.sort_order IS DISTINCT FROM v.sort_order);

-- Every other position: hidden from the lists, kept for existing accounts.
UPDATE app.positions
   SET is_active = false, sort_order = NULL
 WHERE name_en NOT IN ('Urban Planner', 'Urban Planning Analyst', 'Spatial Data Analyst', 'Other')
   AND (is_active OR sort_order IS NOT NULL);

COMMIT;
