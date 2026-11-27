// Dev-only check (no test runner in this project yet): runs checkEquationInputs
// over every loaded area and year once the API store is loaded. Imported from
// main.tsx behind import.meta.env.DEV, so it never ships in a production build.
import { getAllApiResults } from './api/store'
import { checkEquationInputs } from './equationInputs'
import type { RolledUpResult } from './results'

export function runEquationInputChecks(): { checked: number; failures: string[] } {
  const all = getAllApiResults()
  const failures: string[] = []
  for (const { areaId, year, result } of all) {
    const problems = checkEquationInputs(result as RolledUpResult)
    if (problems.length) failures.push(`${areaId} ${year}: ${problems.join('; ')}`)
  }
  for (const failure of failures) console.error(`[equations] ${failure}`)
  console.info(`[equations] dev checks: ${all.length - failures.length}/${all.length} area-years consistent`)
  return { checked: all.length, failures }
}
