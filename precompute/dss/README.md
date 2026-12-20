# DSS pre-computation

## Gap Grid (DSS function 2) — `gap_grid.py`

For every analysis year 2017–2025, every population grid cell that is not
fully inside the year's merged service area gets:

- `distance_m`: walking distance to the nearest OPS open that year
  (`opened_year <= year`) — straight distance from the cell's point to the
  nearest road node connected to the OPS network, plus that node's network
  distance (one multi-source Dijkstra per year over `spatial.road_networks`,
  undirected, length weights; entrances tied to the nearest road segment, as
  in `~/Downloads/Go-space-GIS/scripts/e08_precompute.py`);
- `distance_class` 1–5, upper bound included: up to 600 m, 600–800,
  800–1,200, 1,200–2,000, more than 2,000 m. Class 1 also holds the few cells
  just outside the service area that are under 400 m by network — the
  service area is roads within 400 m plus a 100 m buffer, so it does not line
  up exactly with node distances;
- `is_critical`: class ≥ 4 (> 1,200 m) and population ≥ that year's P75 of
  the populated cells > 1,200 m (inclusive). P75 per year is stored in
  `spatial.dss_gap_thresholds`, with the method text and script version.

Population = `population_grids.adjusted_population`. A partly covered cell
stores only its uncovered population (same overlay as the assessment), so
the people per sub-district and per year add up exactly to
`total_population - population_with_access` in `spatial.assessment_results`.
The rules are in `gap_rules.py` (tested by `test_gap_rules.py`).

### What it writes

Only `spatial.dss_gap_grid` and `spatial.dss_gap_thresholds` (DDL in
`schema.sql`, `CREATE … IF NOT EXISTS`). Each run **TRUNCATEs those two
tables only** and refills them in one transaction, so it can be re-run; a
failed run leaves the previous results in place. Existing `spatial` tables
are only read (and referenced by foreign keys).

Back up the results before a re-run if you want to keep them:

```sh
pg_dump "$DATABASE_URL" -t spatial.dss_gap_grid -t spatial.dss_gap_thresholds -Fc \
  -f ~/Downloads/Go-space-backups/dss_gap_$(date +%Y%m%d_%H%M%S).dump
```

### Run

It needs numpy, scipy, shapely and psycopg2, which the QGIS app bundles
(the system Python has none of them). QGIS's `python3.12` looks for its
standard library under `$PYTHONHOME/lib/python3.12`, so point it there once
with a symlink:

```sh
cd ~/Downloads/Go-space
QGIS=/Applications/QGIS-final-4_2_3.app/Contents
mkdir -p ~/.cache/gospace-qgis-python/lib
ln -sfn "$QGIS/Resources/python3.12" ~/.cache/gospace-qgis-python/lib/python3.12
set -a; . server/.env; set +a          # DATABASE_URL (+ PGPASSWORD)
PYTHONHOME=~/.cache/gospace-qgis-python "$QGIS/MacOS/python3.12" -s -P precompute/dss/gap_grid.py
```

(`-s -P`: no user site-packages, no current directory on the import path.
Not `-I`, which would ignore `PYTHONHOME`.)

Runtime: about 13–14 minutes on the development Mac — about 11 s to build
the road graph, then about 86–89 s per year, almost all of it the PostGIS
overlay of the cells with the service area. 1,448,885 rows (≈ 160,000 per
year), about 156 MB with indexes. While it runs, the TRUNCATE lock makes
the Gap Grid API wait until the run commits.

Stored values: `distance_m` and `snap_m` to 0.1 m (the class is decided on
the stored distance, so 600.0 is always class 1). `covered_fraction` is a
`real` and is capped at 0.999999 so it stays below 1; `population` keeps the
exact uncovered value.

### Tests

```sh
python3 -m unittest discover -s precompute/dss -p 'test_*.py'
```

(plain Python 3, no packages needed; also part of `npm test`). The API test
`server/test/dssGapGrid.test.ts` checks the stored results against
`assessment_results` and the critical rule against the stored P75.
