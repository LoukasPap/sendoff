import type { StatusFilter } from '../domain/types'

export const tabId = (status: StatusFilter) => `tab-${status}`
