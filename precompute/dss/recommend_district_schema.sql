-- DSS function 3 at district level (a top 5 of recommended sites per district).
-- Created by recommend_district.py (idempotent). This is the only table the
-- script writes; existing spatial tables (including spatial.dss_recommendations)
-- are only referenced (foreign keys) and read.
BEGIN;
CREATE TABLE IF NOT EXISTS spatial.dss_district_recommendations (
  recommendation_id      serial PRIMARY KEY,
  analysis_id            integer NOT NULL REFERENCES spatial.analysis (analysis_id) ON DELETE CASCADE,
  district_id            integer NOT NULL REFERENCES spatial.districts (district_id),
  rank                   smallint NOT NULL CHECK (rank >= 1),
  subdistrict_id         integer NOT NULL REFERENCES spatial.subdistricts (subdistrict_id),      -- the site's sub-district
  pop_grid_id            integer NOT NULL REFERENCES spatial.population_grids (pop_grid_id),    -- its critical cell
  site_geom              geometry(Point, 32647) NOT NULL,
  snap_m                 real NOT NULL CHECK (snap_m >= 0),
  service_area_geom      geometry(MultiPolygon, 32647) NOT NULL,
  people_gained          double precision NOT NULL CHECK (people_gained >= 0),                  -- everyone reached
  people_gained_district double precision NOT NULL CHECK (people_gained_district >= 0),         -- of which in the district
  district_access_before double precision NOT NULL CHECK (district_access_before BETWEEN 0 AND 100),
  district_access_after  double precision NOT NULL CHECK (district_access_after BETWEEN 0 AND 100),
  bangkok_access_before  double precision NOT NULL,
  bangkok_access_after   double precision NOT NULL,
  share_before           double precision NOT NULL,                                             -- the district's share of OPS
  share_after            double precision NOT NULL,
  assumed_area_sqm       double precision NOT NULL,
  method                 text NOT NULL,
  computed_at            timestamp NOT NULL DEFAULT now(),
  UNIQUE (analysis_id, district_id, rank)
);
CREATE INDEX IF NOT EXISTS dss_district_recommendations_list_idx
  ON spatial.dss_district_recommendations (analysis_id, district_id);
COMMIT;
