-- OPS count consistency check (Map dropdown counts / Dashboard OPS KPI).
--
-- Rule: each OPS is counted once, in open_public_spaces.primary_subdistrict_id,
-- if opened_year <= the year. OPS that overlap more than one sub-district are
-- counted in primary_subdistrict_id, the sub-district that holds the largest part.
--
-- Checks, for every year 2017–2025 × every type (t = 0 "All types", 1..4 = ops_type_id):
--   1. each district's count = the sum of its sub-districts' counts
--   2. the Bangkok count     = the sum of the districts' counts
--   3. every OPS belongs to exactly one sub-district
--
-- Read-only. Run:  psql "$DATABASE_URL" -f server/sql/checks/ops_counts_check.sql
-- Expected: 2250 district rows and 45 Bangkok rows checked, and 0 on every
-- mismatch line ("district != sum(sub-districts)", "Bangkok != sum(districts)",
-- "OPS in no / several sub-districts").

with years as (select generate_series(2017,2025) y),
types as (select 0 t union all select ops_type_id from spatial.open_public_space_types),
sub as (
  select yy.y, tt.t, s.subdistrict_id, s.district_id,
         count(o.ops_id) filter (where o.opened_year <= yy.y and (tt.t = 0 or o.ops_type_id = tt.t)) n
    from years yy cross join types tt cross join spatial.subdistricts s
    left join spatial.open_public_spaces o on o.primary_subdistrict_id = s.subdistrict_id
   group by 1,2,3,4),
dist_direct as (
  select yy.y, tt.t, d.district_id,
         count(o.ops_id) filter (where o.opened_year <= yy.y and (tt.t = 0 or o.ops_type_id = tt.t)) n
    from years yy cross join types tt cross join spatial.districts d
    left join spatial.subdistricts s on s.district_id = d.district_id
    left join spatial.open_public_spaces o on o.primary_subdistrict_id = s.subdistrict_id
   group by 1,2,3),
bkk_direct as (
  select yy.y, tt.t, count(o.ops_id) filter (where o.opened_year <= yy.y and (tt.t = 0 or o.ops_type_id = tt.t)) n
    from years yy cross join types tt cross join spatial.open_public_spaces o group by 1,2),
sub_vs_dist as (
  select dd.y, dd.t, dd.district_id, dd.n, coalesce(sum(s.n),0) sum_sub
    from dist_direct dd left join sub s using (y, t, district_id) group by 1,2,3,4),
dist_vs_bkk as (
  select b.y, b.t, b.n, (select sum(n) from dist_direct dd where dd.y=b.y and dd.t=b.t) sum_dist from bkk_direct b)
select 'district rows checked', count(*) from sub_vs_dist
union all select 'district != sum(sub-districts)', count(*) from sub_vs_dist where n <> sum_sub
union all select 'Bangkok rows checked', count(*) from dist_vs_bkk
union all select 'Bangkok != sum(districts)', count(*) from dist_vs_bkk where n <> sum_dist
union all select 'OPS in no / several sub-districts', count(*) from (select o.ops_id from spatial.open_public_spaces o left join spatial.subdistricts s on s.subdistrict_id=o.primary_subdistrict_id group by 1 having count(s.subdistrict_id)<>1) z;
