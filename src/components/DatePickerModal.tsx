import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  MONTHS,
  addDays,
  addMonths,
  daysInMonth,
  formatLongDate,
  parseISO,
  toISO,
  todayISO,
  weekdayMondayFirst,
} from '../lib/dates'
import { Icon } from './Icon'
import { Modal } from './Modal'
import styles from './DatePickerModal.module.css'

const WEEKDAYS = [
  ['Mon', 'Monday'],
  ['Tue', 'Tuesday'],
  ['Wed', 'Wednesday'],
  ['Thu', 'Thursday'],
  ['Fri', 'Friday'],
  ['Sat', 'Saturday'],
  ['Sun', 'Sunday'],
]

interface DatePickerModalProps {
  title: string
  description?: string
  value: string | null
  onSave: (value: string | null) => void
  onCancel: () => void
}

export function DatePickerModal({ title, description, value, onSave, onCancel }: DatePickerModalProps) {
  const today = todayISO()
  const [selected, setSelected] = useState<string | null>(value)
  const [cursor, setCursor] = useState(value ?? today)
  const [initialCursor] = useState(cursor)
  const movedByKeyboard = useRef(false)

  useEffect(() => {
    if (!movedByKeyboard.current) return
    movedByKeyboard.current = false
    document.querySelector<HTMLElement>(`[data-date="${cursor}"]`)?.focus()
  }, [cursor])

  const { y, m } = parseISO(cursor) ?? parseISO(today)!
  const leading = weekdayMondayFirst(y, m, 1)
  const cells: (number | null)[] = [
    ...Array<null>(leading).fill(null),
    ...Array.from({ length: daysInMonth(y, m) }, (_, index) => index + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks = Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7))

  function handleGridKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    const parsed = parseISO(cursor)
    if (!parsed) return
    const weekday = weekdayMondayFirst(parsed.y, parsed.m, parsed.d)
    let next: string | null = null
    switch (event.key) {
      case 'ArrowLeft':
        next = addDays(cursor, -1)
        break
      case 'ArrowRight':
        next = addDays(cursor, 1)
        break
      case 'ArrowUp':
        next = addDays(cursor, -7)
        break
      case 'ArrowDown':
        next = addDays(cursor, 7)
        break
      case 'Home':
        next = addDays(cursor, -weekday)
        break
      case 'End':
        next = addDays(cursor, 6 - weekday)
        break
      case 'PageUp':
        next = addMonths(cursor, event.shiftKey ? -12 : -1)
        break
      case 'PageDown':
        next = addMonths(cursor, event.shiftKey ? 12 : 1)
        break
    }
    if (next === null) return
    event.preventDefault()
    movedByKeyboard.current = true
    setCursor(next)
  }

  return (
    <Modal
      title={title}
      description={description}
      onClose={onCancel}
      initialFocus={`[data-date="${initialCursor}"]`}
      width={336}
      footer={
        <>
          <button type="button" className={`link-btn ${styles.clear}`} onClick={() => setSelected(null)} disabled={selected === null}>
            Clear date
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onSave(selected)}>
            Save
          </button>
        </>
      }
    >
      <div className={styles.nav}>
        <button type="button" className={styles.navButton} aria-label="Previous month" onClick={() => setCursor(addMonths(cursor, -1))}>
          <Icon name="chevron-down" className={styles.prev} />
        </button>
        <div className={styles.month} aria-live="polite">
          {MONTHS[m - 1]} {y}
        </div>
        <button type="button" className={styles.navButton} aria-label="Next month" onClick={() => setCursor(addMonths(cursor, 1))}>
          <Icon name="chevron-down" className={styles.next} />
        </button>
      </div>

      <table className={styles.grid} role="grid" aria-label={`${MONTHS[m - 1]} ${y}`} onKeyDown={handleGridKeyDown}>
        <thead>
          <tr>
            {WEEKDAYS.map(([short, long]) => (
              <th key={short} scope="col" abbr={long} className={styles.weekday}>
                {short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, weekIndex) => (
            <tr key={weekIndex}>
              {week.map((day, dayIndex) => {
                if (day === null) return <td key={dayIndex} />
                const iso = toISO(y, m, day)
                const isSelected = iso === selected
                return (
                  <td key={dayIndex} role="gridcell" aria-selected={isSelected}>
                    <button
                      type="button"
                      data-date={iso}
                      tabIndex={iso === cursor ? 0 : -1}
                      className={`${styles.day} ${isSelected ? styles.selected : ''} ${iso === today ? styles.today : ''}`}
                      aria-label={`${formatLongDate(iso)}${iso === today ? ', today' : ''}`}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setCursor(iso)
                        setSelected(iso)
                      }}
                    >
                      {day}
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <p className={styles.summary} aria-live="polite">
        {selected ? `Selected: ${formatLongDate(selected)}` : 'No date selected'}
      </p>
    </Modal>
  )
}
