import { useEffect, useState } from 'react'
import { Icon } from '../../ui/Icon'
import { Tip } from '../../ui/Tip'
import styles from './AiMark.module.css'

const TEXT = 'Found by AI. Check it before saving.'

/** The sparkle next to a field the AI found a value for, with its note on hover, focus and tap. */
export function AiMark({ className = '' }: { className?: string }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)

  function show(button: HTMLElement) {
    const rect = button.getBoundingClientRect()
    setAt({ x: rect.left, y: rect.bottom })
  }

  useEffect(() => {
    if (!at) return
    const hide = () => setAt(null)
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [at])

  return (
    <>
      <button
        type="button"
        className={`${styles.mark} ${className}`}
        aria-label={TEXT}
        onMouseEnter={(event) => show(event.currentTarget)}
        onMouseLeave={() => setAt(null)}
        onFocus={(event) => show(event.currentTarget)}
        onBlur={() => setAt(null)}
        onClick={(event) => show(event.currentTarget)}
      >
        <Icon name="sparkle" tint />
      </button>
      {at && (
        <Tip x={at.x} y={at.y} dx={0} dy={6}>
          {TEXT}
        </Tip>
      )}
    </>
  )
}
