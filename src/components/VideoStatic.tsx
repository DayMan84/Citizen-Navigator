import { useEffect, useRef, useState } from 'react'

const SIZE = 128

/** Snow, scan lines and a rolling bar over the globe while its picture comes in or drops out. `clear` is 0 for no signal and 1 for a clean picture. */
export function VideoStatic({ clear, scale }: { clear: number; scale: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // Drawn again on every step of the fold, which is what makes it flicker.
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const lost = 1 - clear
    const image = ctx.createImageData(SIZE, SIZE)
    const roll = ((clear * 2.6) % 1) * SIZE
    // Every few rows the snow thickens, like a line that lost its sync.
    let torn = 0
    for (let y = 0; y < SIZE; y++) {
      if (y % 6 === 0) torn = Math.random() < lost * 0.35 ? 0.45 : 0
      const bar = Math.abs(y - roll) < 7 ? 0.35 : 0
      const scan = y % 3 === 0 ? 0.3 : 0
      for (let x = 0; x < SIZE; x++) {
        const i = (y * SIZE + x) * 4
        const snow = Math.random()
        const light = 70 + snow * 185
        image.data[i] = light * 0.72
        image.data[i + 1] = light * 0.94
        image.data[i + 2] = light
        image.data[i + 3] = 255 * Math.min(1, lost * (0.35 + snow * 0.65 + torn + bar) + scan * lost)
      }
    }
    ctx.putImageData(image, 0, 0)
  }, [clear])
  return <canvas ref={canvas} width={SIZE} height={SIZE} aria-hidden="true" className="game-card-disc video-static" style={{ transform: `scale(${scale})`, opacity: Math.min(1, clear * 4) }} />
}

const LINK_MS = 1100

/** The static of a picture coming in, running by itself. */
export function VideoLink() {
  const [clear, setClear] = useState(0.05)
  useEffect(() => {
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min((now - start) / LINK_MS, 1)
      setClear(Math.max(0.05, t))
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return clear < 1 ? <VideoStatic clear={clear} scale={1} /> : null
}
