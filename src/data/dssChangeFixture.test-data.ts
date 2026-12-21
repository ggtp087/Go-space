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

/** A new OPS reached 400 people, but the population outside service areas grew by 1,050; access moved. */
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

/** Stored values (spatial.dss_access_change), Sam Sen Nok 2022: a new OPS, access 13.94% → 18.66%. */
export const SAM_SEN_NOK_2022: AccessChange = {
  ...GROWTH_NO_OPS,
  total_population_prev: 35_295.660238,
  total_population_now: 35_386.781559,
  people_without_prev: 30_375.444998517585,
  people_without_counterfactual: 28_710.543236727546,
  people_without_now: 28_784.680831588692,
  access_prev: 13.940000573173053,
  access_counterfactual: 18.657016066192707,
  access_now: 18.656968609602707,
  effect_ops: 4.7170154930196535,
  effect_population: -4.745658999993907e-5,
  effect_ops_people: -1_664.901761790039,
  effect_population_people: 74.13759486114577,
  rise: -1_590,
  alert: false,
}

/** Stored values, Bang Chan 2022: the one 2018-2025 alert where new OPS reached people. */
export const BANG_CHAN_2022: AccessChange = {
  ...GROWTH_NO_OPS,
  total_population_prev: 96_313.541992,
  total_population_now: 97_561.674197,
  people_without_prev: 89_406.81257370149,
  people_without_counterfactual: 89_274.28782291232,
  people_without_now: 90_431.29626429614,
  access_prev: 7.171088587804402,
  access_counterfactual: 7.308685802119473,
  access_now: 7.308585047757529,
  effect_ops: 0.137597214315071,
  effect_population: -0.00010075436194334486,
  effect_ops_people: -132.52475078917632,
  effect_population_people: 1_157.0084413838194,
  rise: 1_024,
  alert: true,
}

export const ALERTS_FIXTURE: AlertsResponse = {
  year: 2018,
  previous_year: 2017,
  threshold_people: 500,
  unknown_opening_year_note: false,
  alerts: [GROWTH_NO_OPS, GROWTH_OUTPACED],
}

export const CHANGE_FIXTURE: ChangeResponse = { year: 2022, previous_year: 2021, threshold_people: 500, unknown_opening_year_note: true, change: GROWTH_OUTPACED }
