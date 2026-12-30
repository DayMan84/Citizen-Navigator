import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { drag, placeBeside, placementOf, readPlacement, rectOf, rightInset, type Edges, type Placement, type Rect, type Space } from '@/components/floatingRect'
import { Tip } from '@/components/Tip'
import { closeWindow, showWindow, useWindows, type MapWindow } from '@/store/mapWindows'
import { useOverlayStore } from '@/store/overlayStore'

const HANDLES: [string, Edges][] = [
  ['n', { top: true }], ['s', { bottom: true }], ['w', { left: true }], ['e', { right: true }],
  ['nw', { top: true, left: true }], ['ne', { top: true, right: true }], ['sw', { bottom: true, left: true }], ['se', { bottom: true, right: true }],
]
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

function save(key: string, placement: Placement | null) {
  try {
    if (placement) localStorage.setItem(key, JSON.stringify(placement))
    else localStorage.removeItem(key)
  } catch {
    // Storage is full or blocked. The panel still works, it only forgets its place.
  }
}

/** Where each open window is, for the ones that open after it. A window that only hides for a while keeps its place in `kept`. */
const shown = new Map<MapWindow, Rect>()
const kept = new Map<MapWindow, Placement | null>()
useWindows.subscribe(({ open }) => { for (const id of kept.keys()) if (!open.includes(id)) kept.delete(id) })
const others = (id: MapWindow) => useWindows.getState().open.flatMap((o) => (o !== id && shown.get(o)) || [])

/** Closes a window that takes up most of the map, so that the place it shows is in sight. */
export function makeWay(id: MapWindow) {
  const r = shown.get(id)
  if (r && r.x < 200) closeWindow(id)
}

/** A window over the map that the player can move and resize. It starts at the right, and keeps its place between sessions. */
export function FloatingPanel({ id, title, tip, storageKey, wide, onClose = () => closeWindow(id), children }: { id: MapWindow; title: string; /** Help for the whole panel. */ tip?: ReactNode; storageKey: string; /** Its width until the player changes it. */ wide?: number; onClose?: () => void; children: ReactNode }) {
  const root = useRef<HTMLElement>(null)
  // The panel is zoomed with the rest of the interface, so its own units are screen pixels over this.
  const scale = useOverlayStore((s) => s.uiScale)
  const [space, setSpace] = useState<Space | null>(null)
  const [saved, setSaved] = useState(() => readPlacement(localStorage.getItem(storageKey)))
  const [placement, setPlacement] = useState<Placement | null>(null)
  const depth = useWindows((s) => s.open.indexOf(id))
  const held = useRef<{ edges: Edges; x: number; y: number; from: Rect } | null>(null)

  useLayoutEffect(() => {
    const map = root.current?.parentElement
    if (!map) return
    const measure = () => {
      // The tabs at the right of the map stay free, wherever the panel is dragged.
      const side = parseFloat(getComputedStyle(map).getPropertyValue('--side')) || 0
      const now = { width: (map.clientWidth - side) / scale, height: map.clientHeight / scale }
      if (!shown.has(id)) {
        const p = kept.has(id) ? kept.get(id)! : placeBeside(readPlacement(localStorage.getItem(storageKey)), others(id), now, wide)
        // Right away, for a window that opens at the same moment.
        shown.set(id, rectOf(p, now, wide))
        kept.set(id, p)
        setPlacement(p)
      }
      setSpace(now)
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(map)
    return () => watch.disconnect()
  }, [scale, id, storageKey, wide])

  const rect = space && rectOf(placement, space, wide)
  // The info panel and the buttons at the right move over instead of disappearing underneath.
  useLayoutEffect(() => {
    const map = root.current?.parentElement
    if (!map || !space) return
    const tell = () => map.style.setProperty('--right-inset', `${rightInset([...shown.values()], space)}px`)
    shown.set(id, rectOf(placement, space, wide))
    tell()
    return () => { shown.delete(id); tell() }
  }, [id, placement, space, wide])

  const move = (p: Placement | null) => { kept.set(id, p); setPlacement(p) }
  const put = (next: Rect, keep: boolean) => {
    if (!space) return
    const p = placementOf(next, space)
    move(p)
    if (keep) { save(storageKey, p); setSaved(p) }
  }
  const reset = () => {
    save(storageKey, null)
    setSaved(null)
    if (space) move(placeBeside(null, others(id), space, wide))
  }
  const grab = (edges: Edges) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !rect || (e.target as Element).closest('button, [popover]')) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    held.current = { edges, x: e.clientX, y: e.clientY, from: rect }
  }
  const pull = (e: PointerEvent<HTMLElement>, keep = false) => {
    const h = held.current
    if (!h || !space) return
    const [dx, dy] = [(e.clientX - h.x) / scale, (e.clientY - h.y) / scale]
    if (keep) held.current = null
    // A plain click leaves a docked panel docked.
    if (dx || dy) put(drag(h.from, h.edges, dx, dy, space), keep)
  }
  const handlers = (edges: Edges) => ({
    onPointerDown: grab(edges),
    onPointerMove: (e: PointerEvent<HTMLElement>) => pull(e),
    onPointerUp: (e: PointerEvent<HTMLElement>) => pull(e, true),
    onPointerCancel: () => { held.current = null },
  })
  const nudge = (e: KeyboardEvent) => {
    const step = ARROWS[e.key]
    if (!step || !rect || !space || e.target !== e.currentTarget) return
    e.preventDefault()
    put(drag(rect, e.shiftKey ? { right: true, bottom: true } : {}, step[0] * 16, step[1] * 16, space), true)
  }

  return (
    <section
      ref={root}
      className="ark-float-panel float-window"
      aria-label={title}
      onPointerDownCapture={() => showWindow(id)}
      onFocusCapture={() => showWindow(id)}
      style={rect ? { left: rect.x, top: rect.y, width: rect.width, height: rect.height, zIndex: 41 + Math.max(0, depth) } : { visibility: 'hidden' }}
    >
      <header
        className="float-head"
        tabIndex={0}
        title="Drag to move. Drag an edge or corner to resize. Arrow keys move it, and Shift with an arrow key resizes it."
        aria-label={`Move ${title}`}
        onKeyDown={nudge}
        {...handlers({})}
      >
        <h2>{tip ? <Tip about={title} tip={tip}>{title}</Tip> : title}</h2>
        {saved && (
          <button type="button" className="ovl-chip" onClick={reset}>
            Reset position
          </button>
        )}
        <button type="button" className="icon-btn" title="Close" aria-label={`Close ${title}`} onClick={onClose}>×</button>
      </header>
      <div className="float-body panel-stack">{children}</div>
      {HANDLES.map(([id, edges]) => <i key={id} className={`float-handle ${id}`} aria-hidden {...handlers(edges)} />)}
    </section>
  )
}
