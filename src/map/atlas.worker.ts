import { atlas, type AtlasInput } from './atlas'
import { paintAtlas } from './atlasPaint'
import { SurveyRaster } from '../nav/survey'
import { workOf } from '../nav/surveyPack'
import { paintAll } from '../nav/surveyWork'

const WIDE = 4096

self.onmessage = async ({ data }: MessageEvent<Omit<AtlasInput, 'file' | 'sites' | 'edits'>>) => {
  try {
    const read = async (path: string) => {
      const result = await fetch(path)
      if (!result.ok) throw Error(path)
      return result.json()
    }
    const [file, system] = await Promise.all([read('/data/surface/nyx-i.json'), read('/data/systems/nyx.json')])
    type Site = { containerId: string; poiType: string; localKm: number[] }
    const sites = system.pois.filter((p: Site) => p.containerId === file.body && p.poiType).map((p: Site) => p.localKm)
    // A cell for every pixel, unless that would take very long.
    const fine = workOf(data.strokes, file.radiusKm, WIDE) < 80_000_000
    const edits = data.strokes.length ? new SurveyRaster(file.radiusKm, fine ? WIDE : WIDE / 2) : null
    // Two thirds of the bar for the strokes. The ground after that takes a few seconds.
    if (edits) await paintAll(edits, data.strokes, (done) => { self.postMessage(done * 0.66); return true }, 200)
    self.postMessage(edits ? 0.66 : 0)
    const input = { ...data, file, sites, edits }, canvas = new OffscreenCanvas(WIDE, WIDE / 2)
    if (edits && data.biome > 0 && data.strokes.some((s) => s.kind === 'biome')) {
      try {
        paintAtlas(canvas, atlas({ ...input, biome: 0 }), edits, data.biome, data.height, data.strength ?? 1, data.bumps ?? true)
        self.postMessage(await canvas.convertToBlob({ type: 'image/png' }))
        return
      } catch (err) { console.warn('Atlas drawn with plain colours', err) }
    }
    const pixels = atlas(input), plain = new OffscreenCanvas(WIDE, WIDE / 2)
    const context = plain.getContext('2d')
    if (!context) throw Error('Unable to create export canvas')
    context.putImageData(new ImageData(pixels, plain.width, plain.height), 0, 0)
    self.postMessage(await plain.convertToBlob({ type: 'image/png' }))
  } catch (error) {
    self.postMessage(String(error))
  }
}
