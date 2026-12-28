import type { Patch, Stroke, SurveyRaster } from '@/nav/survey'
import { workOf } from '@/nav/surveyPack'

/**
 * Paints strokes with pauses. `pause` hears how much is done, from 0 to 1, and stops the work by giving back false.
 * One stroke can take many seconds, so the pauses are between its points.
 */
export async function paintAll(raster: SurveyRaster, strokes: Stroke[], pause: (done: number) => boolean | Promise<boolean>, sliceMs = 8, painted?: (stroke: Stroke, patch: Patch, i: number) => void): Promise<boolean> {
  const work = strokes.map((s) => workOf([s], raster.radiusKm, raster.width)), all = work.reduce((a, b) => a + b, 0) || 1
  let done = 0, start = performance.now()
  for (const [k, s] of strokes.entries()) {
    const points = s.path.length / 2
    raster.begin(s)
    for (let i = 0; i < points; i++) {
      raster.extendTo(s, i)
      if (performance.now() - start < sliceMs) continue
      if (!(await pause((done + (work[k] * (i + 1)) / points) / all))) return false
      start = performance.now()
    }
    const patch = raster.end()
    painted?.(s, patch, k)
    done += work[k]
  }
  return true
}
