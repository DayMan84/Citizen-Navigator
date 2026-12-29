import { isSystemId, type SystemId } from '@/data/systems'
import type { Vec3 } from '@/nav/photo'

export type Place = { /** Kilometres in the world's own turning frame. */ km: Vec3; name: string }
export type PhotoPlan = {
  id: string; name: string; system: SystemId; bodyId: string
  spot: Place
  subject: Place | null
  /** How tall the subject is, as the player gave it. */
  heightM: number | null
  /** Viewing direction, and the width of the view, in degrees. */
  bearing: number
  lens: number
  /** One moment with this light. It comes back every turn of the world. */
  at: number
  /** How long before that moment to be there. */
  leadMin: number
  note: string
  createdAt: number
}

const place = (p: unknown): p is Place => { const { km, name } = (p ?? {}) as Place; return Array.isArray(km) && km.length === 3 && km.every(Number.isFinite) && typeof name === 'string' }
const text = (v: unknown) => typeof v === 'string'

/** Plans from storage. One that is damaged is left out, so that the rest still opens. */
export function parsePlans(raw: string | null): PhotoPlan[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(list) ? list.filter((p: PhotoPlan) => p && text(p.id) && text(p.name) && text(p.bodyId) && text(p.note) && isSystemId(p.system) && place(p.spot) && (p.subject === null || place(p.subject)) &&
      (p.heightM === null || Number.isFinite(p.heightM)) && [p.bearing, p.lens, p.at, p.leadMin, p.createdAt].every(Number.isFinite)) : []
  } catch { return [] }
}
