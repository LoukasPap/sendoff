import { useState } from 'react'
import { authConfigured, currentUser, signIn, signOut } from '../api/auth'
import { useTheme } from '../state/theme'
import { Icon } from '../ui/Icon'
import styles from './Header.module.css'

/** "Ada Lovelace" -> "AL"; with no name, the first two letters of the email. */
function initials(name: string | undefined, email: string): string {
  const words = name?.split(/\s+/).filter(Boolean) ?? []
  if (words.length === 0) return email.slice(0, 2).toUpperCase()
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
}

export function Header() {
  const { theme, setTheme } = useTheme()
  // Signing in and out both leave the page, so this is read once per page load.
  const [user] = useState(currentUser)
  const [photoFailed, setPhotoFailed] = useState(false)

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
        <span className={styles.workspace}>{user ? 'Synced to your account' : 'Saved in this browser'}</span>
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
        {user ? (
          <>
            <span
              className={styles.profile}
              role="img"
              aria-label={`Signed in as ${user.name ?? user.email}`}
              title={user.email}
            >
              {user.picture && !photoFailed ? (
                <img
                  className={styles.photo}
                  src={user.picture}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setPhotoFailed(true)}
                />
              ) : (
                initials(user.name, user.email)
              )}
            </span>
            <button type="button" className="btn" onClick={signOut}>
              Sign out
            </button>
          </>
        ) : (
          authConfigured && (
            <button type="button" className="btn" onClick={() => void signIn()}>
              <Icon name="google" />
              Sign in<span className={styles.wide}>&nbsp;with Google</span>
            </button>
          )
        )}
      </div>
    </header>
  )
}
