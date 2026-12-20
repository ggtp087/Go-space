-- DSS function 3 (recommended sites for new open public space) table.
-- Created by recommend.py (idempotent). This is the only table the script
-- writes; existing spatial tables are only referenced (foreign keys) and read.
BEGIN;
CREATE TABLE IF NOT EXISTS spatial.dss_recommendations (
  recommendation_id          serial PRIMARY KEY,
  analysis_id                integer NOT NULL REFERENCES spatial.analysis (analysis_id) ON DELETE CASCADE,
  scope                      text NOT NULL CHECK (scope IN ('citywide', 'subdistrict')),
  scope_subdistrict_id       integer REFERENCES spatial.subdistricts (subdistrict_id),  -- the list's sub-district; NULL for citywide
  rank                       smallint NOT NULL CHECK (rank >= 1),
  subdistrict_id             integer NOT NULL REFERENCES spatial.subdistricts (subdistrict_id),  -- where the site lies
  pop_grid_id                integer NOT NULL REFERENCES spatial.population_grids (pop_grid_id), -- critical cell it comes from
  site_geom                  geometry(Point, 32647) NOT NULL,         -- snapped road node (the 400 m is measured from here)
  snap_m                     real NOT NULL CHECK (snap_m >= 0),       -- cell point -> road node
  service_area_geom          geometry(MultiPolygon, 32647) NOT NULL,  -- roads within 400 m + 100 m buffer, clipped to Bangkok
  people_gained              double precision NOT NULL CHECK (people_gained >= 0),   -- all sub-districts, after earlier ranks
  people_gained_subdistrict  double precision NOT NULL CHECK (people_gained_subdistrict >= 0),  -- in subdistrict_id only
  subdistrict_access_before  double precision NOT NULL,   -- Eq. 2.4, %, cumulative within the list
  subdistrict_access_after   double precision NOT NULL,
  bangkok_access_before      double precision NOT NULL,
  bangkok_access_after       double precision NOT NULL,
  share_before               double precision NOT NULL,   -- Eq. 2.1, %, subdistrict_id, with assumed_area_sqm per pick
  share_after                double precision NOT NULL,
  assumed_area_sqm           double precision NOT NULL,   -- median 15-minute park (type 2) open that year
  method                     text NOT NULL,               -- rules, candidate counts, cap, script version/commit
  computed_at                timestamp NOT NULL DEFAULT now(),
  CHECK ((scope = 'citywide') = (scope_subdistrict_id IS NULL)),
  UNIQUE NULLS NOT DISTINCT (analysis_id, scope, scope_subdistrict_id, rank)
);
CREATE INDEX IF NOT EXISTS dss_recommendations_list_idx
  ON spatial.dss_recommendations (analysis_id, scope, scope_subdistrict_id);
COMMIT;
