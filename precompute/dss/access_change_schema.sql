-- DSS function 5 (unserved people rising / what changed since last year) table.
-- Created by access_change.py (idempotent). This is the only table the script
-- writes; existing spatial tables are only referenced (foreign keys) and read.
BEGIN;
CREATE TABLE IF NOT EXISTS spatial.dss_access_change (
  analysis_id                  integer NOT NULL REFERENCES spatial.analysis (analysis_id) ON DELETE CASCADE,  -- year Y
  subdistrict_id               integer NOT NULL REFERENCES spatial.subdistricts (subdistrict_id),
  total_population_prev        double precision NOT NULL CHECK (total_population_prev >= 0),   -- POP_{Y-1}
  total_population_now         double precision NOT NULL CHECK (total_population_now >= 0),    -- POP_Y
  people_without_prev          double precision NOT NULL CHECK (people_without_prev >= 0),     -- POP_{Y-1} outside SA_{Y-1}
  people_without_counterfactual double precision NOT NULL CHECK (people_without_counterfactual >= 0), -- POP_{Y-1} outside SA_Y
  people_without_now           double precision NOT NULL CHECK (people_without_now >= 0),      -- POP_Y outside SA_Y
  access_prev                  double precision NOT NULL CHECK (access_prev BETWEEN 0 AND 100),           -- A(SA_{Y-1}, POP_{Y-1}), %
  access_counterfactual        double precision NOT NULL CHECK (access_counterfactual BETWEEN 0 AND 100), -- A(SA_Y, POP_{Y-1}), %
  access_now                   double precision NOT NULL CHECK (access_now BETWEEN 0 AND 100),            -- A(SA_Y, POP_Y), %
  effect_ops                   double precision NOT NULL,   -- access_counterfactual - access_prev, points
  effect_population            double precision NOT NULL,   -- access_now - access_counterfactual, points
  effect_ops_people            double precision NOT NULL,   -- people_without_counterfactual - people_without_prev
  effect_population_people     double precision NOT NULL,   -- people_without_now - people_without_counterfactual
  method                       text NOT NULL,               -- overlay rule, alert rule, 2022 note, script version
  computed_at                  timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (analysis_id, subdistrict_id)
);
COMMIT;
