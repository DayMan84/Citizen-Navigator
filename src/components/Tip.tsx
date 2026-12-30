import { useEffect, useId, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode } from 'react'
import './tip.css'

const OPEN_MS = 120
/** Long enough to move the mouse from the icon into the text, which can hold a link. */
const CLOSE_MS = 180

/**
 * Help that stays out of sight until the player wants it. The small i shows that there is some.
 * It opens on hover, on keyboard focus and on a click, which keeps it open. Escape closes it.
 */
export function Tip({ about, tip, children }: { /** What it explains, for screen readers. */ about: string; tip: ReactNode; /** The words or switch it belongs to. Hovering them opens it too. */ children?: ReactNode }) {
  const id = useId()
  const anchor = `--tip${id.replace(/\W/g, '')}`
  const text = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const kept = useRef(false)
  const [open, setOpen] = useState(false)

  const later = (next: boolean) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(next), next ? OPEN_MS : CLOSE_MS)
  }
  const now = (next: boolean) => {
    clearTimeout(timer.current)
    kept.current = next
    setOpen(next)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  // The top layer keeps it whole at the edge of a panel that scrolls.
  useEffect(() => { text.current?.togglePopover(open) }, [open])
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Only the help closes, not what is behind it.
      e.stopPropagation()
      e.preventDefault()
      now(false)
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [open])

  return (
    // The empty title keeps the browser's own tooltip of a block around it away.
    <span
      className="tip"
      title=""
      onMouseEnter={() => later(true)}
      onMouseLeave={() => { if (kept.current) clearTimeout(timer.current); else later(false) }}
      onBlur={(e: FocusEvent<HTMLElement>) => { if (kept.current && !e.currentTarget.contains(e.relatedTarget)) now(false) }}
    >
      {children}
      <button
        type="button"
        className="tip-icon"
        aria-label={`About ${about}`}
        aria-describedby={id}
        style={{ anchorName: anchor } as CSSProperties}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) now(true) }}
        onClick={() => now(!kept.current)}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.4"><circle cx="8" cy="8" r="6.6" /><path d="M8 7.2V11.6M8 4.3V5.7" strokeWidth="1.6" /></svg>
      </button>
      <div ref={text} id={id} role="note" className="tip-text" {...{ popover: 'manual' }} style={{ positionAnchor: anchor } as CSSProperties}>{tip}</div>
    </span>
  )
}
