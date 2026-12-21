"""DSS function 5 — what changed since last year (2018–2025), split into OPS and population.

For each year Y and sub-district, the change in access from Y-1 is split with
a counterfactual (change_rules.py): the previous year's population inside this
year's service area. Results go to spatial.dss_access_change, the only table
this script writes. It TRUNCATEs and refills that table in one transaction,
so it can be re-run. See README.md in this folder.

A(SA, POP) is counted exactly as the assessment (e08_precompute.py): each
population cell of the sub-district (spatial.population_grids of POP's
population year) against the sub-district's own clipped merged service area
(assessment_results.result_geom of SA's year), area-weighted. The script
checks that A(SA_Y, POP_Y) reproduces assessment_results and aborts without
writing if it does not.
"""
import os
import sys

import psycopg2

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from change_rules import UNSERVED_RISE_ALERT, is_alert, split_change  # noqa: E402
from gap_grid import log, script_version  # noqa: E402

YEARS = range(2018, 2026)  # Y; Y-1 = 2017..2024 (= server/src/yearRange.ts MIN_YEAR..MAX_YEAR)
UNKNOWN_OPENING_YEAR = 2022  # OPS without a known opening year were given 2022 (no per-OPS flag exists)
HERE = os.path.dirname(os.path.abspath(__file__))

METHOD = (
    'access_change.py @ {version}. A(SA, POP) = people of POP\'s population grid inside SA\'s per-sub-district '
    'clipped merged service area (assessment_results.result_geom), area-weighted, / total population, as e08. '
    'effect_ops = A(SA_Y, POP_Y-1) - A(SA_Y-1, POP_Y-1); effect_population = A(SA_Y, POP_Y) - A(SA_Y, POP_Y-1); '
    'the same split in people without access. Alert (decided in the API): rounded people without access now - '
    'rounded previous >= {alert}. Year {unknown}: OPS without a known opening year were given {unknown}, so its OPS '
    'effect also holds spaces that opened earlier.'
)

# Per sub-district: total population of POP's year, and the part inside SA's year's service area.
OVERLAY_SQL = """
  select g.subdistrict_id, sum(coalesce(g.adjusted_population, 0))::float8,
         sum(coalesce(g.adjusted_population, 0) *
             case when r.result_geom is null or not st_intersects(g.pop_grid_geom, r.result_geom) then 0
                  when st_within(g.pop_grid_geom, r.result_geom) then 1
                  else st_area(st_intersection(g.pop_grid_geom, r.result_geom)) / nullif(st_area(g.pop_grid_geom), 0) end)::float8
    from spatial.population_grids g
    join spatial.analysis an on an.analysis_year = %(sa)s
    join spatial.assessments a on a.analysis_id = an.analysis_id
    join spatial.assessment_results r on r.assessment_id = a.assessment_id and r.subdistrict_id = g.subdistrict_id
   where g.year = (select population_year from spatial.analysis where analysis_year = %(pop)s)
   group by g.subdistrict_id"""

INSERT_SQL = """
  INSERT INTO spatial.dss_access_change (
    analysis_id, subdistrict_id, total_population_prev, total_population_now, people_without_prev,
    people_without_counterfactual, people_without_now, access_prev, access_counterfactual, access_now,
    effect_ops, effect_population, effect_ops_people, effect_population_people, method)
  VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"""


def overlay(cur, sa_year, pop_year):
    cur.execute(OVERLAY_SQL, {'sa': sa_year, 'pop': pop_year})
    return {sd: (total, inside) for sd, total, inside in cur.fetchall()}


def main():
    url = os.environ.get('DATABASE_URL')
    if not url:
        sys.exit('DATABASE_URL is not set (see README.md)')
    method = METHOD.format(version=script_version(), alert=UNSERVED_RISE_ALERT, unknown=UNKNOWN_OPENING_YEAR)
    conn = psycopg2.connect(url, options='-c statement_timeout=0')
    conn.autocommit = True
    cur = conn.cursor()
    with open(os.path.join(HERE, 'access_change_schema.sql'), encoding='utf-8') as f:
        cur.execute(f.read())  # CREATE ... IF NOT EXISTS, in its own transaction
    log('schema ready (spatial.dss_access_change)')
    conn.autocommit = False

    cur.execute("""select an.analysis_year, an.analysis_id, ar.subdistrict_id, ar.total_population::float8,
                          ar.population_with_access::float8, ar.access_pct::float8
                     from spatial.assessment_results ar join spatial.assessments a using (assessment_id)
                     join spatial.analysis an using (analysis_id)
                    where an.analysis_year between %s and %s""", (min(YEARS) - 1, max(YEARS)))
    assessment, analysis_id = {}, {}
    for year, aid, sd, total, with_access, pct in cur.fetchall():
        assessment[(year, sd)] = (total, with_access, pct)
        analysis_id[year] = aid

    same = {y: overlay(cur, y, y) for y in range(min(YEARS) - 1, max(YEARS) + 1)}
    worst = 0.0
    for y, rows in same.items():
        if len(rows) != 180:
            sys.exit(f'{y}: {len(rows)} sub-districts in the overlay, expected 180')
        for sd, (total, inside) in rows.items():
            a_total, a_with, a_pct = assessment[(y, sd)]
            worst = max(worst, abs(total - a_total), abs(inside - a_with), abs(inside / total * 100 - a_pct))
    if worst > 1e-6:
        sys.exit(f'A(SA_Y, POP_Y) does not reproduce assessment_results (max diff {worst}); nothing written')
    log(f'A(SA_Y, POP_Y) = assessment_results for 2017-2025 (max diff {worst:.1e})')

    params, alerts = [], {}
    for y in YEARS:
        counterfactual = overlay(cur, y, y - 1)
        alerts[y] = 0
        for sd in sorted(same[y]):
            total_prev, inside_prev = same[y - 1][sd]
            total_cf, inside_cf = counterfactual[sd]
            if abs(total_cf - total_prev) > 1e-6:
                sys.exit(f'{y} sub-district {sd}: counterfactual population differs from the previous year')
            total_now, inside_now = same[y][sd]
            r = split_change(total_prev, inside_prev, inside_cf, total_now, inside_now)
            alerts[y] += is_alert(r['people_without_prev'], r['people_without_now'])
            params.append((analysis_id[y], sd, r['total_population_prev'], r['total_population_now'], r['people_without_prev'],
                           r['people_without_counterfactual'], r['people_without_now'], r['access_prev'],
                           r['access_counterfactual'], r['access_now'], r['effect_ops'], r['effect_population'],
                           r['effect_ops_people'], r['effect_population_people'], method))
        log(f'{y}: {len(same[y])} sub-districts; {alerts[y]} alerts (rise >= {UNSERVED_RISE_ALERT})')

    # The only write statements: TRUNCATE + INSERT into spatial.dss_access_change, one transaction.
    cur.execute('TRUNCATE spatial.dss_access_change')
    cur.executemany(INSERT_SQL, params)
    conn.commit()
    conn.autocommit = True
    cur.execute('ANALYZE spatial.dss_access_change')
    log(f'done: {len(params)} rows; alerts per year {list(alerts.values())}; method: {method}')
    conn.close()


if __name__ == '__main__':
    main()
