"""DSS function 3 at district level — a top 5 of recommended sites per district (2025).

The same candidates, service areas, park size and greedy maximal covering as
recommend.py, run once per district: candidates = the road nodes of the
district's critical cells; objective = people gained INSIDE the district
(people_gained_district). Everyone a pick reaches (people_gained, also stored)
is removed from what is left to gain, so nobody is counted twice. Results go to
spatial.dss_district_recommendations, the only table this script writes. It
TRUNCATEs and refills that table in one transaction, so it can be re-run.
spatial.dss_recommendations is read-only here. See README.md in this folder.
"""
import os
import sys
import time

import numpy as np
import psycopg2
import shapely
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from shapely import wkb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gap_grid import build_graph, log, script_version  # noqa: E402
from recommend import CANDIDATE_CAP, CANDIDATE_POINTS_SQL, CELLS_SQL, PARK_TYPE_ID, YEAR, ServiceAreas, to_multipolygon  # noqa: E402
from recommend_rules import DistrictListFigures, lazy_greedy  # noqa: E402

DISTRICT_TOP = 5
HERE = os.path.dirname(os.path.abspath(__file__))

METHOD = (
    'recommend_district.py @ {version}, year {year}. Same candidates, service areas (roads within 400 m network '
    'distance, edges cut at 400 m, buffered 100 m) and assumed park size ({assumed:,.1f} m2, median of the {parks} '
    '15-minute parks open by {year}) as recommend.py; sites have population potential only, land availability not '
    'checked. Per district: candidates = road nodes of the district\'s critical cells (its own top {cap} by first-round '
    'gain); greedy maximal covering (lazy evaluation), top {top}; objective = uncovered 2025 people gained inside the '
    'district (people_gained_district), area-weighted, each cell counted inside its own sub-district as e08; everyone '
    'reached (people_gained) is removed from what is left, so nobody is counted twice. Site sub-district = sub-district '
    'of the critical cell\'s point. Before -> after figures are cumulative within each list (if built in this order); '
    'district access and share of OPS from sums (one assumed park per pick).'
)

INSERT_SQL = """
  INSERT INTO spatial.dss_district_recommendations (
    analysis_id, district_id, rank, subdistrict_id, pop_grid_id, site_geom, snap_m, service_area_geom,
    people_gained, people_gained_district, district_access_before, district_access_after,
    bangkok_access_before, bangkok_access_after, share_before, share_after, assumed_area_sqm, method)
  VALUES (%s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 32647), %s, ST_Multi(ST_GeomFromWKB(%s, 32647)),
          %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"""


