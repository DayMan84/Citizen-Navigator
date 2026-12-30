import { useEffect, useState, type ButtonHTMLAttributes, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

type Side = 'left' | 'right' | 'above' | 'below'

/** An icon button over the map that shows its name on mouse over and on keyboard focus. For an explanation use `Tip`. */
export function NameButton({ name, note, side, children, ...rest }: { name: string; /** A smaller second line. */ note?: string; /** Where the name opens, away from the bar or the edge. */ side: Side } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'name' | 'title'>) {
  const [at, setAt] = useState<CSSProperties | null>(null)
  const show = (el: HTMLElement) => {
    const b = el.getBoundingClientRect(), y = b.top + b.height / 2
    // Clear of the whole bar that the button is in.
    const bar = (el.closest('.map-tools') ?? el).getBoundingClientRect()
    setAt({
      left: { left: bar.left - 8, top: y, translate: '-100% -50%' },
      right: { left: bar.right + 8, top: y, translate: '0 -50%' },
      above: { left: b.right, top: b.top - 8, translate: '-100% -100%' },
      below: { left: b.left + b.width / 2, top: b.bottom + 8, translate: '-50% 0' },
    }[side])
  }
  const hide = () => setAt(null)
  const shown = at !== null
  useEffect(() => {
    if (!shown) return
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => { window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide) }
  }, [shown])
  return (
    <button
      type="button"
      aria-label={name}
      aria-description={note}
      {...rest}
      onMouseEnter={(e) => show(e.currentTarget)}
      onMouseLeave={hide}
      onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget) }}
      onBlur={hide}
    >
      {children}
      {/* On the page itself, as the bar would cut it off, and above the open windows. */}
      {at && createPortal(<span className="name-tip" style={at} aria-hidden>{name}{note && <small>{note}</small>}</span>, document.body)}
    </button>
  )
}
