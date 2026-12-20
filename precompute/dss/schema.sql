-- DSS function 2 (Gap Grid) tables. Created by gap_grid.py (idempotent).
-- Only these two dss_ tables are ever written by the script; existing
-- spatial tables are only referenced (foreign keys) and read.
BEGIN;
CREATE TABLE IF NOT EXISTS spatial.dss_gap_thresholds (
  analysis_id          integer PRIMARY KEY REFERENCES spatial.analysis (analysis_id) ON DELETE CASCADE,
  p75_population       double precision NOT NULL,   -- P75 of cell population among cells > 1,200 m
  far_cell_count       integer NOT NULL,            -- cells > 1,200 m with population > 0
  critical_cell_count  integer NOT NULL,
  critical_population  double precision NOT NULL,
  method               text NOT NULL,               -- snapping rule, class edges, script version
  computed_at          timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS spatial.dss_gap_grid (
  analysis_id       integer NOT NULL REFERENCES spatial.analysis (analysis_id) ON DELETE CASCADE,
  pop_grid_id       integer NOT NULL REFERENCES spatial.population_grids (pop_grid_id) ON DELETE CASCADE,
  subdistrict_id    integer NOT NULL REFERENCES spatial.subdistricts (subdistrict_id),
  distance_m        real NOT NULL CHECK (distance_m >= 0),        -- snap + network distance to nearest open OPS
  snap_m            real NOT NULL CHECK (snap_m >= 0),            -- straight part (point -> connected road node)
  distance_class    smallint NOT NULL CHECK (distance_class BETWEEN 1 AND 5),
                    -- 1: <=600, 2: 600-800, 3: 800-1,200, 4: 1,200-2,000, 5: >2,000 m (upper bound included)
  population        double precision NOT NULL CHECK (population >= 0),  -- uncovered population of the cell
  covered_fraction  real NOT NULL CHECK (covered_fraction >= 0 AND covered_fraction < 1),
  is_critical       boolean NOT NULL,   -- class >= 4 AND population >= the year's p75_population
  PRIMARY KEY (analysis_id, pop_grid_id)
);
CREATE INDEX IF NOT EXISTS dss_gap_grid_analysis_subdistrict_idx
  ON spatial.dss_gap_grid (analysis_id, subdistrict_id);
COMMIT;
