import { create } from 'zustand'
import { containerForPoint, isSurfaceOffset } from '@/nav/frames'
import { getBody, type MapPlace } from '@/data/stanton'
import { again, turning, type Style } from '@/nav/photo'
import { useMapTools, type SurfacePick } from '@/store/mapToolsStore'
import { useNavStore } from '@/store/navStore'
import { useSurvey } from '@/store/surveyStore'
import { useSystemStore } from '@/store/systemStore'
import type { SystemId } from '@/data/systems'
import { parsePlans, type PhotoPlan, type Place } from './plans'

const KEY = 'sc-nav-photo-plans-v1'
export const MOST_PLANS = 200

type State = {
  open: { system: SystemId; bodyId: string } | null
  subject: Place | null
  spot: Place | null
  heightM: number | null
  bearing: number
  lens: number
  at: number
  playing: boolean
  /** What a click on the globe sets. */
  picking: 'subject' | 'spot'
  style: Style
  wayKm: number
  plans: PhotoPlan[]
}
const blank = () => ({ subject: null, spot: null, heightM: null, bearing: 0, lens: 60, at: Date.now(), playing: false, picking: 'subject' as const })

export const usePhoto = create<State>(() => ({ open: null, ...blank(), style: 'back', wayKm: 5, plans: parsePlans(localStorage.getItem(KEY)) }))
const { getState: get, setState: set } = usePhoto

function show(system: SystemId, bodyId: string, rest: Partial<State>) {
  useMapTools.getState().closeContextMenu()
  if (useSystemStore.getState().systemId !== system) useSystemStore.getState().setSystem(system)
  set({ ...blank(), ...rest, open: { system, bodyId } })
}
export const closePhoto = () => set({ open: null, playing: false })

/** Whether a place stands on ground that can be planned for. */
export function hostOf(place: MapPlace): MapPlace | null {
  if (place.kind === 'planet' || place.kind === 'moon') return place
  const host = place.containerId ? getBody(place.containerId) : undefined
  return host && (host.kind === 'planet' || host.kind === 'moon') && place.localKm && isSurfaceOffset(place.localKm, host) ? host : null
}
/** Opens the planner for a right-click: on the exact ground, or on a place. */
export function planHere(place: MapPlace, surface?: SurfacePick) {
  const host = surface ? getBody(surface.bodyId) : hostOf(place)
  if (!host) return
  const subject = surface ? { km: surface.localKm, name: '' } : place.localKm && place.id !== host.id ? { km: place.localKm, name: place.name } : null
  show(useSystemStore.getState().systemId, host.id, { subject })
}
/** Opens it for the world that is selected, in view, or that the player is at. */
export function planWorld() {
  const nav = useNavStore.getState(), chosen = nav.selectedBodyId ? getBody(nav.selectedBodyId) : undefined
  const near = useSurvey.getState().inView, at = nav.player && containerForPoint([nav.player.x, nav.player.y, nav.player.z])
  const place = [chosen, near ? getBody(near) : undefined, at ?? undefined].find((p) => p && hostOf(p))
  if (place) planHere(place)
  else nav.setHint('Select a planet or a moon first. Then open the photo planner.')
}
export function openPlan(p: PhotoPlan) {
  const body = useSystemStore.getState().systemId === p.system ? getBody(p.bodyId) : undefined, turn = body && turning(body)
  show(p.system, p.bodyId, { subject: p.subject, spot: p.spot, heightM: p.heightM, bearing: p.bearing, lens: p.lens, at: body && turn?.timed ? again(p.at, body, Date.now()) : p.at, picking: 'spot' })
}

function keep(plans: PhotoPlan[]) {
  try { localStorage.setItem(KEY, JSON.stringify(plans)) } catch { return false }
  set({ plans })
  return true
}
export function savePlan(plan: Omit<PhotoPlan, 'id' | 'createdAt'>) {
  const { plans } = get()
  return plans.length < MOST_PLANS && keep([{ ...plan, id: crypto.randomUUID(), createdAt: Date.now() }, ...plans])
}
export const deletePlan = (id: string) => keep(get().plans.filter((p) => p.id !== id))
