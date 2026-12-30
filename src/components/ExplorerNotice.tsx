import { useEffect, useRef, useState } from 'react'
import { choose, useJournal } from '@/store/journalStore'
import { useNavStore } from '@/store/navStore'

/** Tells once at each start that the fog is on, and offers to switch it off. Never over the game: it waits for the map. */
export function ExplorerNotice() {
  const [asked, setAsked] = useState(() => { const { fog, notice } = useJournal.getState(); return fog && notice })
  const [never, setNever] = useState(false)
  const fog = useJournal((s) => s.fog && s.state === 'ready')
  const interactive = useNavStore((s) => s.interactive)
  const ready = useNavStore((s) => s.ready)
  const box = useRef<HTMLDialogElement>(null)
  const open = asked && fog && interactive && ready
  useEffect(() => {
    if (open) box.current?.showModal()
  }, [open])
  if (!open) return null
  const answer = (keep: boolean) => {
    setAsked(false)
    choose({ fog: keep, ...(never && { notice: false }) })
  }
  return (
    <dialog ref={box} className="update-prompt" aria-labelledby="explorer-title" onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => { e.preventDefault(); answer(true) }}>
      <h2 id="explorer-title">Explorer mode is on</h2>
      <p>Ground you have not explored is covered by fog. Places on planets and moons, and ore, stay hidden until you have been there. Stations and other places in space that the game's own map shows are always visible.</p>
      <p>You can switch it on or off at any time in the <b>Journal</b>, under the settings cog.</p>
      <label className="ovl-toggle">
        <input type="checkbox" className="ovl-switch-input" checked={never} onChange={(e) => setNever(e.target.checked)} />
        <span className="ovl-switch" aria-hidden />
        <span className="ovl-toggle-label">Don't show this again</span>
      </label>
      <footer>
        <button type="button" className="ghost-btn" onClick={() => answer(false)}>Turn it off</button>
        <button type="button" className="ovl-chip active" autoFocus onClick={() => answer(true)}>Keep it on</button>
      </footer>
    </dialog>
  )
}
