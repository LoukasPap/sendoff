import { useTheme } from '../state/theme'
import { Icon } from './Icon'
import styles from './Header.module.css'

export function Header() {
  const { theme, setTheme } = useTheme()

  return (
    <header className={styles.header}>
      <div className={styles.left}>
        <div className={styles.brand}>
          <span className={styles.logo}>
            <Icon name="logo" />
          </span>
          <span className={styles.wordmark}>sendoff</span>
        </div>
        <nav className={styles.nav} aria-label="Primary">
          <a className={styles.navItem} href="/" aria-current="page">
            <Icon name="table" />
            Applications
          </a>
        </nav>
      </div>

      <div className={styles.right}>
        <span className={styles.workspace}>Personal workspace</span>
        <div className={styles.switch} role="group" aria-label="Appearance">
          <button
            type="button"
            className={`${styles.option} ${theme === 'light' ? styles.active : ''}`}
            aria-pressed={theme === 'light'}
            aria-label="Light mode"
            onClick={() => setTheme('light')}
          >
            <Icon name="sun" />
          </button>
          <button
            type="button"
            className={`${styles.option} ${theme === 'dark' ? styles.active : ''}`}
            aria-pressed={theme === 'dark'}
            aria-label="Dark mode"
            onClick={() => setTheme('dark')}
          >
            <Icon name="moon" />
          </button>
        </div>
        <span className={styles.profile} role="img" aria-label="Profile: JD">
          JD
        </span>
      </div>
    </header>
  )
}
