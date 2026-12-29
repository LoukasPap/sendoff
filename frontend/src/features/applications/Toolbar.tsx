import { useRef, useState, type KeyboardEvent } from 'react'
import { gmailAvailable, gmailReturn } from '../../api/gmail'
import { tabId } from '../../lib/ids'
import { STATUS_FILTERS, type StatusFilter } from '../../domain/types'
import type { BoardSettings } from '../../domain/boardSettings'
import { useSalaryPeriod } from '../../state/salaryPeriod'
import { Icon } from '../../ui/Icon'
import { BoardSettingsDialog } from './BoardSettingsDialog'
import { SalaryPeriodSwitch } from './SalaryPeriodSwitch'
import styles from './Toolbar.module.css'

interface ToolbarProps {
  query: string
  onQueryChange: (query: string) => void
  status: StatusFilter
  onStatusChange: (status: StatusFilter) => void
  counts: Record<StatusFilter, number>
  /** True while any cell edit is being persisted. */
  saving: boolean
  panelId: string
  board: BoardSettings
  onBoardSave: (next: BoardSettings, attempt: number) => Promise<void>
}

export function Toolbar({ query, onQueryChange, status, onStatusChange, counts, saving, panelId, board, onBoardSave }: ToolbarProps) {
  // Open at once when Google's page has just sent the browser back, to show how connecting Gmail ended.
  const [settingsOpen, setSettingsOpen] = useState(() => gmailReturn() !== null && gmailAvailable())
  const { period, setPeriod } = useSalaryPeriod()
  const searchRef = useRef<HTMLInputElement>(null)

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = STATUS_FILTERS.indexOf(status)
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % STATUS_FILTERS.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + STATUS_FILTERS.length) % STATUS_FILTERS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = STATUS_FILTERS.length - 1
    else return
    event.preventDefault()
    onStatusChange(STATUS_FILTERS[next])
    document.getElementById(tabId(STATUS_FILTERS[next]))?.focus()
  }

  return (
    <div className={styles.toolbar}>
      <div className={styles.left}>
        <div className={styles.search}>
          <Icon name="search" />
          <input
            ref={searchRef}
            type="search"
            className={styles.searchInput}
            placeholder="Search role or company"
            aria-label="Search applications by role or company"
            value={query}
            autoComplete="off"
            onChange={(event) => onQueryChange(event.target.value)}
          />
          {query && (
            <button
              type="button"
              className={styles.clear}
              aria-label="Clear search"
              title="Clear search"
              onClick={() => {
                onQueryChange('')
                searchRef.current?.focus()
              }}
            >
              <Icon name="close" />
            </button>
          )}
        </div>

        <div className={styles.tabs} role="tablist" aria-label="Filter by status" onKeyDown={handleTabKeyDown}>
          {STATUS_FILTERS.map((filter) => {
            const selected = filter === status
            return (
              <button
                key={filter}
                id={tabId(filter)}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={panelId}
                tabIndex={selected ? 0 : -1}
                className={`${styles.tab} ${selected ? styles.selected : ''}`}
                onClick={() => onStatusChange(filter)}
              >
                {filter}
                <span className="sr-only">, {counts[filter]}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className={styles.right}>
        <p className={styles.saving} role="status">
          {saving && (
            <>
              <span className="spinner" aria-hidden="true" />
              Saving…
            </>
          )}
        </p>
        <div className={styles.convention}>
          Salaries in EUR per
          <SalaryPeriodSwitch value={period} onChange={setPeriod} />
        </div>
        <button
          type="button"
          className={styles.settings}
          aria-label="Board settings"
          title="Board settings"
          aria-haspopup="dialog"
          onClick={() => setSettingsOpen(true)}
          data-board-settings
        >
          <Icon name="settings" />
        </button>
      </div>
      {settingsOpen && (
        <BoardSettingsDialog
          settings={board}
          onSave={onBoardSave}
          onClose={() => {
            setSettingsOpen(false)
            document.querySelector<HTMLElement>('[data-board-settings]')?.focus()
          }}
        />
      )}
    </div>
  )
}
