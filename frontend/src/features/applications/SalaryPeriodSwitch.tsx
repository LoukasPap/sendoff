import type { SalaryPeriod } from '../../domain/salary'
import { SegmentedControl } from '../../ui/SegmentedControl'

const PERIODS: { value: SalaryPeriod; label: string }[] = [
  { value: 'year', label: 'Year' },
  { value: 'month', label: 'Month' },
]

/** Shows salaries per year or per month. */
export function SalaryPeriodSwitch({ value, onChange }: { value: SalaryPeriod; onChange: (period: SalaryPeriod) => void }) {
  return <SegmentedControl label="Show salaries per" value={value} options={PERIODS} onChange={onChange} />
}
