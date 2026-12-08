import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../../ui/Icon'
import styles from './AiMark.module.css'

const TEXT = 'Filled by AI. Check it before saving.'
const WIDTH = 220

/** The sparkle next to a field the AI filled, with its note on hover, focus and tap. */
export function AiMark({ className = '' }: { className?: string }) {
  const [tip, setTip] = useState<{ top: number; left: number } | null>(null)

  function show(button: HTMLElement) {
    const rect = button.getBoundingClientRect()
    setTip({ top: rect.bottom + 4, left: Math.max(8, Math.min(rect.left, window.innerWidth - WIDTH - 8)) })
  }

  useEffect(() => {
    if (!tip) return
    const hide = () => setTip(null)
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [tip])

  return (
    <>
      <button
        type="button"
        className={`${styles.mark} ${className}`}
        aria-label={TEXT}
        onMouseEnter={(event) => show(event.currentTarget)}
        onMouseLeave={() => setTip(null)}
        onFocus={(event) => show(event.currentTarget)}
        onBlur={() => setTip(null)}
        onClick={(event) => show(event.currentTarget)}
      >
        <Icon name="sparkle" />
      </button>
      {tip &&
        createPortal(
          <span className={styles.tip} style={{ ...tip, width: WIDTH }} aria-hidden="true">
            {TEXT}
          </span>,
          document.body,
        )}
    </>
  )
}
