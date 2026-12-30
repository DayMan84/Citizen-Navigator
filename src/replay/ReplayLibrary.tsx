import { useEffect, useRef, useState } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { systemName } from '@/data/systems'
import { parseFlight, type FlightSummary } from '@/nav/flight'
import { formatEta } from '@/nav/liveNav'
import { listFlights, readFlight } from '@/store/flightDb'
import { currentFlight, useFlightLog } from '@/store/flightLog'
import { DEMO_ID } from './demo'
import { openReplay } from './replayStore'

const SHOWN = 6

/** Plays a kept flight, or says why not. */
export async function replayKept(id: string, mode?: 'recap') {
  const flight = await readFlight(id)
  if (!flight) throw Error('missing')
  openReplay(flight, mode)
}

/** The flights that can be watched. They are kept by the journal or by hand, never here. */
export function ReplayLibrary() {
  const { id, saved } = useFlightLog()
  const [list, setList] = useState<FlightSummary[]>([])
  const [all, setAll] = useState(false)
  const [note, setNote] = useState('')
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { listFlights().then(setList, () => setNotice('Saved flights can’t be read.')) }, [saved])
  const setNotice = setNote
  const watch = (work: () => Promise<void> | void) => async () => { try { setNote(''); await work() } catch { setNote('This flight can’t be read.') } }
  const now = (mode?: 'recap') => watch(() => { const f = currentFlight(); if (f && f.samples.length > 1) openReplay(structuredClone(f), mode); else setNote('This flight has only just begun. Try again in a few seconds.') })
  return (
    <PanelSection title="Flight replay" hint="Watch a flight again in 3D, or as a short recap you can save as a movie.">
      <ul className="replay-list">
        {(id || currentFlight()) && <li><span><strong>This flight so far</strong><small>From game telemetry, held in memory</small></span><button type="button" className="ovl-chip" onClick={now()}>Replay</button><button type="button" className="ovl-chip" onClick={now('recap')}>Recap</button></li>}
        {(all ? list : list.slice(0, SHOWN)).map((f) => (
          <li key={f.id}>
            <span><strong>{f.name ?? new Date(f.startedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</strong><small>{[systemName(f.system), formatEta((f.endedAt - f.startedAt) / 1000), f.ships.join(', ')].filter(Boolean).join(' · ')}</small></span>
            <button type="button" className="ovl-chip" onClick={watch(() => replayKept(f.id))}>Replay</button><button type="button" className="ovl-chip" onClick={watch(() => replayKept(f.id, 'recap'))}>Recap</button>
          </li>
        ))}
        <li><span><strong>Demonstration flight</strong><small>Made up. Daymar to Hurston, 8 minutes</small></span><button type="button" className="ovl-chip" onClick={() => openReplay(DEMO_ID)}>Replay</button><button type="button" className="ovl-chip" onClick={() => openReplay(DEMO_ID, 'recap')}>Recap</button></li>
      </ul>
      {!list.length && <p className="muted">No flights are kept yet. Turn on “Keep whole flights for replay” under the journal’s settings cog, or save one under Settings, Telemetry.</p>}
      <div className="ovl-chips">
        {list.length > SHOWN && <button type="button" className="ghost-btn" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
        <button type="button" className="ghost-btn" onClick={() => file.current?.click()}>Open a flight file</button>
      </div>
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void watch(async () => openReplay(parseFlight(JSON.parse(await f.text()))))() }} />
      {note && <p role="alert">{note}</p>}
    </PanelSection>
  )
}
