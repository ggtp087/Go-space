"""DSS function 2 — Gap Grid pre-computation (2017–2025).

For each analysis year, every population grid cell that is not fully inside
the year's merged service area gets the walking distance to the nearest OPS
open that year (opened_year <= year), a distance class and a critical flag.
Results go to spatial.dss_gap_grid and spatial.dss_gap_thresholds — the only
tables this script writes (it TRUNCATEs and refills them, so it can be re-run).
See README.md in this folder for how to run it.

Method (approved in Phase A):
- Road graph as ~/Downloads/Go-space-GIS/scripts/e08_precompute.py
  (build_lines): spatial.road_networks, nodes = line end points rounded to
  1 mm, undirected, weight = length; each entrance
  (spatial.open_public_space_entrances) is tied to its nearest road segment,
  which is split at the projected point.
- One multi-source Dijkstra per year from the entrance nodes of the OPS open
  that year -> network distance to the nearest open OPS for every node.
- Cells: the year's spatial.population_grids, each against its own
  sub-district's merged service area (assessment_results.result_geom) — the
  same overlay as the assessment, so the stored people add up exactly to
  total_population - population_with_access. Fully covered cells are not
  stored; a partly covered cell stores only its uncovered population.
- A cell's representative point = a point on the uncovered part of the cell
  inside its own sub-district; distance = straight distance to the nearest
  road node connected to the OPS network + that node's network distance.
- Classes and the critical rule: gap_rules.py.
"""
import io
import os
import subprocess
import sys
import time

import numpy as np
import psycopg2
import shapely
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from shapely import wkb
from shapely.ops import substring

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gap_rules import CLASS_UPPER_BOUNDS_M, critical_threshold, distance_class, is_critical  # noqa: E402

YEARS = range(2017, 2026)  # = server/src/yearRange.ts MIN_YEAR..MAX_YEAR
COVERED_FRACTION_MAX = 0.999999  # covered_fraction is real (float4); see the COPY below
HERE = os.path.dirname(os.path.abspath(__file__))
T0 = time.time()


def log(message):
    print(f'[{time.time() - T0:7.1f}s] {message}', flush=True)


def script_version():
    def git(*args):
        return subprocess.run(['git', *args], cwd=HERE, capture_output=True, text=True).stdout.strip()
    commit = git('rev-parse', '--short', 'HEAD') or 'unknown'
    dirty = git('status', '--porcelain', '--', '.')
    return commit + ('-dirty' if dirty else '')


METHOD = (
    'gap_grid.py @ {version}. Cell point = point on the uncovered part of the cell inside its own sub-district '
    '(population = adjusted_population x uncovered share, the assessment overlay). Distance = straight distance to the '
    'nearest road node connected to the OPS network + multi-source Dijkstra network distance (spatial.road_networks, '
    'undirected, length weights; entrances snapped to the nearest road, segment split, as e08_precompute.py) to the '
    'nearest OPS open that year. Classes (m, upper bound included): 1 <=600, 2 600-800, 3 800-1200, 4 1200-2000, '
    '5 >2000. Critical: class >= 4 and population >= P75 (linear) of the populated class >= 4 cells of the year.'
)

CELLS_SQL = """
  select g.pop_grid_id, g.subdistrict_id, coalesce(g.adjusted_population, 0)::float8, c0.covered::float8,
         st_x(p.pt), st_y(p.pt)
    from spatial.population_grids g
    join spatial.analysis an on an.analysis_year = %s and g.year = an.population_year
    join spatial.assessments a on a.analysis_id = an.analysis_id
    join spatial.assessment_results r on r.assessment_id = a.assessment_id and r.subdistrict_id = g.subdistrict_id
    join spatial.subdistricts sd on sd.subdistrict_id = g.subdistrict_id
    cross join lateral (
      select case when r.result_geom is null or not st_intersects(g.pop_grid_geom, r.result_geom) then 0
                  when st_within(g.pop_grid_geom, r.result_geom) then 1
                  else st_area(st_intersection(g.pop_grid_geom, r.result_geom)) / nullif(st_area(g.pop_grid_geom), 0) end as covered) c0
    cross join lateral (
      select coalesce(
               st_pointonsurface(nullif(st_collectionextract(st_difference(st_intersection(g.pop_grid_geom, sd.subdistrict_geom),
                                 coalesce(r.result_geom, 'POLYGON EMPTY'::geometry)), 3), 'POLYGON EMPTY'::geometry)),
               st_pointonsurface(nullif(st_collectionextract(st_difference(g.pop_grid_geom,
                                 coalesce(r.result_geom, 'POLYGON EMPTY'::geometry)), 3), 'POLYGON EMPTY'::geometry))) as pt) p
   where c0.covered < 1 and p.pt is not null and not st_isempty(p.pt)"""


