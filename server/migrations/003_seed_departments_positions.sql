-- Seed the departments and positions lookups. Idempotent (name_en is
-- UNIQUE); schema app only.
BEGIN;

INSERT INTO app.departments (name_th, name_en) VALUES
  ('สำนักงานเลขานุการ', 'Office of the Secretary'),
  ('กองนโยบายและแผนงาน', 'Policy and Planning Division'),
  ('สำนักงานภูมิสารสนเทศ', 'Geo-Informatics Office'),
  ('สำนักงานวางผังเมือง', 'City Planning Office'),
  ('สำนักงานพัฒนาและฟื้นฟูเมือง', 'Urban Development and Renewal Office'),
  ('กองควบคุมผังเมือง', 'City Plan Control Division')
ON CONFLICT (name_en) DO NOTHING;

-- Positions: exactly the four in the report (4.6, Appendix D). Inserted
-- only when missing: ON CONFLICT alone would still draw a sequence value per
-- row on every run, so re-runs leave positions_position_id_seq unchanged.
INSERT INTO app.positions (name_th, name_en)
SELECT v.name_th, v.name_en
  FROM (VALUES
    ('นักผังเมือง', 'Urban Planner'),
    ('นักวิเคราะห์ผังเมือง', 'Urban Planning Analyst'),
    ('นักวิเคราะห์ข้อมูลพื้นที่', 'Spatial Data Analyst'),
    ('อื่น ๆ', 'Other')
  ) AS v(name_th, name_en)
 WHERE NOT EXISTS (SELECT 1 FROM app.positions p WHERE p.name_en = v.name_en)
ON CONFLICT (name_en) DO NOTHING;

COMMIT;
