import { atlas, type AtlasInput } from './atlas'

self.onmessage = async ({ data }: MessageEvent<Omit<AtlasInput, 'file' | 'sites'>>) => {
  try {
    const read = async (path: string) => {
      const result = await fetch(path)
      if (!result.ok) throw Error(path)
      return result.json()
    }
    const [file, system] = await Promise.all([read('/data/surface/nyx-i.json'), read('/data/systems/nyx.json')])
    type Site = { containerId: string; poiType: string; localKm: number[] }
    const sites = system.pois.filter((p: Site) => p.containerId === file.body && p.poiType).map((p: Site) => p.localKm)
    const pixels = atlas({ ...data, file, sites })
    const canvas = new OffscreenCanvas(4096, 2048)
    const context = canvas.getContext('2d')
    if (!context) throw Error('Unable to create export canvas')
    context.putImageData(new ImageData(pixels, canvas.width, canvas.height), 0, 0)
    self.postMessage(await canvas.convertToBlob({ type: 'image/png' }))
  } catch (error) {
    self.postMessage(String(error))
  }
}
