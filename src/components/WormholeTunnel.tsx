import { memo, useEffect, useRef } from 'react'

const RINGS = 26
const POINTS = 40

/** A twisting tunnel seen from inside, with its far end wandering as it bends. Dark in the middle, for the name. */
export const WormholeTunnel = memo(function WormholeTunnel({ motion }: { motion: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const sparks = Array.from({ length: 90 }, (_, i) => ({
      angle: i * 2.399963, phase: Math.random(), speed: 0.35 + Math.random() * 0.5, size: 0.5 + Math.random() * 1.1,
    }))
    ctx.setTransform(2, 0, 0, 2, 320, 320)
    ctx.lineCap = 'round'
    const shade = ctx.createRadialGradient(0, 0, 10, 0, 0, 160)
    shade.addColorStop(0, '#05020ef5')
    shade.addColorStop(0.42, '#07031499')
    shade.addColorStop(0.75, '#07031400')
    shade.addColorStop(1, '#070314b0')
    /** Middle of the tunnel at a depth from 0, far off, to 1, at the ship. */
    const bend = (depth: number, time: number) => {
      const far = (1 - depth) ** 2
      return [Math.sin(time * 0.55) * 34 * far, Math.cos(time * 0.41) * 26 * far]
    }
    const draw = (time: number) => {
      ctx.globalAlpha = 1
      ctx.fillStyle = '#070314'
      ctx.fillRect(-160, -160, 320, 320)
      ctx.globalCompositeOperation = 'lighter'
      for (let i = 0; i < RINGS; i++) {
        const depth = (i / RINGS + time * 0.16) % 1
        const radius = 14 + 190 * depth ** 2.1
        const [x, y] = bend(depth, time)
        ctx.globalAlpha = Math.min(1, depth * 3) * (0.22 + 0.4 * depth)
        ctx.strokeStyle = `hsl(${262 + 46 * Math.sin(depth * 7 + time * 0.7)} 90% 66%)`
        ctx.lineWidth = 0.8 + depth * 5
        ctx.beginPath()
        for (let k = 0; k <= POINTS; k++) {
          const a = (k / POINTS) * Math.PI * 2
          // Ripples that turn with depth, so the walls seem to twist.
          const r = radius * (1 + 0.07 * Math.sin(a * 5 + depth * 9 - time * 1.3) + 0.04 * Math.sin(a * 3 - depth * 6 + time))
          ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
        }
        ctx.stroke()
      }
      for (const s of sparks) {
        const t = (s.phase + time * s.speed) % 1
        const [x, y] = bend(t, time)
        const a = s.angle + t * 1.6 + time * 0.15
        const near = 14 + 170 * t ** 2.1
        const far = near + 3 + 26 * t ** 2
        ctx.globalAlpha = Math.min(1, t * 2)
        ctx.strokeStyle = '#d9f1ff'
        ctx.lineWidth = s.size * (0.4 + t)
        ctx.beginPath()
        ctx.moveTo(x + Math.cos(a) * near, y + Math.sin(a) * near)
        ctx.lineTo(x + Math.cos(a + 0.05) * far, y + Math.sin(a + 0.05) * far)
        ctx.stroke()
      }
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.fillStyle = shade
      ctx.fillRect(-160, -160, 320, 320)
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let last = -Infinity
    function tick(now: number) {
      // Half the screen's rate is smooth enough here, and leaves more for the game.
      if (now - last >= 30) {
        draw(now / 1000)
        last = now
      }
      frame = requestAnimationFrame(tick)
    }
    function start() {
      cancelAnimationFrame(frame)
      if (motion && !reduced.matches) frame = requestAnimationFrame(tick)
      else draw(2)
    }
    start()
    reduced.addEventListener('change', start)
    return () => {
      cancelAnimationFrame(frame)
      reduced.removeEventListener('change', start)
    }
  }, [motion])
  return <canvas ref={canvas} width={640} height={640} aria-hidden="true" className="game-card-disc quantum-warp wormhole" />
})
