import { SurveyRaster, type Cells, type Stroke } from '@/nav/survey'
import { paintAll } from '@/nav/surveyWork'

/** Paints a whole map away from the page. Sends how far it is, from 0 to 1, and then the cells. */
export type RasterJob = { strokes: Stroke[]; radiusKm: number }
export type RasterNews = number | Cells

self.onmessage = async ({ data: { strokes, radiusKm } }: MessageEvent<RasterJob>) => {
  const raster = new SurveyRaster(radiusKm)
  await paintAll(raster, strokes, (done) => { self.postMessage(done); return true }, 200)
  const { cells } = raster
  self.postMessage(cells, { transfer: Object.values(cells).map((v) => v.buffer) })
}
