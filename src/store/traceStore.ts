import { create } from 'zustand'
import type { BiomeId } from '@/data/biomes'
import { getBody } from '@/data/stanton'
import { angleBetween, wrapLon, type LatLon } from '@/nav/survey'
import { planTrace, type TraceShape } from '@/nav/trace'
import { addPlanned, editable, useSurvey } from '@/store/surveyStore'
import { useNavStore } from '@/store/navStore'

export type TraceKind = 'coast' | 'lake' | 'range' | 'biome'
export const SHAPE_OF: Record<TraceKind, TraceShape> = { coast: 'shore', lake: 'area', range: 'range', biome: 'area' }
type State = {
  kind: TraceKind
  points: LatLon[]
  /** What an area of ground is filled with. Coasts and lakes get water. */
  biome: BiomeId
  /** Widths in km, for a sea beside a coast and for a range. Null until one is chosen, as it depends on the world. */
  seaKm: number | null
  rangeKm: number | null
  left: boolean
  metres: number
}
export const useTrace = create<State>(() => ({ kind: 'coast', points: [], biome: 'forest', seaKm: null, rangeKm: null, left: false, metres: 1200 }))
const set = useTrace.setState, get = useTrace.getState

export const seaWidth = (radiusKm: number, s = get()) => s.seaKm ?? Number((radiusKm * 0.08).toPrecision(2))
export const rangeWidth = (radiusKm: number, s = get()) => s.rangeKm ?? Number((radiusKm * 0.06).toPrecision(2))

/** An outline stops here, which is far more than anyone clicks. */
const MOST = 3000
export function addPoint(p: LatLon) {
  const { points } = get(), last = points[points.length - 1]
  if (points.length >= MOST || (last && angleBetween(last, p) < 1e-9)) return
  set({ points: [...points, { lat: p.lat, lon: wrapLon(p.lon) }] })
}
export const dropPoint = () => set({ points: get().points.slice(0, -1) })
export const clearTrace = () => set({ points: [] })

/** Draws the outline into the survey, as one step that can be undone. */
export function saveTrace(): boolean {
  const s = get(), { bodyId, shown } = useSurvey.getState(), radiusKm = bodyId && getBody(bodyId)?.radiusKm
  const hint = (text: string) => useNavStore.getState().setHint(text)
  if (!radiusKm) return false
  if (!editable(s.kind === 'range' ? 'height' : 'biome')) { hint('Show and unlock this layer to add to it.'); return false }
  const shape = SHAPE_OF[s.kind]
  const plan = planTrace({ shape, points: s.points, biome: s.kind === 'biome' ? s.biome : 'water', widthKm: shape === 'range' ? rangeWidth(radiusKm) : seaWidth(radiusKm), left: s.left, metres: s.metres, rough: 0.35 }, radiusKm)
  if (typeof plan === 'string') { hint(plan); return false }
  if (!addPlanned(plan)) return false
  clearTrace()
  hint(shown ? 'Added to your map. Undo takes it back.' : 'Added to your map. It is hidden on the globe.')
  return true
}
// An outline belongs to the world it was drawn on.
useSurvey.subscribe((s, prev) => { if (s.bodyId !== prev.bodyId) clearTrace() })
