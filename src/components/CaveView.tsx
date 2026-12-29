import { useCallback, useEffect, useMemo, useRef } from 'react'
import { CavePanel } from '@/components/CavePanel'
import { CaveWay } from '@/components/CaveWay'
import { MOST, newId, nodeOf, solve, wayBack, type CaveMap, type Certainty, type LinkKind, type Picture, type Solved } from '@/nav/cave'
import { addPoint, choose, crumb, drag, edit, endDrag, joinTo, pictureOf, redo, removeChosen, showCave, undo, useCaves, useOpenCave } from '@/store/caveStore'
import './cave.css'

type View = { x: number; y: number; scale: number }
type Size = { width: number; height: number }
/** The same everywhere: a shape and a line style as well as a color. */
export const LOOKS: Record<Certainty, { color: string; label: string; what: string }> = {
  confirmed: { color: '#7dffb0', label: 'Confirmed', what: 'Position from /showlocation or the map' },
  measured: { color: '#58d0ff', label: 'Measured', what: 'Worked out from your distances and directions' },
  sketched: { color: '#ffc46b', label: 'Sketched', what: 'Drawn by hand, only roughly right' },
}
const NEAR = 13
const GRIDS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 50000]

export function CaveView({ paused }: { paused: boolean }) {
  const map = useOpenCave()
  return map ? <Workspace key={map.id} map={map} paused={paused} /> : null
}

