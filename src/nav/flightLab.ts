import { create } from 'zustand'
import type { Frame } from '../../electron/services/telemetry'
import type { PlayerFix } from '@/store/navStore'
import type { SystemId } from '@/data/systems'
import { HOVER_MPS, Tracker, resolve, type Confidence } from './telemetry'
import type { Grid } from './terrainMatch'
import { FlightWriter, type SavedFlight } from './flight'

export function requestInterval(minimum: number, now: number, f: Frame | undefined,
  confidence: Confidence, drift: number | undefined, close: boolean) {
  if (!f || now-f.at > 1500) return minimum
  if (!f.actor || f.qt?.state === 4) return Infinity
  const i = f.flight
  if (!i || confidence === 'LOST' || confidence === 'APPROXIMATE') return minimum
  if (i.landed && i.speed < 0.5 && Math.abs(i.climb)<0.5 && i.radar>=0 && i.radar<100 &&
      (confidence === 'TRACKING' || confidence === 'FIXED')) return Infinity
  // Hovering in place, as when mining, a fix stays good.
  if (!i.landed && i.speed < HOVER_MPS && confidence === 'TRACKING' && (drift ?? 0) < 250) return Math.max(minimum, 90000)
  // In space nothing shows a turn, so only new fixes keep the course right.
  if (i.altitude == null) return minimum
  if (close || !i.coupled || i.landed || (drift ?? 0) >= 250) return minimum
  return Math.max(minimum, 90000)
}

export type Sample = { frame: Frame; fix?: PlayerFix }
const samples: Sample[] = []
const limit = 36000
export const useLab = create<{
  grid?: Grid; system?: SystemId; recording: boolean; count: number
}>()(() => ({recording:false,count:0}))

export function startRecording(system: SystemId) {
  samples.length = 0
  useLab.setState({recording:true,system,count:0})
}
export function stopRecording() {
  useLab.setState({recording:false,count:samples.length})
}
export function discardRecording() {
  samples.length = 0
  useLab.setState({recording:false,count:0,system:undefined})
}

export function recordSample(system: SystemId, f: Frame, player: PlayerFix | null) {
  const lab = useLab.getState()
  if (!lab.recording) return
  if (system !== lab.system) return stopRecording()
  const {at,gameAt,sequence,actor,locations,flight,qt,reset,ship} = f
  const fix = player && (player.source === 'clipboard' || player.source === 'manual') ?
    {x:player.x,y:player.y,z:player.z,source:player.source,at:player.at} : undefined
  samples.push({frame:{at,gameAt,sequence,actor,locations,flight,qt,reset,ship} as Frame,fix})
  if (samples.length >= limit) stopRecording()
  else if (samples.length % 20 === 0) useLab.setState({count:samples.length})
}

export function exportRecording() {
  return JSON.stringify({version:1,system:useLab.getState().system,samples})
}

/** Turns a Flight Lab recording into a saved flight, by tracking it again with every fix. */
export function labFlight(data: Sample[] = samples, system: SystemId | undefined = useLab.getState().system, grid?: Grid): SavedFlight | null {
  if (!system || !data.length) return null
  const tracker = new Tracker()
  tracker.setGrid(grid)
  // The tracker takes a first fix from up to ten seconds before.
  const start = data[0].frame.at, first = data[0].fix?.at ?? start
  const writer = new FlightWriter(system, start-first < 10000 ? Math.min(start,first) : start)
  for (const {frame,fix} of data) writer.add(frame, tracker.update(frame, fix ?? null, resolve(frame.qt?.target)), fix ?? null)
  return writer.flight
}

// Evaluate against every other measured fix without feeding it to the tracker.
// Replay never publishes estimates or commands to the live overlay.
export function replay(data: Sample[] = samples, grid?: Grid) {
  const tracker = new Tracker()
  tracker.setGrid(grid)
  const errors: number[] = []
  let seen = 0, last = -1, missing = 0, terrain = 0
  for (const {frame,fix} of data) {
    const fresh = fix && fix.at !== last
    if (fresh) last = fix.at
    const check = fresh && ++seen%2 === 0
    const result = tracker.update(frame, fresh && !check ? fix : null, resolve(frame.qt?.target))
    if (result.course != null) terrain++
    if (!check || !fix) continue
    if (!result.pos) { missing++; continue }
    const [x,y,z] = result.pos
    errors.push(Math.hypot(x-fix.x,y-fix.y,z-fix.z))
  }
  errors.sort((a,b)=>a-b)
  return { measured:seen, checked:errors.length, missing, terrain,
    mean:errors.length ? errors.reduce((s,e)=>s+e,0)/errors.length : undefined,
    p95: errors[Math.ceil(errors.length*0.95)-1], worst:errors.at(-1) }
}
