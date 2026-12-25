// DSS function 1 — priority ranking with a rule-based cause label.
// Researcher-defined criteria (not an official standard):
//   low access = access_pct < 40 (the two lowest classes of the 20% scale)
//   low share  = share_ops_pct < the median share of the 180 sub-districts
//                in the same year (percentile_cont(0.5), computed in SQL)
//   low access AND low share      -> 'few_ops'        ("Few OPS")
//   low access AND NOT low share  -> 'hard_to_reach'  ("OPS present, hard to reach")
//   NOT low access                -> null             (no cause label)
// A value exactly at a threshold is NOT low (strictly below only).

export const LOW_ACCESS_BELOW_PCT = 40

export const PRIORITY_LABELS = ['few_ops', 'hard_to_reach'] as const
export type PriorityLabel = (typeof PRIORITY_LABELS)[number]

export function priorityLabel(accessPct: number, shareOpsPct: number, medianShareOpsPct: number): PriorityLabel | null {
  if (!(accessPct < LOW_ACCESS_BELOW_PCT)) return null
  return shareOpsPct < medianShareOpsPct ? 'few_ops' : 'hard_to_reach'
}

// DSS function 4 — gap to targets.
//   access target: set by the user (0-100 %), Eq. 2.4 access %; default 50,
//                 adapted from Green Bangkok 2030 (BMA, Environment Department),
//                 whose target is public green space within 400 m covering at
//                 least 50% of Bangkok's area; GO SPAce applies the figure to
//                 the share of people within a 400 m walk
//   800 m access: (population_with_access + people in dss_gap_grid cells with
//                 distance_m <= 800) / total_population — walking distance to
//                 the nearest OPS from the Gap Grid (15-minute park distance)
//   OPS area per person: ops_area_sqm / total_population, compared with the
//                 Green Bangkok 2030 target of 10 m2 of green space per person
// District / Bangkok: SUM the raw values first, then divide.

export const DEFAULT_ACCESS_TARGET_PCT = 50
export const WALK_800_M = 800
export const GREEN_BANGKOK_SQM_PER_PERSON = 10

/** Rounding slack: a value within this of the target counts as reaching it. */
const TARGET_EPSILON = 1e-9

export type TargetFigures = {
  total_population: number
  population_with_access: number
  ops_area_sqm: number
  /** People outside the service area within 800 m (dss_gap_grid). */
  people_within_800m_outside: number
}

export function targetMeasures(f: TargetFigures, targetPct: number) {
  const total = f.total_population
  const accessPct = total > 0 ? (f.population_with_access / total) * 100 : 0
  const neededPeople = Math.max(0, (targetPct / 100) * total - f.population_with_access)
  return {
    total_population: total,
    population_with_access: f.population_with_access,
    access_pct: accessPct,
    target_pct: targetPct,
    gap_pct_points: Math.max(0, targetPct - accessPct),
    people_needed: neededPeople,
    access_800m_people: f.population_with_access + f.people_within_800m_outside,
    access_800m_pct: total > 0 ? ((f.population_with_access + f.people_within_800m_outside) / total) * 100 : 0,
    ops_area_sqm: f.ops_area_sqm,
    ops_sqm_per_person: total > 0 ? f.ops_area_sqm / total : 0,
  }
}

export type PathSite = { rank: number; people_gained: number; subdistrict_access_after: number }

/**
 * How many of the sub-district's recommended sites (in greedy order, with
 * cumulative access after each) are needed to reach the target. 0 when the
 * sub-district already reaches it; null when the whole list falls short
 * (reached_access_pct then says how far it gets).
 */
export function pathToTarget(accessPct: number, sites: readonly PathSite[], targetPct: number) {
  if (accessPct >= targetPct - TARGET_EPSILON) return { sites_needed: 0, reached: true, reached_access_pct: accessPct, sites_available: sites.length }
  for (let i = 0; i < sites.length; i++) {
    if (sites[i].subdistrict_access_after >= targetPct - TARGET_EPSILON)
      return { sites_needed: i + 1, reached: true, reached_access_pct: sites[i].subdistrict_access_after, sites_available: sites.length }
  }
  const last = sites.length > 0 ? sites[sites.length - 1].subdistrict_access_after : accessPct
  return { sites_needed: null, reached: false, reached_access_pct: last, sites_available: sites.length }
}

/** The access target from the query: 0-100, up to 1 decimal; default 50. */
export function isValidTargetText(raw: string): boolean {
  return /^\d{1,3}(\.\d)?$/.test(raw) && Number(raw) <= 100
}

// DSS function 5 — unserved people rising / what changed since last year.
// Pre-computed split in spatial.dss_access_change (precompute/dss/access_change.py).
//   alert: people without access, as whole people, rose by >= UNSERVED_RISE_ALERT
//          from the previous year (researcher-defined, not an official criterion;
//          the same value as precompute/dss/change_rules.py)
//   2022:  OPS without a known opening year were given 2022, so that year's OPS
//          effect also holds spaces that opened earlier.

export const UNSERVED_RISE_ALERT = 500
export const UNKNOWN_OPENING_YEAR = 2022

/** The rise as shown: whole people now minus whole people before. */
export function unservedRise(peopleWithoutPrev: number, peopleWithoutNow: number): number {
  return Math.round(peopleWithoutNow) - Math.round(peopleWithoutPrev)
}

export function isUnservedAlert(peopleWithoutPrev: number, peopleWithoutNow: number, threshold = UNSERVED_RISE_ALERT): boolean {
  return unservedRise(peopleWithoutPrev, peopleWithoutNow) >= threshold
}

/**
 * The district alert: a district (about 106,000 people on average, against
 * about 30,000 for a sub-district) alerts when its people without access, as
 * whole people, rose by >= 1,000. Researcher-defined, not an official criterion.
 */
export const DISTRICT_UNSERVED_RISE_ALERT = 1000

/** Summed people of spatial.dss_access_change for an area (district or Bangkok). */
export type ChangeSums = { tp: number; tn: number; wp: number; wc: number; wn: number }

/**
 * The split of an area's change from its summed people (never an average of
 * percentages): access recomputed from the sums for the previous year, the
 * counterfactual (previous population, this year's service areas) and this
 * year; effects = differences, so they add up exactly.
 */
export function changeFromSums(s: ChangeSums) {
  const accessPrev = ((s.tp - s.wp) / s.tp) * 100
  const accessCf = ((s.tp - s.wc) / s.tp) * 100
  const accessNow = ((s.tn - s.wn) / s.tn) * 100
  return {
    total_population_prev: s.tp,
    total_population_now: s.tn,
    people_without_prev: s.wp,
    people_without_counterfactual: s.wc,
    people_without_now: s.wn,
    access_prev: accessPrev,
    access_counterfactual: accessCf,
    access_now: accessNow,
    effect_ops: accessCf - accessPrev,
    effect_population: accessNow - accessCf,
    effect_ops_people: s.wc - s.wp,
    effect_population_people: s.wn - s.wc,
    rise: unservedRise(s.wp, s.wn),
  }
}