function Workspace({ map, paused }: { map: CaveMap; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const readout = useRef<HTMLDivElement>(null)
  const size = useRef<Size>({ width: 1, height: 1 })
  const view = useRef<View>({ x: 0, y: 0, scale: 0 })
  const images = useRef(new Map<string, ImageBitmap | null>())
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const hold = useRef<{ x: number; y: number; from: View; moved: boolean; what: 'pan' | 'node' | 'picture' | 'draw' | 'erase'; id?: string; last?: [number, number]; line?: [number, number][] } | null>(null)
  const space = useRef(false)
  const frame = useRef(0)
  const { tool, level, side, chosen, scale } = useCaves()
  const solved = useMemo(() => solve(map), [map])
  const way = useMemo(() => new Set(map.here ? wayBack(map, map.here)?.steps.map((s) => s.link.id) : []), [map])
  const latest = useRef({ map, solved, way })
  latest.current = { map, solved, way }

  const draw = useCallback(() => {
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0
      const el = canvas.current, ctx = el?.getContext('2d')
      if (!el || !ctx) return
      const { width, height } = size.current, ratio = Math.min(window.devicePixelRatio, 2)
      if (el.width !== Math.round(width * ratio) || el.height !== Math.round(height * ratio)) { el.width = Math.round(width * ratio); el.height = Math.round(height * ratio) }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      paint(ctx, { ...latest.current, view: view.current, size: size.current, images: images.current, line: hold.current?.line, pointer: pointer.current })
    })
  }, [])
  // Anything React knows about can change the drawing.
  useEffect(draw)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const fit = useCallback(() => {
    const { map: m, solved: s } = latest.current, { side: flat, level: on } = useCaves.getState()
    const points = m.nodes.filter((n) => flat || n.level === on).map((n) => { const [x, y, z] = s.at.get(n.id)!; return [x, flat ? z : y] })
    if (!flat) for (const line of m.strokes) if (line.level === on) points.push(...line.points)
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1])
    const [left, right, low, high] = points.length ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] : [0, 0, 0, 0]
    const { width, height } = size.current
    // The panels cover both sides.
    const room = Math.max(160, width - (width > 900 ? 700 : 320))
    view.current = { x: (left + right) / 2, y: (low + high) / 2, scale: Math.min(20, room / Math.max(60, right - left), (height * 0.75) / Math.max(60, high - low)) }
    draw()
  }, [draw])

  useEffect(() => {
    const el = canvas.current!
    const measure = () => {
      size.current = { width: Math.max(1, el.clientWidth), height: Math.max(1, el.clientHeight) }
      if (!view.current.scale) fit()
      draw()
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [draw, fit])
  useEffect(fit, [side, fit])
  // A breadcrumb dropped off the edge comes into view.
  useEffect(() => {
    const p = map.here && solved.at.get(map.here)
    if (!p) return
    const { x, y } = toScreen(view.current, size.current, p[0], side ? p[2] : p[1])
    if (x < 0 || y < 0 || x > size.current.width || y > size.current.height) { Object.assign(view.current, { x: p[0], y: side ? p[2] : p[1] }); draw() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.here])

  useEffect(() => {
    for (const p of map.pictures) {
      if (p.kind !== 'plan' || images.current.has(p.id)) continue
      images.current.set(p.id, null)
      void pictureOf(p.id).then((image) => { images.current.set(p.id, image); draw() })
    }
  }, [map.pictures, draw])

  // Not a React handler: those can't stop the page from scrolling.
  useEffect(() => {
    const el = canvas.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const at = el.getBoundingClientRect(), v = view.current, s = size.current
      const x = e.clientX - at.left - s.width / 2, y = s.height / 2 - (e.clientY - at.top), before = v.scale
      v.scale = Math.max(0.005, Math.min(200, v.scale * Math.exp(-Math.max(-240, Math.min(240, e.deltaY)) * 0.0018)))
      v.x += x / before - x / v.scale
      v.y += y / before - y / v.scale
      draw()
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [draw])

  useEffect(() => {
    if (paused) return
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea, select, dialog')) return
      const k = e.key.toLowerCase()
      if (e.key === ' ') { space.current = true; if (!(e.target as HTMLElement).closest('button')) e.preventDefault() }
      else if (e.key === 'Escape') { const s = useCaves.getState(); useCaves.setState(s.chosen ? { chosen: null } : { tool: 'move', scale: [] }) }
      else if (e.key === 'Delete' || e.key === 'Backspace') removeChosen()
      else if (e.ctrlKey && !e.altKey && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      else if (e.ctrlKey && !e.altKey && k === 'y') { e.preventDefault(); redo() }
      else if (k === 'b' && !e.ctrlKey && !e.altKey && useCaves.getState().walkId === map.id) crumb()
    }
    const up = (e: KeyboardEvent) => { if (e.key === ' ') space.current = false }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); endDrag() }
  }, [paused, map.id])

  const local = (e: { clientX: number; clientY: number }) => { const at = canvas.current!.getBoundingClientRect(); return { x: e.clientX - at.left, y: e.clientY - at.top } }
  const ground = (x: number, y: number): [number, number] => [view.current.x + (x - size.current.width / 2) / view.current.scale, view.current.y + (size.current.height / 2 - y) / view.current.scale]
  const hitNode = (x: number, y: number) => {
    let best: string | null = null, least = NEAR
    for (const n of map.nodes) {
      const p = solved.at.get(n.id)!, q = toScreen(view.current, size.current, p[0], side ? p[2] : p[1])
      // Points of other levels are only shown, but can still be joined to.
      const d = Math.hypot(q.x - x, q.y - y) + (side || n.level === level ? 0 : 4)
      if (d < least) { best = n.id; least = d }
    }
    return best
  }
  const hitLink = (x: number, y: number) => {
    let best: string | null = null, least = 7
    for (const l of map.links) {
      const [a, b] = [l.a, l.b].map((id) => { const p = solved.at.get(id)!; return toScreen(view.current, size.current, p[0], side ? p[2] : p[1]) })
      const d = toSegment(x, y, a.x, a.y, b.x, b.y)
      if (d < least) { best = l.id; least = d }
    }
    return best
  }
  const hitPicture = ([x, y]: [number, number]) => [...map.pictures].reverse().find((p) => {
    if (p.kind !== 'plan' || !p.visible || p.level !== level) return false
    const c = Math.cos((p.turn * Math.PI) / 180), s = Math.sin((p.turn * Math.PI) / 180), dx = x - p.x, dy = y - p.y
    return Math.abs(dx * c - dy * s) <= p.width / 2 && Math.abs(dx * s + dy * c) <= (p.width * p.ratio) / 2
  })
  const erase = ([x, y]: [number, number]) => {
    const reach = 9 / view.current.scale
    const hit = (m: CaveMap) => m.strokes.filter((s) => s.level !== level || !s.points.some((p, i) => i > 0 && toSegment(x, y, s.points[i - 1][0], s.points[i - 1][1], p[0], p[1]) < reach))
    if (hit(map).length !== map.strokes.length) drag((m) => ({ ...m, strokes: hit(m) }))
  }

  const click = (x: number, y: number) => {
    const node = hitNode(x, y), at = ground(x, y)
    if (tool === 'passage' && !side) return node ? joinTo(node) : addPoint(...at)
    if (tool === 'scale' && !side) return useCaves.setState({ scale: scale.length > 1 ? [at] : [...scale, at] })
    const link = node ? null : hitLink(x, y)
    choose(node ? { type: 'node', id: node } : link ? { type: 'link', id: link } : null)
  }

  return (
    <div className="cave">
      <canvas
        ref={canvas} className={`cave-canvas tool-${tool}`} role="application" aria-label={`Cave map ${map.name}`}
        onPointerDown={(e) => {
          if (e.button > 1) return
          e.currentTarget.setPointerCapture(e.pointerId)
          ;(document.activeElement as HTMLElement | null)?.blur?.()
          const at = local(e), p = ground(at.x, at.y), free = e.button === 0 && !space.current && !side
          const node = free && tool === 'move' ? hitNode(at.x, at.y) : null
          const picture = free && tool === 'move' && !node && chosen?.type === 'picture' && hitPicture(p)?.id === chosen.id ? chosen.id : undefined
          const what = node ? 'node' : picture ? 'picture' : free && tool === 'draw' ? 'draw' : free && tool === 'erase' ? 'erase' : 'pan'
          hold.current = { ...at, from: { ...view.current }, moved: false, what, id: node ?? picture, last: p, ...(what === 'draw' ? { line: [p] } : {}) }
          if (what === 'erase') erase(p)
        }}
        onPointerMove={(e) => {
          const at = local(e), h = hold.current, p = ground(at.x, at.y)
          pointer.current = at
          if (readout.current) readout.current.textContent = side ? `${p[0].toFixed(1)} m east  ·  ${p[1].toFixed(1)} m up` : `${p[0].toFixed(1)} m  ${p[1].toFixed(1)} m`
          if (h) {
            h.moved ||= Math.hypot(at.x - h.x, at.y - h.y) > 4
            if (h.what === 'draw') {
              const last = h.line!.at(-1)!
              if (h.line!.length < MOST.points && Math.hypot(p[0] - last[0], p[1] - last[1]) * view.current.scale > 3) h.line!.push(p)
            } else if (h.what === 'erase') erase(p)
            else if (h.moved && h.what === 'pan') Object.assign(view.current, { x: h.from.x - (at.x - h.x) / h.from.scale, y: h.from.y + (at.y - h.y) / h.from.scale })
            else if (h.moved) {
              const dx = p[0] - h.last![0], dy = p[1] - h.last![1]
              h.last = p
              if (h.what === 'picture') drag((m) => ({ ...m, pictures: m.pictures.map((q) => (q.id === h.id ? { ...q, x: q.x + dx, y: q.y + dy } : q)) }))
              // Measured and confirmed points stay where the numbers put them.
              else if (solved.sure.get(h.id!) === 'sketched') { const all = tied(latest.current.map, h.id!); drag((m) => ({ ...m, nodes: m.nodes.map((n) => (all.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n)) })) }
            }
          }
          draw()
        }}
        onPointerUp={(e) => {
          const h = hold.current
          hold.current = null
          if (h?.what === 'draw' && h.line!.length > 1) edit((m) => (m.strokes.length >= MOST.strokes ? m : { ...m, strokes: [...m.strokes, { id: newId(), kind: useCaves.getState().stroke, level, points: h.line! }] }))
          else if (h && !h.moved && h.what !== 'erase' && h.what !== 'draw' && e.button === 0) click(h.x, h.y)
          endDrag()
          draw()
        }}
        onPointerCancel={() => { hold.current = null; endDrag(); draw() }}
        onPointerLeave={() => { pointer.current = null; if (readout.current) readout.current.textContent = ''; draw() }}
        onContextMenu={(e) => e.preventDefault()}
      />
      <CavePanel map={map} solved={solved} onFit={fit} onClose={() => showCave(null)} center={() => ({ x: view.current.x, y: view.current.y, width: (size.current.width / view.current.scale) * 0.4 })} />
      <CaveWay map={map} solved={solved} />
      <div className="cave-legend" aria-label="How sure each point is">
        {(Object.keys(LOOKS) as Certainty[]).map((k) => (
          <span key={k} title={LOOKS[k].what}><svg width="34" height="12" aria-hidden><Sign kind={k} /></svg>{LOOKS[k].label} <b>{[...solved.sure.values()].filter((v) => v === k).length}</b></span>
        ))}
      </div>
      <div className="survey-readout" ref={readout} />
    </div>
  )
}

/** The line and point of a certainty, for the legend and the diagram. */
export function Sign({ kind }: { kind: Certainty }) {
  const { color } = LOOKS[kind]
  return (
    <>
      <path d="M0 6H34" stroke={color} strokeWidth={2} strokeDasharray={kind === 'sketched' ? '4 3' : undefined} />
      {kind === 'confirmed' ? <path d="M17 0.5 22.5 6 17 11.5 11.5 6Z" fill={color} /> : <circle cx={17} cy={6} r={4} fill={kind === 'measured' ? color : '#07131d'} stroke={color} strokeWidth={2} />}
    </>
  )
}

/** The points that keep their distance to this one because it was measured. They move along with it. */
function tied(map: CaveMap, id: string) {
  const got = new Set([id]), legs = map.links.filter((l) => l.distance && (l.bearing != null || Math.abs(l.rise) >= l.distance * 0.99))
  for (let grew = true; grew;) {
    grew = false
    for (const l of legs) if (got.has(l.a) !== got.has(l.b)) { got.add(l.a).add(l.b); grew = true }
  }
  return got
}

const toScreen = (v: View, s: Size, x: number, y: number) => ({ x: s.width / 2 + (x - v.x) * v.scale, y: s.height / 2 - (y - v.y) * v.scale })
function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(ax + dx * t - x, ay + dy * t - y)
}
const metres = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m >= 10 ? Math.round(m) : Math.round(m * 10) / 10} m`)
const STROKE = { wall: '#d5e6ef', water: '#4b8dff', note: '#ff8fd0' }
const WIDTH: Record<LinkKind, number> = { passage: 5, tunnel: 8, crawl: 2, climb: 5, shaft: 4 }

function paint(ctx: CanvasRenderingContext2D, { map, solved, way, view, size, images, line, pointer }: {
  map: CaveMap; solved: Solved; way: Set<string>; view: View; size: Size; images: Map<string, ImageBitmap | null>; line?: [number, number][]; pointer: { x: number; y: number } | null
}) {
  const { level, side, chosen, tool, stroke, scale } = useCaves.getState()
  const at = (x: number, y: number) => toScreen(view, size, x, y)
  const spot = (id: string) => { const p = solved.at.get(id)!; return at(p[0], side ? p[2] : p[1]) }

  // Grid
  const step = GRIDS.find((g) => g * view.scale >= 45) ?? GRIDS.at(-1)!
  ctx.lineWidth = 1
  ctx.strokeStyle = '#12283a'
  ctx.beginPath()
  const [left, top] = [view.x - size.width / 2 / view.scale, view.y + size.height / 2 / view.scale]
  for (let x = Math.ceil(left / step) * step; at(x, 0).x < size.width; x += step) { const sx = Math.round(at(x, 0).x) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, size.height) }
  for (let y = Math.floor(top / step) * step; at(0, y).y < size.height; y -= step) { const sy = Math.round(at(0, y).y) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(size.width, sy) }
  ctx.stroke()

  if (!side) {
    for (const p of map.pictures) if (p.kind === 'plan' && p.visible && p.level === level) underlay(ctx, p, images.get(p.id) ?? null, at(p.x, p.y), view.scale, chosen?.type === 'picture' && chosen.id === p.id)
    ctx.lineCap = ctx.lineJoin = 'round'
    const run = (points: [number, number][], kind: keyof typeof STROKE) => {
      ctx.strokeStyle = STROKE[kind]
      ctx.lineWidth = kind === 'wall' ? 2.5 : 1.8
      ctx.setLineDash(kind === 'water' ? [6, 4] : [])
      ctx.beginPath()
      points.forEach(([x, y], i) => { const q = at(x, y); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y) })
      ctx.stroke()
    }
    for (const s of map.strokes) if (s.level === level) run(s.points, s.kind)
    if (line) run(line, stroke)
    ctx.setLineDash([])
  }

  const levelOf = new Map(map.nodes.map((n) => [n.id, n.level]))
  ctx.font = '600 11px Rajdhani, sans-serif'
  ctx.textAlign = 'center'
  for (const l of map.links) {
    const a = spot(l.a), b = spot(l.b), on = side || levelOf.get(l.a) === level || levelOf.get(l.b) === level
    const measured = Boolean(l.distance) && (l.bearing != null || Math.abs(l.rise) >= l.distance! * 0.99)
    const color = LOOKS[measured ? 'measured' : 'sketched'].color
    ctx.globalAlpha = on ? 1 : 0.22
    if (way.has(l.id) || (chosen?.type === 'link' && chosen.id === l.id)) {
      ctx.strokeStyle = chosen?.id === l.id ? '#ffffff' : '#7dffb055'
      ctx.lineWidth = WIDTH[l.kind] + 7
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
      ctx.strokeStyle = '#03060c'
      ctx.lineWidth = WIDTH[l.kind] + 3
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
    }
    ctx.strokeStyle = color
    ctx.lineWidth = WIDTH[l.kind]
    ctx.lineCap = 'butt'
    ctx.setLineDash(measured ? [] : [9, 6])
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
    ctx.setLineDash([])
    const long = Math.hypot(b.x - a.x, b.y - a.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
    if (l.kind === 'climb' || l.kind === 'shaft') {
      // Rungs across a climb, a closer ladder across a shaft.
      const ux = (b.x - a.x) / (long || 1), uy = (b.y - a.y) / (long || 1), gap = l.kind === 'climb' ? 12 : 6
      ctx.lineWidth = 1.5
      ctx.beginPath()
      for (let d = 12; d < long - 10; d += gap) { const x = a.x + ux * d, y = a.y + uy * d; ctx.moveTo(x - uy * 7, y + ux * 7); ctx.lineTo(x + uy * 7, y - ux * 7) }
      ctx.stroke()
    }
    if (l.oneWay && long > 26) {
      const ux = (b.x - a.x) / long, uy = (b.y - a.y) / long
      ctx.fillStyle = '#ffffff'
      ctx.beginPath(); ctx.moveTo(mx + ux * 9, my + uy * 9); ctx.lineTo(mx - ux * 6 - uy * 7, my - uy * 6 + ux * 7); ctx.lineTo(mx - ux * 6 + uy * 7, my - uy * 6 - ux * 7); ctx.fill()
    }
    const says = [l.distance && metres(l.distance), Math.abs(l.rise) >= 0.5 && `${l.rise > 0 ? '▲' : '▼'}${metres(Math.abs(l.rise))}`, l.hazards.length > 0 && '⚠'].filter(Boolean).join(' ')
    if (on && says && long > 60) label(ctx, says, mx, my - 10, '#cfe6f2')
  }

  ctx.font = '600 13px Rajdhani, sans-serif'
  for (const n of map.nodes) {
    const p = spot(n.id), on = side || n.level === level, sure = solved.sure.get(n.id)!, { color } = LOOKS[sure]
    ctx.globalAlpha = on ? 1 : 0.28
    const r = n.kind === 'chamber' ? 10 : n.kind === 'crumb' || n.kind === 'point' ? 5 : 7
    const picked = chosen?.type === 'node' && chosen.id === n.id, off = solved.offM.get(n.id) ?? 0
    if (picked && sure === 'measured' && off * view.scale > r + 4) {
      ctx.strokeStyle = color + '88'; ctx.lineWidth = 1; ctx.setLineDash([3, 4])
      ctx.beginPath(); ctx.arc(p.x, p.y, off * view.scale, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([])
    }
    if (picked || map.here === n.id) {
      ctx.strokeStyle = map.here === n.id ? '#ffffff' : color; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 6, 0, Math.PI * 2); ctx.stroke()
    }
    ctx.lineWidth = 2.5
    ctx.strokeStyle = color
    ctx.fillStyle = sure === 'sketched' ? '#07131d' : color
    ctx.beginPath()
    if (sure === 'confirmed') { ctx.moveTo(p.x, p.y - r - 2); ctx.lineTo(p.x + r + 2, p.y); ctx.lineTo(p.x, p.y + r + 2); ctx.lineTo(p.x - r - 2, p.y); ctx.closePath() }
    else ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill(); ctx.stroke()
    const sign = n.kind === 'entrance' ? 'IN' : n.kind === 'exit' ? 'OUT' : n.kind === 'junction' ? '✕' : n.kind === 'deadend' ? '–' : n.kind === 'landmark' ? '★' : ''
    if (sign) { ctx.fillStyle = sure === 'sketched' ? color : '#03121c'; ctx.font = `700 ${sign.length > 1 ? 7 : 9}px Rajdhani, sans-serif`; ctx.fillText(sign, p.x, p.y + 3); ctx.font = '600 13px Rajdhani, sans-serif' }
    const crowded = n.kind === 'point' || n.kind === 'crumb'
    if (on && (picked || map.here === n.id || !crowded || view.scale > 1.5)) label(ctx, `${n.hazards.length ? '⚠ ' : ''}${n.name}${map.here === n.id ? ' · you' : ''}`, p.x, p.y + r + 17, n.hazards.length ? '#ff9d7a' : '#e6f6ff')
  }
  ctx.globalAlpha = 1

  if (scale.length && tool === 'scale') {
    ctx.strokeStyle = ctx.fillStyle = '#ffffff'
    ctx.lineWidth = 1.5
    const [a, b] = scale.map(([x, y]) => at(x, y)), end = b ?? pointer
    ctx.beginPath(); ctx.arc(a.x, a.y, 4, 0, 7); ctx.fill()
    if (end) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(end.x, end.y); ctx.stroke(); ctx.beginPath(); ctx.arc(end.x, end.y, 4, 0, 7); ctx.fill() }
  }
  const from = tool === 'passage' && !side && pointer && chosen?.type === 'node' && nodeOf(map, chosen.id) ? spot(chosen.id) : null
  if (from) { ctx.strokeStyle = '#ffffff88'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(pointer!.x, pointer!.y); ctx.stroke(); ctx.setLineDash([]) }

  // Scale bar and north, at the bottom right
  const bar = step * view.scale, x = size.width - 24, y = size.height - 22
  ctx.strokeStyle = '#cfe6f2'; ctx.lineWidth = 2
  ctx.beginPath(); ctx.moveTo(x - bar, y - 5); ctx.lineTo(x - bar, y); ctx.lineTo(x, y); ctx.lineTo(x, y - 5); ctx.stroke()
  label(ctx, metres(step), x - bar / 2, y - 6, '#cfe6f2')
  if (side) return
  ctx.save()
  ctx.translate(x - 8, y - 46)
  if (solved.north !== null) {
    ctx.rotate((solved.north * Math.PI) / 180)
    ctx.fillStyle = '#cfe6f2'
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(7, 9); ctx.lineTo(0, 4); ctx.lineTo(-7, 9); ctx.fill()
    label(ctx, 'N', 0, -18, '#cfe6f2')
  }
  ctx.restore()
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  ctx.lineWidth = 3.5
  ctx.strokeStyle = '#03060ccc'
  ctx.lineJoin = 'round'
  ctx.strokeText(text, x, y)
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
}

function underlay(ctx: CanvasRenderingContext2D, p: Picture, image: ImageBitmap | null, at: { x: number; y: number }, scale: number, picked: boolean) {
  const w = p.width * scale, h = w * p.ratio
  ctx.save()
  ctx.translate(at.x, at.y)
  ctx.rotate((p.turn * Math.PI) / 180)
  ctx.globalAlpha = p.opacity
  if (image) ctx.drawImage(image, -w / 2, -h / 2, w, h)
  ctx.globalAlpha = 1
  if (picked || !image) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.setLineDash([5, 5]); ctx.strokeRect(-w / 2, -h / 2, w, h); ctx.setLineDash([]) }
  ctx.restore()
}