def build_graph(cur, with_edges=False):
    """The e08 road graph with entrances tied in. Returns (G, node_xy, entrances[(ops_id, opened_year, node)]);
    with_edges=True also returns the edge list [(u, v, length, LineString)] (split pieces cut with substring),
    which recommend.py needs to draw service areas along the roads."""
    cur.execute('select st_asbinary(road_geom) from spatial.road_networks')
    key = {}

    def nid(x, y):
        k = (round(x, 3), round(y, 3))
        if k not in key:
            key[k] = len(key)
        return key[k]

    edges = []  # [u, v, length, geom]
    for (g,) in cur.fetchall():
        geom = wkb.loads(bytes(g))
        if geom.geom_type == 'MultiLineString':
            geom = geom.geoms[0]
        length = geom.length
        if length <= 0:
            continue
        (x0, y0), (x1, y1) = geom.coords[0], geom.coords[-1]
        edges.append([nid(x0, y0), nid(x1, y1), length, geom])
    log(f'roads: {len(edges):,} edges, {len(key):,} nodes')

    cur.execute("""select e.ops_id, o.opened_year, st_x(e.entrance_geom), st_y(e.entrance_geom)
                     from spatial.open_public_space_entrances e join spatial.open_public_spaces o using (ops_id)
                    where o.opened_year is not null""")
    entrances = cur.fetchall()
    points = shapely.points([(x, y) for _, _, x, y in entrances])
    (_, nearest_edge), snap = shapely.STRtree([e[3] for e in edges]).query_nearest(points, all_matches=False, return_distance=True)
    log(f'entrances: {len(entrances):,}; snapped to roads (median {np.median(snap):.1f} m, max {snap.max():.1f} m)')

    splits = {}
    for i in range(len(entrances)):
        e = int(nearest_edge[i])
        splits.setdefault(e, []).append((edges[e][3].project(points[i]), i))
    next_node = len(key)
    entrance_node = [None] * len(entrances)
    split_xy = {}
    new_edges, replaced = [], set()
    for e, items in splits.items():
        u, v, length, geom = edges[e]
        replaced.add(e)
        positions, nodes = [0.0], [u]
        for along, i in sorted(items):
            along = min(max(along, 0.0), length)
            if along <= 1e-6:
                node = u
            elif along >= length - 1e-6:
                node = v
            else:
                node = next_node
                next_node += 1
                positions.append(along)
                nodes.append(node)
                q = geom.interpolate(along)
                split_xy[node] = (q.x, q.y)
            entrance_node[i] = node
        positions.append(length)
        nodes.append(v)
        for k in range(len(positions) - 1):
            piece = substring(geom, positions[k], positions[k + 1]) if with_edges else None
            new_edges.append([nodes[k], nodes[k + 1], positions[k + 1] - positions[k], piece])
    edges = [edges[i] for i in range(len(edges)) if i not in replaced] + new_edges

    weights = {}
    for u, v, length, _ in edges:
        if u == v:
            continue
        k = (min(u, v), max(u, v))
        w = max(length, 1e-6)
        if k not in weights or w < weights[k]:
            weights[k] = w
    pairs = list(weights)
    n = next_node
    graph = csr_matrix(([weights[k] for k in pairs], ([k[0] for k in pairs], [k[1] for k in pairs])), shape=(n, n))
    node_xy = np.zeros((n, 2))
    for (x, y), i in key.items():
        node_xy[i] = (x, y)
    for i, (x, y) in split_xy.items():
        node_xy[i] = (x, y)
    log(f'graph: {n:,} nodes, {len(pairs):,} undirected edges')
    entrance_list = [(ops, year, entrance_node[i]) for i, (ops, year, _, _) in enumerate(entrances)]
    if with_edges:
        return graph, node_xy, entrance_list, edges
    return graph, node_xy, entrance_list


