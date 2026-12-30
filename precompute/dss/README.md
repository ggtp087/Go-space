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

## Recommended sites (DSS function 3) — `recommend.py`

Where a new open public space would bring the most people without access
within a 400 m walk, for **2025 only**. Sites have population potential only:
**land availability is not checked**.

- **Assumed park size**: the median `ops_area_sqm` of the 15-minute parks
  (`ops_type_id` 2) open by 2025 — 1,110.2 m² (519 parks). Stored in
  `assumed_area_sqm` and in the method text.
- **Candidates**: the 2025 critical cells of the Gap Grid (run `gap_grid.py`
  first). Each cell's point (the same point `gap_grid.py` measures from)
  snaps to the nearest road node connected to the OPS network; cells on the
  same node are one candidate. A site's sub-district is the sub-district of
  its critical cell's point (a node reached from two sub-districts is a
  candidate in both sub-district lists; citywide it takes the sub-district of
  its most populous critical cell).
- **Service area**: roads within 400 m network distance of the node (edges
  cut at 400 m) buffered 100 m — the method of `e08_precompute.py`.
- **People gained**: uncovered 2025 population only (a cell's population ×
  the share of its uncovered area the service area covers); people already
  inside the 2025 service area are never counted. Each cell counts only its
  part inside its own sub-district (per-sub-district clipped service area, as
  e08), so every "after" figure stays consistent with Eq. 2.4.
- **Greedy maximal covering** (`recommend_rules.py`, lazy evaluation): each
  pick counts only people the earlier picks do not reach yet, so the
  before → after figures are cumulative within each list, *if built in this
  order*. Citywide: top 20 from the 500 candidates with the largest
  first-round gain. Per sub-district: top 5 from that sub-district's own
  candidates (its own top 500).
