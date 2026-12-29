import { compact, SurveyRaster, type Cells, type KeptPatch, type Stroke } from '@/nav/survey'
import { paintAll } from '@/nav/surveyWork'

/** Painting away from the page. A large map takes many seconds, which would freeze the app. */
export type RasterJob = { strokes: Stroke[]; radiusKm: number; body?: string; /** What is there already. */ from?: Cells; /** How many of the last strokes can be taken back quickly afterwards. */ undo?: number }
export type RasterDone = { cells: Cells; patches: KeptPatch[] }
export type RasterNews = number | RasterDone

/** Cells that the kept patches may hold together, at 18 bytes each. */
const PATCH_CELLS = 4_000_000
/** Drops the oldest patches when there are too many, but never the newest one. */
export function trimPatches(patches: KeptPatch[], most: number) {
  let cells = 0, from = patches.length
  while (from > 0 && patches.length - from < most) {
    cells += patches[from - 1].patch.cells.length
    if (cells > PATCH_CELLS && from < patches.length) break
    from--
  }
  patches.splice(0, from)
}

/** What the worker does. */
export async function runJob({ strokes, radiusKm, body, from, undo = 0 }: RasterJob, tell: (done: number) => void): Promise<RasterDone> {
  const raster = new SurveyRaster(radiusKm, undefined, from, body), patches: KeptPatch[] = []
  await paintAll(raster, strokes, (done) => { tell(done); return true }, 200, (stroke, patch, i) => {
    if (i < strokes.length - undo) return
    patches.push({ id: stroke.id, patch: compact(patch) })
    trimPatches(patches, undo)
  })
  return { cells: raster.cells, patches }
}

export const canPaintAside = () => typeof Worker !== 'undefined'
/** Gives null when it was stopped, and fails when the worker does. */
export function paintAside(job: RasterJob, tell: (done: number) => void) {
  const worker = new Worker(new URL('../nav/surveyRaster.worker.ts', import.meta.url), { type: 'module' })
  let stop = () => {}
  const done = new Promise<RasterDone | null>((ok, fail) => {
    stop = () => { worker.terminate(); ok(null) }
    worker.onerror = (e) => { e.preventDefault(); worker.terminate(); fail(Error(e.message || 'The worker did not start')) }
    worker.onmessage = ({ data }: MessageEvent<RasterNews>) => {
      if (typeof data === 'number') tell(data)
      else { worker.terminate(); ok(data) }
    }
    worker.postMessage(job)
  })
  return { done, stop }
}
