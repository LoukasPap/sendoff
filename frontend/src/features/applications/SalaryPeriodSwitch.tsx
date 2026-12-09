import type { SalaryPeriod } from '../../domain/salary'
import styles from './SalaryPeriodSwitch.module.css'

const PERIODS: { period: SalaryPeriod; label: string }[] = [
  { period: 'year', label: 'Year' },
  { period: 'month', label: 'Month' },
]

/** Shows salaries per year or per month. */
export function SalaryPeriodSwitch({ value, onChange }: { value: SalaryPeriod; onChange: (period: SalaryPeriod) => void }) {
  return (
    <div className={styles.switch} role="group" aria-label="Show salaries per">
      {PERIODS.map(({ period, label }) => (
        <button
          key={period}
          type="button"
          className={styles.option}
          aria-pressed={period === value}
          onClick={() => onChange(period)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