- **Stored per site**: rank, site and list sub-district, source critical cell,
  the snapped road node (`site_geom`), the service area (clipped to Bangkok,
  for the map), people gained (all / in the site's sub-district), access %
  of the sub-district and of Bangkok before → after, share of OPS % before →
  after (one assumed park added per pick in the site's sub-district).

The script aborts without writing if any cell would be counted twice
(gained > uncovered population) or a list gains more people than Bangkok
has without access.

### What it writes

Only `spatial.dss_recommendations` (DDL in `recommend_schema.sql`,
`CREATE … IF NOT EXISTS`). Each run **TRUNCATEs that table only** and
refills it in one transaction, so it can be re-run; existing tables are only
read. Backup before a re-run:

```sh
pg_dump "$DATABASE_URL" -t spatial.dss_recommendations -Fc \
  -f ~/Downloads/Go-space-backups/dss_recommendations_$(date +%Y%m%d_%H%M%S).dump
```

### Run

Same environment as the Gap Grid (see above):

```sh
PYTHONHOME=~/.cache/gospace-qgis-python "$QGIS/MacOS/python3.12" -s -P precompute/dss/recommend.py
```

Runtime: about 7 minutes on the development Mac — 11 s for the road graph,
about 6 minutes for the service areas and first-round gains of all 20,568
candidate nodes, under 10 s for the 139 greedy lists. 677 rows (20 citywide
+ 657 for the 138 sub-districts with critical cells; a list is shorter than 5
when the sub-district has fewer candidates that still gain anyone), about
3 MB. A re-run gives the same sites (gains equal to 1e-10 people).

### Tests

`test_recommend_rules.py` (plain Python, part of `npm test`) checks the
greedy against a re-evaluate-everyone greedy, that nobody is counted twice,
and the cumulative figures. `server/test/dssRecommend.test.ts` checks the
stored lists (ranks, cumulative chain, greedy order, assumed size, the 20
citywide gains = uncovered people inside the union of their service areas)
and the API.

## Recommended sites per district (DSS function 3, district level) — `recommend_district.py`

A top 5 for every district with critical cells, **2025 only**, built with the
same candidates, service areas, assumed park size (1,110.2 m²) and greedy as
`recommend.py`. A district list cannot be made by merging its sub-districts'
lists: in 13 of 46 districts that would count people twice (up to 2,588 in
Bang Bon).

- **Candidates**: the road nodes of the district's critical cells (its own
  top 500 by first-round gain). A site's sub-district is the sub-district of
  its critical cell's point.
- **Objective**: uncovered 2025 people gained **inside the district**
  (`people_gained_district`). Everyone a pick reaches, wherever they live, is
  stored too (`people_gained`) and removed from what is left to gain, so
  nobody is counted twice (the script aborts otherwise).
- **Figures** (`recommend_rules.py`, `DistrictListFigures`): district access
  % (Eq. 2.4) and share of OPS % (Eq. 2.1, one assumed park per pick) before →
  after, from sums, cumulative *if built in this order*; Bangkok access adds
  everyone reached.

### What it writes

Only `spatial.dss_district_recommendations` (DDL in
`recommend_district_schema.sql`, `CREATE … IF NOT EXISTS`). Each run
**TRUNCATEs that table only** and refills it in one transaction, so it can be
re-run; `spatial.dss_recommendations` and every other table are only read.
Backup before a re-run:

```sh
pg_dump "$DATABASE_URL" -t 'spatial.dss_*' -Fc \
  -f ~/Downloads/Go-space-backups/dss_tables_$(date +%Y%m%d_%H%M%S).dump
```

### Run

```sh
PYTHONHOME=~/.cache/gospace-qgis-python "$QGIS/MacOS/python3.12" -s -P precompute/dss/recommend_district.py
```

Runtime: about 7 minutes (almost all of it the service areas of the 20,568
candidate nodes, as in `recommend.py`). 230 rows (46 districts × 5; the other
4 districts have no critical cells), about 1 MB.

### Tests

`test_recommend_district_rules.py` (plain Python, part of `npm test`) checks
that the list follows people inside the district, nobody is counted twice,
and the cumulative figures. `server/test/dssDistrict.test.ts` checks the
stored lists and the API.

## What changed since last year (DSS function 5) — `access_change.py`

For every year Y from 2018 to 2025 and every sub-district, the change in
access from Y-1 is split into the part due to OPS changes and the part due
to population changes, with a counterfactual (`change_rules.py`):

- A(SA, POP) = people of POP's population grid inside SA's service area /
  total population, counted exactly as the assessment (each cell against
  the sub-district's own clipped merged service area,
  `assessment_results.result_geom`, area-weighted);
- effect of OPS changes = A(SA_Y, POP_Y-1) − A(SA_Y-1, POP_Y-1);
- effect of population changes = A(SA_Y, POP_Y) − A(SA_Y, POP_Y-1);
- the same split in people without access
  (`effect_ops_people + effect_population_people` = change in people
  without access).

The two parts add up to the total change by construction. The script also
checks that A(SA_Y, POP_Y) reproduces `assessment_results` for 2017–2025
and aborts without writing if it does not.

**Alert ("Increase in people without access")**, decided in the API so the threshold
can change without a re-run: rounded people without access now − rounded
previous ≥ 500 (researcher-defined, `UNSERVED_RISE_ALERT` in
`change_rules.py` and `server/src/dss.ts`). Access % alone almost never
falls in this data: no OPS closes, and the population grid changes nearly
uniformly within each sub-district, so drops in access stay below 0.01
point.

**2022**: OPS without a known opening year were given 2022 (no per-OPS flag
exists), so the OPS effect of 2022 also holds spaces that opened earlier;
the app shows a note for 2022.

### What it writes

Only `spatial.dss_access_change` (DDL in `access_change_schema.sql`,
`CREATE … IF NOT EXISTS`): 1,440 rows (8 years × 180 sub-districts). Each
run **TRUNCATEs that table only** and refills it in one transaction, so it
can be re-run; existing tables are only read. Backup before a re-run:

```sh
pg_dump "$DATABASE_URL" -t spatial.dss_access_change -Fc \
  -f ~/Downloads/Go-space-backups/dss_access_change_$(date +%Y%m%d_%H%M%S).dump
```

### Run

Same environment as the Gap Grid (see above); about 30 s (17 overlays of
about 2 s each, run one after another):

```sh
PYTHONHOME=~/.cache/gospace-qgis-python "$QGIS/MacOS/python3.12" -s -P precompute/dss/access_change.py
```

`test_change_rules.py` (plain Python, part of `npm test`) checks the split
and the alert rule; `server/test/dssChange.test.ts` checks the stored rows
against `assessment_results` and the API.
