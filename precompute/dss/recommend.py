"""DSS function 3 — recommended sites for new open public space (2025).

Candidate sites come from the critical cells of the Gap Grid (gap_grid.py);
a greedy maximal covering picks the sites that would bring the most people
without access into a 400 m walk of a new park: a citywide top 20 and a top 5
for every sub-district with critical cells. Results go to
spatial.dss_recommendations, the only table this script writes. It TRUNCATEs
and refills that table, so it can be re-run. See README.md in this folder.

Method (approved in Phase A):
- Assumed park size = median ops_area_sqm of the 15-minute parks
  (ops_type_id 2) open that year. Sites have population potential only:
  land availability is not checked.
- Candidates: each critical cell's point (on the uncovered part of the cell
  inside its own sub-district, as gap_grid.py) snapped to the nearest road
  node connected to the OPS network. Cells that snap to the same node give the
  same service area, so they are one candidate. A site's sub-district is the
  sub-district of its critical cell's point; a node reached from cells of two
  sub-districts is a candidate in both sub-district lists, and in the citywide
  list it takes the sub-district of its most populous critical cell.
- Service area: roads within 400 m network distance of the node (edges cut at
  400 m, as e08_precompute.py), buffered 100 m.
- People gained = uncovered population only (a cell's population x the share
  of its uncovered area that the service area covers; people already inside
  the 2025 service area are never counted). Each cell counts only its part
  inside its own sub-district, i.e. against that sub-district's clipped piece
  of the service area, as e08 does.
- Citywide: the 500 candidates with the largest first-round gain, top 20.
  Per sub-district: that sub-district's own candidates (its own top 500), top 5.
- Before -> after figures are cumulative within each list ("if built in this
  order"); see recommend_rules.py.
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
from shapely.ops import substring

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gap_grid import build_graph, log, script_version  # noqa: E402
from recommend_rules import ListFigures, lazy_greedy  # noqa: E402

YEAR = 2025
REACH_M = 400.0
BUFFER_M = 100.0
CANDIDATE_CAP = 500
CITYWIDE_TOP = 20
SUBDISTRICT_TOP = 5
PARK_TYPE_ID = 2  # 15-minute parks
HERE = os.path.dirname(os.path.abspath(__file__))

METHOD = (
    'recommend.py @ {version}, year {year}. Assumed park size {assumed:,.1f} m2 = median ops_area_sqm of the {parks} '
    '15-minute parks (ops_type_id 2) open by {year}; sites have population potential only, land availability not '
    'checked. Candidates: {critical:,} critical cells (dss_gap_grid) -> point on the uncovered part of the cell inside '
    'its own sub-district -> nearest road node connected to the OPS network = {nodes:,} candidate nodes. Service area '
    '= roads within 400 m network distance (edges cut at 400 m) buffered 100 m, as e08_precompute.py. People gained = '
    'uncovered 2025 population only, area-weighted, each cell counted only inside its own sub-district (per-sub-district '
    'clipped service area, as e08). Greedy maximal covering (lazy evaluation): citywide top {city_top} from the top '
    '{cap} candidates by first-round gain; per sub-district top {sd_top} from that sub-district\'s own candidates '
    '(its own top {cap}). Site sub-district = sub-district of the critical cell\'s point. Before -> after figures are '
    'cumulative within each list (if built in this order); share adds one assumed park per pick in the site\'s '
    'sub-district.'
)

CELLS_SQL = """
  select g.pop_grid_id, g.subdistrict_id, g.population, g.is_critical, coalesce(p.adjusted_population, 0)::float8,
         st_area(p.pop_grid_geom),
         st_asbinary(case when r.result_geom is null or not st_intersects(p.pop_grid_geom, r.result_geom) then p.pop_grid_geom
                          else st_collectionextract(st_difference(p.pop_grid_geom, r.result_geom), 3) end),
         st_within(p.pop_grid_geom, s.subdistrict_geom)
    from spatial.dss_gap_grid g
    join spatial.assessments a on a.analysis_id = g.analysis_id
    join spatial.assessment_results r on r.assessment_id = a.assessment_id and r.subdistrict_id = g.subdistrict_id
    join spatial.population_grids p on p.pop_grid_id = g.pop_grid_id
    join spatial.subdistricts s on s.subdistrict_id = g.subdistrict_id
   where g.analysis_id = %s
   order by g.pop_grid_id"""

# The critical cells' points: the same point gap_grid.py measures the distance from.
CANDIDATE_POINTS_SQL = """
  select g.pop_grid_id, g.subdistrict_id, st_x(q.pt), st_y(q.pt)
    from spatial.dss_gap_grid g
    join spatial.assessments a on a.analysis_id = g.analysis_id
    join spatial.assessment_results r on r.assessment_id = a.assessment_id and r.subdistrict_id = g.subdistrict_id
    join spatial.population_grids p on p.pop_grid_id = g.pop_grid_id
    join spatial.subdistricts sd on sd.subdistrict_id = g.subdistrict_id
    cross join lateral (select coalesce(
       st_pointonsurface(nullif(st_collectionextract(st_difference(st_intersection(p.pop_grid_geom, sd.subdistrict_geom),
                         coalesce(r.result_geom, 'POLYGON EMPTY'::geometry)), 3), 'POLYGON EMPTY'::geometry)),
       st_pointonsurface(nullif(st_collectionextract(st_difference(p.pop_grid_geom,
                         coalesce(r.result_geom, 'POLYGON EMPTY'::geometry)), 3), 'POLYGON EMPTY'::geometry))) as pt) q
   where g.analysis_id = %s and g.is_critical
   order by g.pop_grid_id"""

INSERT_SQL = """
  INSERT INTO spatial.dss_recommendations (
    analysis_id, scope, scope_subdistrict_id, rank, subdistrict_id, pop_grid_id, site_geom, snap_m, service_area_geom,
    people_gained, people_gained_subdistrict, subdistrict_access_before, subdistrict_access_after,
    bangkok_access_before, bangkok_access_after, share_before, share_after, assumed_area_sqm, method)
  VALUES (%s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 32647), %s, ST_Multi(ST_GeomFromWKB(%s, 32647)),
          %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"""


class ServiceAreas:
    """Service areas along the road graph: roads within 400 m of a node, buffered 100 m."""

    def __init__(self, graph, edges):
        self.graph = graph
        self.edges = edges
        self.adjacent = [[] for _ in range(graph.shape[0])]
        for i, (u, v, _, _) in enumerate(edges):
            self.adjacent[u].append(i)
            if v != u:
                self.adjacent[v].append(i)

    def of(self, node):
        d = dijkstra(self.graph, directed=False, indices=int(node), limit=REACH_M + 1e-4)
        seen, parts = set(), []
        for n in np.nonzero(np.isfinite(d))[0]:
            for e in self.adjacent[n]:
                if e in seen:
                    continue
                seen.add(e)
                u, v, length, geom = self.edges[e]
                left_u = REACH_M - d[u] if np.isfinite(d[u]) else -1.0
                left_v = REACH_M - d[v] if np.isfinite(d[v]) else -1.0
                if left_u < 0 and left_v < 0:
                    continue
                if max(left_u, 0) + max(left_v, 0) >= length:
                    parts.append(geom)
                else:  # reached from one or both ends, but not all the way along
                    if left_u > 0:
                        parts.append(substring(geom, 0, left_u))
                    if left_v > 0:
                        parts.append(substring(geom, length - left_v, length))
        if not parts:
            return None
        return shapely.buffer(shapely.union_all(parts), BUFFER_M)


def to_multipolygon(geom):
    polygons = [g for g in shapely.get_parts(geom) if g.geom_type == 'Polygon' and not g.is_empty]
    return shapely.MultiPolygon(polygons)


def main():
    url = os.environ.get('DATABASE_URL')
    if not url:
        sys.exit('DATABASE_URL is not set (see README.md)')
    conn = psycopg2.connect(url, options='-c statement_timeout=0')
    conn.autocommit = True
    cur = conn.cursor()
    with open(os.path.join(HERE, 'recommend_schema.sql'), encoding='utf-8') as f:
        cur.execute(f.read())  # CREATE ... IF NOT EXISTS, in its own transaction
    log('schema ready (spatial.dss_recommendations)')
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

    # --- cells outside the 2025 service area: what is left to gain ---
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
    # Only the part inside its own sub-district can be gained (as the assessment counts it). PostGIS's
    # st_within can answer differently for cells lying exactly on a boundary depending on the query plan, so
    # a cell is clipped when either PostGIS or shapely says it is not inside: the result no longer depends on it.
    for g in subdistrict_geom.values():
        shapely.prepare(g)
    own = np.array([subdistrict_geom[sd] for sd in cell_sd], dtype=object)
    outside = np.nonzero(~np.array([r[7] for r in rows]) | ~shapely.within(uncovered, own))[0]
    uncovered[outside] = shapely.intersection(uncovered[outside], own[outside])
    cell_tree = shapely.STRtree(uncovered)
    log(f'{len(rows):,} cells outside the service area, {cell_pop.sum():,.0f} people; {len(outside):,} cross their sub-district edge')

    # --- candidates ---
    cur.execute(CANDIDATE_POINTS_SQL, (analysis_id,))
    crit = cur.fetchall()
    snap, nearest = node_tree.query(np.array([(r[2], r[3]) for r in crit]), k=1)
    position = {int(c): i for i, c in enumerate(cell_id)}
    by_sd_node = {}  # (sub-district, node) -> its most populous critical cell (pop_grid_id, snap)
    by_node = {}     # node -> (sub-district, pop_grid_id, snap) of its most populous critical cell
    for (pop_grid_id, sd, _, _), s, k in zip(crit, snap, nearest):
        node = int(connected_idx[k])
        pop = cell_pop[position[pop_grid_id]]
        best = by_sd_node.get((sd, node))
        if best is None or pop > cell_pop[position[best[0]]]:
            by_sd_node[(sd, node)] = (pop_grid_id, float(s))
        best = by_node.get(node)
        if best is None or pop > cell_pop[position[best[1]]]:
            by_node[node] = (sd, pop_grid_id, float(s))
    shared = len(by_sd_node) - len(by_node)
    log(f'candidates: {len(crit):,} critical cells -> {len(by_node):,} road nodes '
        f'({len(by_sd_node):,} sub-district/node pairs; {shared} nodes shared by two sub-districts); '
        f'snap median {np.median(snap):.0f} m, max {snap.max():.0f} m')

    # --- every candidate's service area and first-round gain ---
    started = time.time()
    areas = ServiceAreas(graph, edges)
    service_area, first_gain = {}, {}

    def overlap(sa, remaining):
        idx = cell_tree.query(sa, predicate='intersects')
        if len(idx) == 0:
            return idx, np.zeros(0)
        return idx, density[idx] * shapely.area(shapely.intersection(remaining[idx], sa))

    for n, node in enumerate(sorted(by_node), 1):
        sa = areas.of(node)
        service_area[node] = sa
        first_gain[node] = float(overlap(sa, uncovered)[1].sum()) if sa is not None else 0.0
        if n % 5000 == 0:
            log(f'  {n:,} service areas')
    log(f'service areas + first-round gains for {len(by_node):,} candidates: {time.time() - started:.0f}s')

    cur.execute('select ar.subdistrict_id, ar.total_population::float8, ar.population_with_access::float8, '
                'ar.total_area_sqm::float8, ar.ops_area_sqm::float8 from spatial.assessment_results ar '
                'join spatial.assessments a using (assessment_id) where a.analysis_id = %s', (analysis_id,))
    assessment = {r[0]: r[1:] for r in cur.fetchall()}
    without_access = sum(v[0] - v[1] for v in assessment.values())

    def run_list(candidates, k, site_sd_of):
        """candidates: [(node, sub-district of the site)] ranked; returns rows for the list."""
        remaining = uncovered.copy()
        gained_cell = np.zeros(len(cell_id))
        figures = ListFigures(assessment, assumed)
        by_sd_of_pick = {}

        def current_gain(cand):
            return float(overlap(service_area[cand[0]], remaining)[1].sum())

        def take(cand):
            sa = service_area[cand[0]]
            idx, got = overlap(sa, remaining)
            gained_cell[idx] += got
            remaining[idx] = shapely.difference(remaining[idx], sa)
            per_sd = {}
            for j, g in zip(idx, got):
                per_sd[int(cell_sd[j])] = per_sd.get(int(cell_sd[j]), 0.0) + float(g)
            by_sd_of_pick[cand] = per_sd
            return float(got.sum())

        picks = lazy_greedy([(c, first_gain[c[0]]) for c in candidates], current_gain, take, k)
        over = float((gained_cell - cell_pop).max())
        total = sum(g for _, g in picks)
        if over > 1e-6 or total > without_access:
            raise RuntimeError(f'double count: max(gained - uncovered) {over}, total {total} vs {without_access}')
        return [(cand, figures.record(site_sd_of(cand), by_sd_of_pick[cand])) for cand, _ in picks], over

    def ranked(nodes_with_sd):
        return sorted(nodes_with_sd, key=lambda c: (-first_gain[c[0]], c[0]))[:CANDIDATE_CAP]

    out = []  # (scope, scope_sd, rank, site_sd, node, pop_grid_id, snap, figures)
    city_candidates = ranked([(node, sd) for node, (sd, _, _) in by_node.items()])
    city, over = run_list(city_candidates, CITYWIDE_TOP, lambda c: c[1])
    for rank, (cand, fig) in enumerate(city, 1):
        node, sd = cand
        out.append(('citywide', None, rank, sd, node, by_node[node][1], by_node[node][2], fig))
    log(f'citywide: {len(city_candidates)} candidates -> top {len(city)}; {sum(f["people_gained"] for _, f in city):,.0f} people; '
        f'max(gained - uncovered) {over:.6f}')

    per_sd = {}
    for sd, node in by_sd_node:
        per_sd.setdefault(sd, []).append((node, sd))
    worst = 0.0
    started = time.time()
    for sd in sorted(per_sd):
        picks, over = run_list(ranked(per_sd[sd]), SUBDISTRICT_TOP, lambda c: c[1])
        worst = max(worst, over)
        for rank, (cand, fig) in enumerate(picks, 1):
            pop_grid_id, s = by_sd_node[(sd, cand[0])]
            out.append(('subdistrict', sd, rank, sd, cand[0], pop_grid_id, s, fig))
    sd_rows = sum(1 for r in out if r[0] == 'subdistrict')
    log(f'per sub-district: {len(per_sd)} sub-districts (largest {max(len(v) for v in per_sd.values()):,} candidates, '
        f'capped at {CANDIDATE_CAP}) -> {sd_rows} sites; max(gained - uncovered) {worst:.6f}; {time.time() - started:.0f}s')

    method = METHOD.format(version=script_version(), year=YEAR, assumed=assumed, parks=parks, critical=len(crit),
                           nodes=len(by_node), city_top=CITYWIDE_TOP, cap=CANDIDATE_CAP, sd_top=SUBDISTRICT_TOP)
    bangkok = shapely.union_all(list(subdistrict_geom.values()))
    params = []
    for scope, scope_sd, rank, site_sd, node, pop_grid_id, s, fig in out:
        sa = to_multipolygon(shapely.intersection(service_area[node], bangkok))
        x, y = node_xy[node]
        params.append((analysis_id, scope, scope_sd, rank, site_sd, int(pop_grid_id), float(x), float(y), round(s, 1),
                       psycopg2.Binary(wkb.dumps(sa)), fig['people_gained'], fig['people_gained_subdistrict'],
                       fig['subdistrict_access_before'], fig['subdistrict_access_after'], fig['bangkok_access_before'],
                       fig['bangkok_access_after'], fig['share_before'], fig['share_after'], assumed, method))

    # The only write statements: TRUNCATE + INSERT into spatial.dss_recommendations, one transaction.
    cur.execute('TRUNCATE spatial.dss_recommendations RESTART IDENTITY')
    cur.executemany(INSERT_SQL, params)
    conn.commit()
    conn.autocommit = True
    cur.execute('ANALYZE spatial.dss_recommendations')

    print('\nCITYWIDE TOP 5')
    cur.execute('select subdistrict_id, subdistrict_name_en from spatial.subdistricts')
    names = dict(cur.fetchall())
    for rank, (cand, f) in enumerate(city[:5], 1):
        print(f"  {rank}. {names[cand[1]]}: +{f['people_gained']:,.0f} people "
              f"({f['people_gained'] - f['people_gained_subdistrict']:,.0f} in neighbouring sub-districts); "
              f"access {f['subdistrict_access_before']:.1f}% -> {f['subdistrict_access_after']:.1f}%; "
              f"Bangkok {f['bangkok_access_before']:.2f}% -> {f['bangkok_access_after']:.2f}%; "
              f"share {f['share_before']:.2f}% -> {f['share_after']:.2f}%")
    log(f'done: {len(params)} rows ({len(city)} citywide, {sd_rows} per sub-district); method: {method}')
    conn.close()


if __name__ == '__main__':
    main()
