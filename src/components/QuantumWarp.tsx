import { memo, useEffect, useRef } from 'react'

// Streaks move through depth at a constant speed. Perspective stretches the
// exposure towards the rim, leaving the centre dark enough for the destination.
export const QuantumWarp = memo(function QuantumWarp({ motion }: { motion: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const stars = Array.from({ length: 450 }, (_, i) => {
      const angle = i * 2.399963 + Math.random() * 0.025
      return {
        x: Math.cos(angle), y: Math.sin(angle),
        phase: Math.random(), speed: 0.38 + Math.random() * 0.62,
        exposure: 0.045 + Math.random() * 0.12,
        brightness: 0.4 + Math.random() * 0.6,
        colour: ['#edfaff', '#9ddaff', '#ffffff', '#6cbbf4'][i % 4],
      }
    })
    ctx.setTransform(2, 0, 0, 2, 320, 320)
    ctx.lineCap = 'round'
    const shade = ctx.createRadialGradient(0, 0, 24, 0, 0, 156)
    shade.addColorStop(0, '#02060d')
    shade.addColorStop(0.44, '#03081475')
    shade.addColorStop(1, '#07132200')
    const draw = (time: number) => {
      ctx.globalAlpha = 1
      ctx.fillStyle = '#030914'
      ctx.fillRect(-160, -160, 320, 320)
      for (const star of stars) {
        const t = (star.phase + time * star.speed) % 1
        const tail = 29 / (1 - t * 0.893)
        if (tail >= 160) continue
        const head = 29 / Math.max(0.1, 1 - (t + star.exposure) * 0.893)
        ctx.globalAlpha = star.brightness * Math.min(1, t * 2.5)
        ctx.strokeStyle = star.colour
        ctx.lineWidth = 0.34 + star.brightness * head / 220
        ctx.beginPath()
        ctx.moveTo(star.x * tail, star.y * tail)
        ctx.lineTo(star.x * head, star.y * head)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
      ctx.fillStyle = shade
      ctx.fillRect(-160, -160, 320, 320)
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let last = -Infinity
    function tick(now: number) {
      if (now - last >= 15) {
        draw(now / 1000)
        last = now
      }
      frame = requestAnimationFrame(tick)
    }
    function start() {
      cancelAnimationFrame(frame)
      if (motion && !reduced.matches) frame = requestAnimationFrame(tick)
      else draw(0)
    }
    start()
    reduced.addEventListener('change', start)
    return () => {
      cancelAnimationFrame(frame)
      reduced.removeEventListener('change', start)
    }
  }, [motion])
  return <canvas ref={canvas} width={640} height={640} aria-hidden="true" className="game-card-disc quantum-warp" />
})
