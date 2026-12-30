import { useState } from 'react'
import { formatDistance, getBody } from '@/data/stanton'
import { LEVELS, about } from '@/components/BrakeCue'
import { formatEta } from '@/nav/liveNav'
import { quantile, rateKey, wayFor, type Air, type Move, type ShipProfile } from '@/nav/shipProfile'
import { forgetShip, useShips } from '@/store/shipStore'
import { useOverlayStore } from '@/store/overlayStore'

const AIR: Record<Air, string> = { space: 'space', thin: 'thin air', thick: 'thick air' }
const SPEEDS = [100, 200, 400, 800, 1200]

function rowsFor(p: ShipProfile) {
  const rows: [string, string][] = []
  const table = (move: Move, where: Parameters<typeof rateKey>[1], label: string, speeds: number[]) => {
    for (const boost of [false, true]) {
      for (const v of speeds) {
        const e = wayFor(p, rateKey(move, where, boost), v)
        if (e) rows.push([`${label}${boost ? ' with boost' : ''}, ${move === 'brake' ? `${v}–0` : `0–${v}`} m/s`, `${about(e.metres)}${about(e.most) === about(e.metres) ? '' : ` to ${about(e.most)}`} · ${formatEta(e.seconds)} · ${LEVELS[e.level].toLowerCase()}`])
      }
    }
  }
  for (const air of Object.keys(AIR) as Air[]) {
    table('brake', air, `Stop in ${AIR[air]}`, SPEEDS)
    table('speedup', air, `Speed up in ${AIR[air]}`, SPEEDS)
    if (p.top[air]) rows.push([`Fastest seen in ${AIR[air]}`, `${Math.round(p.top[air]!)} m/s`])
  }
  const worlds = new Set(Object.keys(p.rates).flatMap((k) => /\/(?:down|up):([^/]+)/.exec(k)?.[1] ?? []))
  for (const id of worlds) {
    const name = getBody(id)?.name ?? id
    table('brake', `down:${id}`, `Stop a drop on ${name}`, [50, 100, 200])
    table('speedup', `up:${id}`, `Climb from ${name}`, [50, 100, 200])
  }
  if (p.landings.length) {
    const speeds = p.landings.flatMap((l) => l.speed ?? [])
    rows.push(['Usual touchdown', `sinking ${quantile(p.landings.map((l) => l.sink), 0.5).toFixed(1)} m/s · ${p.landings.length} landings`])
    if (speeds.length) rows.push(['Usual speed 100 m up', `${Math.round(quantile(speeds, 0.5))} m/s`])
  }
  if (p.hydrogen > 0.02 && p.seconds > 60) {
    rows.push(['Hydrogen', `${((p.hydrogen / p.seconds) * 6000).toFixed(1)}% of a tank a minute · ${((p.hydrogen / p.metres) * 1e7).toFixed(1)}% per 100 km`])
  }
  if (p.quantum.length) rows.push(['Full quantum tank', `≈ ${formatDistance(quantile(p.quantum, 0.5))} · ${p.quantum.length} jumps`])
  return rows
}

/** Where it comes from, and what is missing as long as nothing is known. */
export function ShipProfilesTip() {
  useShips((s) => s.rev)
  const none = !Object.values(useShips((s) => s.ships)).some((p) => p.updatedAt)
  return (
    <>
      <p>Learned from telemetry and kept on this computer only, until you delete it. The game does not tell the app thrust, mass, cargo or which way the ship points. So these are estimates from earlier flights, and a loaded ship can need more room.</p>
      {none && <p>Nothing learned yet. Connect telemetry and fly. A stopping distance appears after at least two hard brakings from about the same speed.</p>}
    </>
  )
}

/** What was learned about each ship, and the way to forget it. */
export function ShipProfiles() {
  const { ships, unsaved } = useShips()
  // Learning changes a profile in place.
  useShips((s) => s.rev)
  const { learnShips, brakeCue, set } = useOverlayStore()
  const [confirm, setConfirm] = useState('')
  const list = Object.values(ships).filter((p) => p.updatedAt).sort((a, b) => b.updatedAt - a.updatedAt)
  return (
    <div className="sc-feed">
      <label><input type="checkbox" checked={learnShips} onChange={() => set({ learnShips: !learnShips })} /> Learn how my ships fly</label>
      <label><input type="checkbox" checked={brakeCue} onChange={() => set({ brakeCue: !brakeCue })} /> Say on the flight card when to slow down</label>
      {unsaved && <small role="alert">This can’t be saved. Check the free space on this computer.</small>}
      {list.map((p) => {
        const rows = rowsFor(p)
        return (
          <details key={p.id}>
            <summary>{p.name} · {formatEta(p.seconds)} flown</summary>
            {rows.length ? <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : <small>Not enough seen yet.</small>}
            <button type="button" onClick={() => { if (confirm !== p.id) return setConfirm(p.id); setConfirm(''); forgetShip(p.id) }}>{confirm === p.id ? 'Confirm: forget this ship' : 'Forget this ship'}</button>
          </details>
        )
      })}
    </div>
  )
}
