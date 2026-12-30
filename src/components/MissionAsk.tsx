import { useState } from 'react'
import { shownTitle, type Current } from '@/nav/missionNotes'
import { answer, useAsked } from '@/store/missionNoteStore'
import './notes.css'

const SHOWN = 6

/** Asks whether to keep a note for new missions. It lies on the map without blocking it, and never shows over the game. */
export function MissionAsk() {
  const list = useAsked()
  const [off, setOff] = useState<string[]>([])
  const [never, setNever] = useState(false)
  if (!list.length) return null
  const wanted = (c: Current) => !off.includes(c.title)
  const several = list.length > 1, yes = list.filter(wanted)
  const send = (yes: Current[]) => {
    answer(yes, list.filter((c) => !yes.includes(c)), never)
    setOff([]); setNever(false)
  }
  return (
    <div className="mission-ask" role="dialog" aria-label="Add a mission note">
      <strong>{several ? 'Keep notes for your missions?' : 'Keep a note for this mission?'}</strong>
      <p>The note lists what the mission needs and keeps your progress, even if you drop the mission or leave the game.</p>
      <ul>
        {list.map((c, i) => (
          <li key={c.mission ?? c.title + i}>
            {several
              ? <label><input type="checkbox" checked={wanted(c)} onChange={() => setOff(wanted(c) ? [...off, c.title] : off.filter((t) => t !== c.title))} /> <b>{shownTitle(c.title)}</b></label>
              : <><b>{shownTitle(c.title)}</b>{c.giver && <small> from {c.giver}</small>}</>}
            {c.goals.slice(0, SHOWN).map((g) => <small key={g.key} className="mission-ask-goal">{g.text}{g.want > 1 && ` · ${g.have} / ${g.want}`}</small>)}
            {c.goals.length > SHOWN && <small className="mission-ask-goal">and {c.goals.length - SHOWN} more</small>}
            {!c.goals.length && !several && <small className="mission-ask-goal">The game has not named any requirements yet. You can add them yourself.</small>}
          </li>
        ))}
      </ul>
      <label><input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} /> Never ask again</label>
      <small>{never ? 'You can turn the question back on under Journal → Settings.' : 'You can still add a note later under Journal → Notes.'}</small>
      <footer>
        <button type="button" className="ghost-btn" onClick={() => send([])}>No, thanks</button>
        <button type="button" className="ovl-chip active" disabled={!yes.length} onClick={() => send(yes)}>{yes.length > 1 ? 'Add notes' : 'Add note'}</button>
      </footer>
    </div>
  )
}
