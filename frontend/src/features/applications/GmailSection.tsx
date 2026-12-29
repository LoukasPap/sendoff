import { useEffect, useState } from 'react'
import { currentUser } from '../../api/auth'
import { clearGmailReturn, disconnectGmail, getGmailStatus, gmailConnectUrl, gmailReturn } from '../../api/gmail'
import type { GmailOutcome, GmailStatus } from '../../domain/gmail'
import { useAnnounce } from '../../state/announcer'
import { Icon } from '../../ui/Icon'
import styles from './BoardSettingsDialog.module.css'

interface Message {
  text: string
  error?: boolean
}

/** Only the Google account the user signed in with can be connected. Null for the dev user and the demo. */
const signedInEmail = currentUser()?.email ?? null

const RETURNED: Record<GmailOutcome, Message> = {
  connected: { text: 'Gmail connected.' },
  cancelled: { text: 'Gmail wasn’t connected.' },
  'missing-permission': {
    text: 'Gmail wasn’t connected: tick “Send email on your behalf” on Google’s page to connect.',
    error: true,
  },
  'wrong-account': {
    text: `That’s a different Google account. Connect Gmail with the one you’re signed in with${signedInEmail ? `, ${signedInEmail}` : ''}.`,
    error: true,
  },
  error: { text: 'Couldn’t connect Gmail. Try again.', error: true },
}

type View = { phase: 'checking' } | { phase: 'unavailable' } | { phase: 'ready'; status: GmailStatus }

const NOT_CONNECTED: GmailStatus = { connected: false, email: null, needsReconnect: false }

/**
 * Connecting Gmail, part of Board settings for signed-in users. Connect and disconnect take effect
 * at once, apart from the dialog's Done. When Google sends the browser back, the dialog opens with
 * how it ended.
 */
export function GmailSection() {
  const announce = useAnnounce()
  const [returned] = useState(gmailReturn)
  const [view, setView] = useState<View>({ phase: 'checking' })
  const [busy, setBusy] = useState<'connect' | 'disconnect' | null>(null)
  const [message, setMessage] = useState<Message | null>(returned && RETURNED[returned])

  useEffect(() => {
    clearGmailReturn()
    if (returned) announce(RETURNED[returned].text, RETURNED[returned].error ? 'assertive' : 'polite')
  }, [returned, announce])

  useEffect(() => {
    let live = true
    getGmailStatus().then(
      (status) => live && setView({ phase: 'ready', status }),
      () => live && setView({ phase: 'unavailable' }),
    )
    return () => {
      live = false
    }
  }, [])

  function show(next: Message) {
    setMessage(next)
    announce(next.text, next.error ? 'assertive' : 'polite')
  }

  async function connect() {
    if (busy) return
    setBusy('connect')
    setMessage(null)
    try {
      // Leaves the page; `busy` stays set until it's gone.
      window.location.assign(await gmailConnectUrl())
    } catch {
      setBusy(null)
      show({ text: 'Couldn’t connect Gmail. Try again.', error: true })
    }
  }

  async function disconnect() {
    if (busy) return
    setBusy('disconnect')
    setMessage(null)
    try {
      await disconnectGmail()
      setView({ phase: 'ready', status: NOT_CONNECTED })
      show({ text: 'Gmail disconnected.' })
    } catch {
      show({ text: 'Couldn’t disconnect Gmail. Try again.', error: true })
    } finally {
      setBusy(null)
    }
  }

  const connectButton = (label: string) => (
    <button type="button" className="btn" onClick={connect} aria-disabled={busy !== null || undefined}>
      <Icon name="google" />
      {busy === 'connect' ? 'Opening Google…' : label}
    </button>
  )

  return (
    <section className={styles.group} aria-label="Gmail" aria-busy={view.phase === 'checking' || undefined}>
      <span className={styles.legend}>Gmail</span>
      {view.phase === 'checking' && <p className={styles.hint}>Checking Gmail…</p>}
      {view.phase === 'unavailable' && <p className={styles.hint}>Gmail isn’t available right now.</p>}
      {view.phase === 'ready' &&
        (view.status.needsReconnect ? (
          <div className={styles.account}>
            <span className={styles.hint}>Gmail needs to be connected again.</span>
            {connectButton('Reconnect')}
          </div>
        ) : view.status.connected ? (
          <div className={styles.account}>
            <span className={styles.who}>
              <span className={styles.accountName}>{view.status.email}</span>
              <span className={styles.hint}>Follow-ups are sent from this address.</span>
            </span>
            <button type="button" className="btn" onClick={disconnect} aria-disabled={busy !== null || undefined}>
              {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
            </button>
          </div>
        ) : (
          <div className={styles.account}>
            <span className={styles.hint}>
              {signedInEmail ? `Send follow-ups from ${signedInEmail}.` : 'Send follow-ups from your own Gmail.'} Sendoff can
              send mail but can’t read it.
            </span>
            {connectButton('Connect Gmail')}
          </div>
        ))}
      {message && <p className={`${styles.hint} ${message.error ? styles.error : ''}`}>{message.text}</p>}
    </section>
  )
}
