import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import type { SalaryPeriod } from '../domain/salary'

const STORAGE_KEY = 'sendoff-salary-period'

function readStoredPeriod(): SalaryPeriod {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'month' ? 'month' : 'year'
  } catch {
    return 'year'
  }
}

interface SalaryPeriodContextValue {
  /** How salaries are shown. They are always saved and typed per year. */
  period: SalaryPeriod
  setPeriod: (period: SalaryPeriod) => void
}

const SalaryPeriodContext = createContext<SalaryPeriodContextValue>({ period: 'year', setPeriod: () => {} })

export function SalaryPeriodProvider({ children }: { children: ReactNode }) {
  const [period, setPeriodState] = useState<SalaryPeriod>(readStoredPeriod)

  const setPeriod = useCallback((next: SalaryPeriod) => {
    setPeriodState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Storage can be unavailable; the choice still applies for this session.
    }
  }, [])

  const value = useMemo(() => ({ period, setPeriod }), [period, setPeriod])
  return <SalaryPeriodContext.Provider value={value}>{children}</SalaryPeriodContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSalaryPeriod(): SalaryPeriodContextValue {
  return useContext(SalaryPeriodContext)
}
