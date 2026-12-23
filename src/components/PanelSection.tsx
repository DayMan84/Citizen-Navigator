import type { ReactNode } from 'react'

/** Consistent titled block for floating settings / list panels. */
export function PanelSection({
  title,
  hint,
  children,
  actions,
}: {
  title: string
  hint?: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <section className="panel-section">
      <header className="panel-section-head">
        <div>
          <div className="panel-section-title">{title}</div>
          {hint && <p className="muted panel-section-hint">{hint}</p>}
        </div>
        {actions && <div className="panel-section-actions">{actions}</div>}
      </header>
      <div className="panel-section-body">{children}</div>
    </section>
  )
}
