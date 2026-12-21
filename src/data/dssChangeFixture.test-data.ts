import type { AccessChange, AlertsResponse, ChangeResponse } from './dssChange'

// Shaped like /api/dss/alerts and /api/dss/change; made-up codes, figures
// close to Bang Chan 2018 (population grew, no new OPS reached it).
export const GROWTH_NO_OPS: AccessChange = {
  subdistrict_code: '990101',
  subdistrict_name_en: 'Sub-district 990101',
  subdistrict_name_th: 'แขวง 990101',
  district_code: '9901',
  district_name_en: 'District 9901',
  district_name_th: 'เขต 9901',
  total_population_prev: 90_519.2,
  total_population_now: 92_412.4,
  people_without_prev: 84_029.3,
  people_without_counterfactual: 84_029.3,
  people_without_now: 85_786.2,
  access_prev: 7.17,
  access_counterfactual: 7.17,
  access_now: 7.169,
  effect_ops: 0,
  effect_population: -0.001,
  effect_ops_people: 0,
  effect_population_people: 1_756.9,
  rise: 1_757,
  alert: true,
}

/** A new OPS reached 400 people, but growth outpaced it; access moved. */
export const GROWTH_OUTPACED: AccessChange = {
  ...GROWTH_NO_OPS,
  subdistrict_code: '990102',
  subdistrict_name_en: 'Sub-district 990102',
  subdistrict_name_th: 'แขวง 990102',
  people_without_prev: 10_000,
  people_without_counterfactual: 9_600,
  people_without_now: 10_650,
  total_population_prev: 20_000,
  total_population_now: 22_000,
  access_prev: 50,
  access_counterfactual: 52,
  access_now: 51.590909,
  effect_ops: 2,
  effect_population: -0.409091,
  effect_ops_people: -400,
  effect_population_people: 1_050,
  rise: 650,
}

export const ALERTS_FIXTURE: AlertsResponse = {
  year: 2018,
  previous_year: 2017,
  threshold_people: 500,
  unknown_opening_year_note: false,
  alerts: [GROWTH_NO_OPS, GROWTH_OUTPACED],
}

export const CHANGE_FIXTURE: ChangeResponse = { year: 2022, previous_year: 2021, threshold_people: 500, unknown_opening_year_note: true, change: GROWTH_OUTPACED }