def compute_year(cur, year, graph, node_xy, entrances):
    sources = sorted({node for _, opened, node in entrances if opened <= year})
    dist = dijkstra(graph, directed=False, indices=sources, min_only=True)
    connected = np.isfinite(dist)
    tree = cKDTree(node_xy[connected])
    connected_dist = dist[connected]

    cur.execute('select analysis_id from spatial.analysis where analysis_year = %s', (year,))
    (analysis_id,) = cur.fetchone()
    cur.execute(CELLS_SQL, (year,))
    rows = cur.fetchall()
    points = np.array([(r[4], r[5]) for r in rows], dtype=float)
    snap, nearest = tree.query(points, k=1)
    distance = snap + connected_dist[nearest]

    cells = []
    for r, s, d in zip(rows, snap, distance):
        population = r[2] * (1.0 - r[3])
        # Distances are stored to 0.1 m; classify the stored value, so a stored 600.0 is always class 1.
        d = round(float(d), 1)
        cells.append((r[0], r[1], d, round(float(s), 1), distance_class(d), population, r[3]))
    p75 = critical_threshold((c[4], c[5]) for c in cells)
    critical = [is_critical(c[4], c[5], p75) for c in cells]
    far_count = sum(1 for c in cells if c[4] >= 4 and c[5] > 0)
    return analysis_id, cells, critical, p75, far_count, len(sources)


def main():
    url = os.environ.get('DATABASE_URL')
    if not url:
        sys.exit('DATABASE_URL is not set (see README.md)')
    method = METHOD.format(version=script_version())
    conn = psycopg2.connect(url, options='-c statement_timeout=0')
    conn.autocommit = True
    cur = conn.cursor()
    with open(os.path.join(HERE, 'schema.sql'), encoding='utf-8') as f:
        cur.execute(f.read())  # CREATE ... IF NOT EXISTS, in its own transaction
    log('schema ready (spatial.dss_gap_grid, spatial.dss_gap_thresholds)')

    conn.autocommit = False
    graph, node_xy, entrances = build_graph(cur)
    # The only write statements: TRUNCATE + COPY/INSERT into the two dss_ tables, one transaction.
    cur.execute('TRUNCATE spatial.dss_gap_grid, spatial.dss_gap_thresholds')
    total = 0
    for year in YEARS:
        started = time.time()
        analysis_id, cells, critical, p75, far_count, n_sources = compute_year(cur, year, graph, node_xy, entrances)
        buf = io.StringIO()
        for c, crit in zip(cells, critical):
            # covered_fraction is a real (float4): a cell covered 0.99999999998 would round to 1.0 and break the
            # "< 1" check, so it is stored capped at 0.999999. population keeps the exact uncovered value.
            covered = min(c[6], COVERED_FRACTION_MAX)
            buf.write(f'{analysis_id}\t{c[0]}\t{c[1]}\t{c[2]:.1f}\t{c[3]:.1f}\t{c[4]}\t{c[5]!r}\t{covered!r}\t{"t" if crit else "f"}\n')
        buf.seek(0)
        cur.copy_expert(
            'COPY spatial.dss_gap_grid (analysis_id, pop_grid_id, subdistrict_id, distance_m, snap_m, distance_class, '
            'population, covered_fraction, is_critical) FROM STDIN', buf)
        critical_people = sum(c[5] for c, crit in zip(cells, critical) if crit)
        cur.execute(
            'INSERT INTO spatial.dss_gap_thresholds (analysis_id, p75_population, far_cell_count, critical_cell_count, '
            'critical_population, method) VALUES (%s, %s, %s, %s, %s, %s)',
            (analysis_id, p75, far_count, sum(critical), critical_people, method))
        total += len(cells)
        people = sum(c[5] for c in cells)
        log(f'{year}: {len(cells):,} cells, {people:,.0f} people outside; P75 {p75:.2f}; '
            f'critical {sum(critical):,} cells / {critical_people:,.0f} people; {n_sources:,} entrance nodes; {time.time() - started:.0f}s')
    conn.commit()
    conn.autocommit = True
    cur.execute('ANALYZE spatial.dss_gap_grid')
    cur.execute('ANALYZE spatial.dss_gap_thresholds')
    log(f'done: {total:,} rows; classes (upper bounds, m) {CLASS_UPPER_BOUNDS_M}; method: {method}')
    conn.close()


if __name__ == '__main__':
    main()
