import type { SalaryRange } from './types'

export type SalaryPeriod = 'year' | 'month'

/** The messages the server sends for a bad salary range (see docs/salary-range.md). */
export const SALARY_MESSAGES = {
  negative: 'Salary can’t be negative.',
  needsSalary: 'Enter a salary before its maximum.',
  belowSalary: 'The maximum can’t be below the salary.',
} as const

export interface SalaryProblem {
  /** The input to flag: the minimum or the maximum. */
  path: 'salary' | 'salaryMax'
  message: string
}

/** The first thing wrong with a range, using the server's rules, or null when it is fine. */
export function salaryProblem({ salary, salaryMax }: SalaryRange): SalaryProblem | null {
  if (salary !== null && salary < 0) return { path: 'salary', message: SALARY_MESSAGES.negative }
  if (salaryMax !== null && salaryMax < 0) return { path: 'salaryMax', message: SALARY_MESSAGES.negative }
  if (salaryMax !== null && salary === null) return { path: 'salaryMax', message: SALARY_MESSAGES.needsSalary }
  if (salaryMax !== null && salary !== null && salaryMax < salary) {
    return { path: 'salaryMax', message: SALARY_MESSAGES.belowSalary }
  }
  return null
}

/**
 * What a PATCH leaves stored, the way the server works it out: a field left out keeps its stored
 * value, `{ salary: null }` clears the maximum too, and `{ salaryMax: null }` makes a single value.
 */
export function mergeSalary(current: SalaryRange, patch: Partial<SalaryRange>): SalaryRange {
  const salary = 'salary' in patch ? (patch.salary ?? null) : current.salary
  const clearsMax = 'salary' in patch && patch.salary === null && !('salaryMax' in patch)
  const salaryMax = clearsMax ? null : 'salaryMax' in patch ? (patch.salaryMax ?? null) : current.salaryMax
  return { salary, salaryMax }
}
