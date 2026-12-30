import { useEffect, useId, useRef, type ReactNode } from 'react'
import './confirm.css'

/** Asks before something that can't be undone, in a popup over the panel that it belongs to. */
export function ConfirmOver({ title, yes, no, onYes, onClose, children }: { title: string; yes: string; no: string; onYes: () => void; onClose: () => void; children: ReactNode }) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    // It covers the whole panel. A click beside the box means no.
    <dialog ref={dialog} className="confirm-over" role="alertdialog" aria-labelledby={`${id}t`} aria-describedby={`${id}d`} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
      <div className="confirm-box">
        <h3 id={`${id}t`}>{title}</h3>
        <div id={`${id}d`}>{children}</div>
        <div className="confirm-acts">
          <button type="button" autoFocus onClick={() => dialog.current?.close()}>{no}</button>
          <button type="button" className="danger" onClick={() => { dialog.current?.close(); onYes() }}>{yes}</button>
        </div>
      </div>
    </dialog>
  )
}
