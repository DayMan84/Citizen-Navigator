import { useEffect, useState } from 'react'
import { systemName } from '@/data/systems'
import type { FlightSummary } from '@/nav/flight'
import { downloadJson } from '@/nav/download'
import { formatEta } from '@/nav/liveNav'
import { deleteFlight, listFlights, readFlight } from '@/store/flightDb'
import { keepFlight, useFlightLog } from '@/store/flightLog'
import { replayKept } from '@/replay/ReplayLibrary'

/** Keeps the flight in progress, and lists the ones kept before. */
export function SavedFlights() {
  const { id, saved } = useFlightLog()
  const [list, setList] = useState<FlightSummary[]>([])
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState('')
  const refresh = () => listFlights().then(setList, () => setNotice('Saved flights can’t be read.'))
  useEffect(() => { void refresh() }, [saved])
  const attempt = async (work: () => Promise<unknown>, failed: string) => {
    try { await work(); setNotice('') } catch { setNotice(failed) }
    void refresh()
  }
  return <details>
    <summary>Saved flights {list.length || ''}</summary>
    <div className="sc-feed">
      <small>Kept on this computer only. A flight holds locations, measured and estimated positions, ship and instruments.</small>
      <button disabled={!id} onClick={() => attempt(() => keepFlight(), 'This flight can’t be saved. Check the free space on this computer.')}>Save this flight so far</button>
      {list.map((f) => <div key={f.id}>
        <small>{f.name ?? new Date(f.startedAt).toLocaleString()} · {systemName(f.system)} · {formatEta((f.endedAt - f.startedAt) / 1000)} · {f.fixes} measured · {f.ships.join(', ') || 'no ship'}</small>
        <button onClick={() => attempt(() => replayKept(f.id), 'This flight can’t be read.')}>Replay</button>
        <button onClick={() => attempt(async () => { const flight = await readFlight(f.id); if (flight) downloadJson(JSON.stringify(flight), `flight-${f.startedAt}.json`) }, 'This flight can’t be read.')}>Export</button>
        <button onClick={() => { if (confirm !== f.id) return setConfirm(f.id); setConfirm(''); void attempt(() => deleteFlight(f.id), 'This flight can’t be deleted.') }}>{confirm === f.id ? 'Confirm delete' : 'Delete'}</button>
      </div>)}
      {notice && <small role="alert">{notice}</small>}
    </div>
  </details>
}
