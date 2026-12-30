import type { ReactNode } from 'react'
import { Tip } from '@/components/Tip'

/** Consistent titled block for floating settings / list panels. */
export function PanelSection({
  title,
  hint,
  tip,
  danger,
  children,
  actions,
}: {
  title: string
  /** Always in sight, so only for what the player needs at every look, such as a state. */
  hint?: string
  /** An explanation, behind an i next to the title. */
  tip?: ReactNode
  /** In red: something here can't be undone. */
  danger?: boolean
  children: ReactNode
  actions?: ReactNode
}) {
  const name = <div className="panel-section-title">{title}</div>
  return (
    <section className={`panel-section ${danger ? 'danger' : ''}`}>
      <header className="panel-section-head">
        <div>
          {tip ? <Tip about={title} tip={tip}>{name}</Tip> : name}
          {hint && <p className="muted panel-section-hint">{hint}</p>}
        </div>
        {actions && <div className="panel-section-actions">{actions}</div>}
      </header>
      <div className="panel-section-body">{children}</div>
    </section>
  )
}