def main():
    url = os.environ.get('DATABASE_URL')
    if not url:
        sys.exit('DATABASE_URL is not set (see README.md)')
    started_all = time.time()
    conn = psycopg2.connect(url, options='-c statement_timeout=0')
    conn.autocommit = True
    cur = conn.cursor()
    with open(os.path.join(HERE, 'recommend_district_schema.sql'), encoding='utf-8') as f:
        cur.execute(f.read())  # CREATE ... IF NOT EXISTS, in its own transaction
    log('schema ready (spatial.dss_district_recommendations)')
    conn.autocommit = False

    cur.execute('select analysis_id from spatial.analysis where analysis_year = %s', (YEAR,))
    (analysis_id,) = cur.fetchone()
    cur.execute('select count(*) from spatial.dss_gap_grid where analysis_id = %s', (analysis_id,))
    if cur.fetchone()[0] == 0:
        sys.exit(f'No Gap Grid for {YEAR}: run gap_grid.py first')
    cur.execute('select count(*), percentile_cont(0.5) within group (order by ops_area_sqm) from spatial.open_public_spaces '
                'where ops_type_id = %s and opened_year <= %s', (PARK_TYPE_ID, YEAR))
    parks, median_area = cur.fetchone()
    assumed = round(float(median_area), 1)
    log(f'assumed park size: {assumed:,.1f} m2 (median of {parks} 15-minute parks open by {YEAR})')

    graph, node_xy, entrances, edges = build_graph(cur, with_edges=True)
    sources = sorted({node for _, opened, node in entrances if opened <= YEAR})
    connected = np.isfinite(dijkstra(graph, directed=False, indices=sources, min_only=True))
    connected_idx = np.nonzero(connected)[0]
    node_tree = cKDTree(node_xy[connected])

    # --- cells outside the 2025 service area (as recommend.py) ---
    cur.execute(CELLS_SQL, (analysis_id,))
    rows = cur.fetchall()
    cell_id = np.array([r[0] for r in rows])
    cell_sd = np.array([r[1] for r in rows])
    cell_pop = np.array([r[2] for r in rows], dtype=float)
    cell_area = np.array([r[5] for r in rows], dtype=float)
    density = np.where(cell_area > 0, np.array([r[4] for r in rows], dtype=float) / np.where(cell_area > 0, cell_area, 1), 0.0)
    uncovered = np.array([wkb.loads(bytes(r[6])) for r in rows], dtype=object)
    check = np.abs(density * shapely.area(uncovered) - cell_pop).max()
    if check > 1e-3:
        sys.exit(f'uncovered area x density does not match dss_gap_grid.population (max diff {check})')
    cur.execute('select subdistrict_id, st_asbinary(subdistrict_geom) from spatial.subdistricts')
    subdistrict_geom = {sid: wkb.loads(bytes(g)) for sid, g in cur.fetchall()}
    for g in subdistrict_geom.values():
        shapely.prepare(g)
    own = np.array([subdistrict_geom[sd] for sd in cell_sd], dtype=object)
    outside = np.nonzero(~np.array([r[7] for r in rows]) | ~shapely.within(uncovered, own))[0]
    uncovered[outside] = shapely.intersection(uncovered[outside], own[outside])
    cell_tree = shapely.STRtree(uncovered)
    log(f'{len(rows):,} cells outside the service area, {cell_pop.sum():,.0f} people')

    cur.execute('select subdistrict_id, district_id from spatial.subdistricts')
    sd_district = dict(cur.fetchall())
    cell_district = np.array([sd_district[int(s)] for s in cell_sd])

    # --- candidates: (district, node) -> its most populous critical cell ---
    cur.execute(CANDIDATE_POINTS_SQL, (analysis_id,))
    crit = cur.fetchall()
    snap, nearest = node_tree.query(np.array([(r[2], r[3]) for r in crit]), k=1)
    position = {int(c): i for i, c in enumerate(cell_id)}
    by_d_node = {}
    for (pop_grid_id, sd, _, _), s, k in zip(crit, snap, nearest):
        node = int(connected_idx[k])
        d = sd_district[sd]
        best = by_d_node.get((d, node))
        if best is None or cell_pop[position[pop_grid_id]] > cell_pop[position[best[0]]]:
            by_d_node[(d, node)] = (pop_grid_id, float(s), sd)
    nodes = sorted({node for _, node in by_d_node})
    log(f'candidates: {len(crit):,} critical cells -> {len(by_d_node):,} district/node pairs ({len(nodes):,} road nodes)')

    # --- service areas, and each candidate's first-round gain inside its district ---
    started = time.time()
    areas = ServiceAreas(graph, edges)
    service_area = {node: areas.of(node) for node in nodes}
    log(f'service areas for {len(nodes):,} candidates: {time.time() - started:.0f}s')

    def overlap(sa, remaining):
        idx = cell_tree.query(sa, predicate='intersects')
        if len(idx) == 0:
            return idx, np.zeros(0)
        return idx, density[idx] * shapely.area(shapely.intersection(remaining[idx], sa))

    def inside_gain(node, d, remaining):
        sa = service_area[node]
        if sa is None:
            return 0.0
        idx, got = overlap(sa, remaining)
        return float(got[cell_district[idx] == d].sum()) if len(idx) else 0.0

    cur.execute('select s.district_id, sum(ar.total_population)::float8, sum(ar.population_with_access)::float8, '
                'sum(ar.total_area_sqm)::float8, sum(ar.ops_area_sqm)::float8 from spatial.assessment_results ar '
                'join spatial.assessments a using (assessment_id) join spatial.subdistricts s using (subdistrict_id) '
                'where a.analysis_id = %s group by 1', (analysis_id,))
    district = {r[0]: r[1:] for r in cur.fetchall()}
    bangkok = (sum(v[0] for v in district.values()), sum(v[1] for v in district.values()))

    # --- one list per district ---
    started = time.time()
    per_d = {}
    for d, node in by_d_node:
        per_d.setdefault(d, []).append(node)
    out, worst = [], 0.0
    for d in sorted(per_d):
        first = {n: inside_gain(n, d, uncovered) for n in per_d[d]}
        candidates = sorted(per_d[d], key=lambda n: (-first[n], n))[:CANDIDATE_CAP]
        remaining = uncovered.copy()
        gained_cell = np.zeros(len(cell_id))
        figures = DistrictListFigures(district[d], bangkok, assumed)
        recorded = []

        def take(n):
            idx, got = overlap(service_area[n], remaining)
            gained_cell[idx] += got
            remaining[idx] = shapely.difference(remaining[idx], service_area[n])
            inside = float(got[cell_district[idx] == d].sum()) if len(idx) else 0.0
            recorded.append(figures.record(inside, float(got.sum())))
            return inside

        picks = lazy_greedy([(n, first[n]) for n in candidates], lambda n: inside_gain(n, d, remaining), take, DISTRICT_TOP)
        over = float((gained_cell - cell_pop).max())
        worst = max(worst, over)
        if over > 1e-6:
            raise RuntimeError(f'double count in district {d}: max(gained - uncovered) {over}')
        for rank, ((n, _), fig) in enumerate(zip(picks, recorded), 1):
            pop_grid_id, s, site_sd = by_d_node[(d, n)]
            out.append((d, rank, site_sd, n, pop_grid_id, s, fig))
    log(f'per district: {len(per_d)} districts (largest {max(len(v) for v in per_d.values()):,} candidates, capped at '
        f'{CANDIDATE_CAP}) -> {len(out)} sites; max(gained - uncovered) {worst:.2e}; {time.time() - started:.0f}s')

    method = METHOD.format(version=script_version(), year=YEAR, assumed=assumed, parks=parks, cap=CANDIDATE_CAP, top=DISTRICT_TOP)
    bangkok_geom = shapely.union_all(list(subdistrict_geom.values()))
    params = []
    for d, rank, site_sd, node, pop_grid_id, s, fig in out:
        sa = to_multipolygon(shapely.intersection(service_area[node], bangkok_geom))
        x, y = node_xy[node]
        params.append((analysis_id, d, rank, site_sd, int(pop_grid_id), float(x), float(y), round(s, 1), psycopg2.Binary(wkb.dumps(sa)),
                       fig['people_gained'], fig['people_gained_district'], fig['district_access_before'], fig['district_access_after'],
                       fig['bangkok_access_before'], fig['bangkok_access_after'], fig['share_before'], fig['share_after'], assumed, method))

    # The only write statements: TRUNCATE + INSERT into spatial.dss_district_recommendations, one transaction.
    cur.execute('TRUNCATE spatial.dss_district_recommendations RESTART IDENTITY')
    cur.executemany(INSERT_SQL, params)
    conn.commit()
    conn.autocommit = True
    cur.execute('ANALYZE spatial.dss_district_recommendations')
    log(f'done: {len(params)} rows in {time.time() - started_all:.0f}s; method: {method}')
    conn.close()


if __name__ == '__main__':
    main()
