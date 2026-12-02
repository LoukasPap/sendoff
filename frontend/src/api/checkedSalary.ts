// The salary rules of the real backend, for the local and mock versions of it.

import { mergeSalary, salaryProblem } from '../domain/salary'
import type { ApplicationDraft, SalaryRange } from '../domain/types'
import { ApiError } from './types'

/**
 * Works out the salary a write leaves (a field left out keeps its stored value) and refuses it
 * when the server would. Returns the patch with both ends filled in.
 */
export function checkedSalary(current: SalaryRange, patch: Partial<ApplicationDraft>): Partial<ApplicationDraft> {
  if (!('salary' in patch) && !('salaryMax' in patch)) return patch
  const merged = mergeSalary(current, patch)
  if (salaryProblem(merged)) throw new ApiError('The server rejected the request.', 400)
  return { ...patch, ...merged }
}
