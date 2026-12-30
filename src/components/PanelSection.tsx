import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import { Tip } from '@/components/Tip'
import './fold.css'

/** Which blocks are open, by title. Blocks inside one fold, all others are always open. */
export const Folds = createContext<{ isOpen: (title: string) => boolean; toggle: (title: string) => void } | null>(null)

/** Blocks that start closed each time this appears. */
export function Folding({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<string[]>([])
  return (
    <Folds.Provider value={{
      isOpen: (title) => open.includes(title),
      toggle: (title) => setOpen((now) => (now.includes(title) ? now.filter((t) => t !== title) : [...now, title])),
    }}>{children}</Folds.Provider>
  )
}

/** Consistent titled block for floating settings / list panels. */
export function PanelSection({
  title,
  hint,
  tip,
  alert,
  danger,
  children,
  actions,
}: {
  title: string
  /** Always in sight, so only for what the player needs at every look, such as a state. */
  hint?: string
  /** An explanation, behind an i next to the title. */
  tip?: ReactNode
  /** Something the player has to act on. Shows under the title while the block is closed, so the block itself has to say it too. */
  alert?: string | false | null
  /** In red: something here can't be undone. */
  danger?: boolean
  children: ReactNode
  actions?: ReactNode
}) {
  const id = useId()
  const folds = useContext(Folds)
  const open = !folds || folds.isOpen(title)
  const name = <div className="panel-section-title">{title}</div>
  return (
    <section className={`panel-section ${danger ? 'danger' : ''} ${folds ? 'foldable' : ''} ${open ? '' : 'folded'}`}>
      <header className="panel-section-head">
        <div>
          {folds ? (
            <div className="fold-title">
              <h3 className="panel-section-title">
                <button type="button" aria-expanded={open} aria-controls={id} onClick={() => folds.toggle(title)}>
                  <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 1.2 7 5 3 8.8" /></svg>
                  {title}
                </button>
              </h3>
              {/* On its own: the whole heading is a button here, and pointing at it should not open the help. */}
              {tip && <Tip about={title} tip={tip} />}
            </div>
          ) : tip ? <Tip about={title} tip={tip}>{name}</Tip> : name}
          {hint && <p className="muted panel-section-hint">{hint}</p>}
          {!open && alert && <p className="fold-alert" role="status">{alert}</p>}
        </div>
        {actions && <div className="panel-section-actions">{actions}</div>}
      </header>
      {/* Hidden and not removed, so that a half typed entry is still there. */}
      <div className="panel-section-body" id={id} hidden={!open}>{children}</div>
    </section>
  )
}
