import { webm } from './webm'

export type Export = { width: number; height: number; fps: number; /** Film milliseconds. */ length: number }
/** Bits a second for a clean picture, by size. */
const rateFor = ({ width, height, fps }: Export) => Math.round(width * height * 4.4 * (fps > 30 ? 1.5 : 1))
/** About how large the file gets, in megabytes. */
export const sizeOf = (e: Export) => (rateFor(e) * e.length) / 8e9

/** Lets the window draw and answer clicks, also while it is behind another one, where timers nearly stop. */
const breathe = () => new Promise<void>((done) => { const c = new MessageChannel(); c.port1.onmessage = () => done(); c.port2.postMessage(0) })

/**
 * Makes a film file picture by picture. No picture is dropped on a slow computer: it only takes longer. Everything stays
 * in memory here and nothing is sent anywhere.
 */
export async function exportFilm(e: Export, draw: (ms: number) => HTMLCanvasElement, progress: (share: number) => void, stop: AbortSignal): Promise<Blob | null> {
  if (typeof VideoEncoder === 'undefined') throw Error('This computer can’t make videos.')
  const choices = [['V_VP9', 'vp09.00.51.08'], ['V_VP8', 'vp8']] as const
  let codec: 'V_VP9' | 'V_VP8' | null = null, config: VideoEncoderConfig | null = null
  for (const [name, id] of choices) {
    const wanted: VideoEncoderConfig = { codec: id, width: e.width, height: e.height, framerate: e.fps, bitrate: rateFor(e), latencyMode: 'quality' }
    if ((await VideoEncoder.isConfigSupported(wanted).catch(() => null))?.supported) { codec = name; config = wanted; break }
  }
  if (!codec || !config) throw Error('This computer can’t make videos of that size.')

  const chunks: Parameters<typeof webm>[0] = []
  let failed: unknown
  const encoder = new VideoEncoder({
    output: (c) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ data, ms: c.timestamp / 1000, key: c.type === 'key' }) },
    error: (err) => { failed = err },
  })
  try {
    encoder.configure(config)
    const count = Math.max(1, Math.round((e.length / 1000) * e.fps))
    for (let i = 0; i < count; i++) {
      if (stop.aborted) return null
      if (failed) throw failed
      const ms = (i * 1000) / e.fps
      const frame = new VideoFrame(draw(ms), { timestamp: Math.round(ms * 1000), duration: Math.round(1e6 / e.fps) })
      encoder.encode(frame, { keyFrame: i % (e.fps * 2) === 0 })
      frame.close()
      if (i % 5 === 0) progress(i / count)
      await breathe()
      while (encoder.encodeQueueSize > 6 && !failed) await new Promise((r) => encoder.addEventListener('dequeue', r, { once: true }))
    }
    await encoder.flush()
    if (failed) throw failed
    progress(1)
    return new Blob(webm(chunks, { width: e.width, height: e.height, codec, durationMs: e.length }) as BlobPart[], { type: 'video/webm' })
  } finally { if (encoder.state !== 'closed') encoder.close() }
}

export function saveFile(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}
