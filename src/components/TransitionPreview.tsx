import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Vector3 } from 'three'
import { getBodies } from '@/data/stanton'
import { lineCourse, type SpaceNav } from '@/nav/spaceNav'
import { FlightCard, type CardData } from './GameCard'

export const demos = [
  ['open', 'Open mini map'],
  ['land', 'Landing readouts'],
  ['station', 'Station arrival'],
  ['entry', 'Space to atmosphere'],
  ['jump', 'Quantum departure'],
  ['return', 'Quantum to planet'],
  ['moon', 'Quantum to moon'],
  ['dock', 'Quantum to station'],
  ['wormhole', 'Into a wormhole'],
  ['exit', 'Out of a wormhole'],
  ['fold', 'Fold to compact'],
  ['expand', 'Expand from compact'],
] as const
type Demo = typeof demos[number][0]

const isArrival = (demo: Demo) => demo === 'return' || demo === 'moon' || demo === 'dock'

export function previewFrame(demo: Demo, after: boolean) {
  const folded = demo === 'expand' ? !after : demo === 'fold' && after
  return { card: sample(demo, after), demo: { folded } }
}

/** A waypoint a little up and to the right of the way ahead. */
const ahead: SpaceNav = {
  name: 'Destination', via: null, toward: [0.17, 0.97, 0.17], course: { ...lineCourse([0, 1, 0], 0)!, source: 'live' },
  off: 14, onCourse: false, blocker: null, jump: [], sights: [], finder: null, near: null,
}

function sample(demo: Demo, after: boolean): CardData {
  const station = (demo === 'station' || demo === 'dock' || demo === 'exit') && after
  const wormhole = demo === 'wormhole' && after || demo === 'exit' && !after
  const quantum = demo === 'jump' && after || isArrival(demo) && !after
  const space = demo === 'entry' && !after
  const landed = demo === 'land' && after
  const bodies = getBodies()
  const world = bodies.find(b => b.kind === (demo === 'moon' ? 'moon' : 'planet'))
    ?? bodies.find(b => b.kind === 'planet' || b.kind === 'moon')
  const body = station || quantum || wormhole ? undefined : world
  const name = demo === 'dock' ? 'Orbital Station' : world?.name ?? 'Destination'
  return {
    body, space: space ? ahead : null, now: Date.now(), dropIn: null, player: body ? new Vector3(0, 0, 1) : null, target: null, beyond: false, others: [], blind: false, within: null,
    wrongMap: null, ahead: null, radar: undefined, sun: null, change: null, heading: 68, speed: null, unplaced: null, about: false,
    station: station ? { name: 'Orbital Station', model: 'ring' } : null,
    trip: wormhole ? { name: 'Pyro', travelling: true, progress: 0, speed: null, wormhole: { to: 'Pyro', since: Date.now() - (after ? 0 : 92_000) } } : quantum ? { name, travelling: true, progress: 0.46, speed: 24000000 } : null,
    name: quantum ? name : wormhole ? 'Pyro' : undefined,
    mode: wormhole ? 'wormhole' : quantum ? 'quantum' : station ? (demo === 'dock' || demo === 'exit' ? 'space' : 'foot-station') : landed ? 'landed' : space ? 'space' : 'flight',
    position: { state: 'FIXED', text: 'PREVIEW', color: '#7fd3f5' }, signal: 'good',
    rows: wormhole ? [
      { title: 'TIME INSIDE', value: after ? '0:00' : '1:32' }, { title: 'QT FUEL', value: after ? '84' : '64', unit: '%' },
      { title: 'H2 FUEL', value: '96', unit: '%' }, { title: 'HULL', value: '98', unit: '%' },
    ] : quantum ? [
      { title: 'QT ETA', value: '01:38' }, { title: 'SPEED', value: '24,000', unit: 'km/s' },
      { title: 'QT FUEL', value: '86', unit: '%' }, { title: 'DISTANCE', value: '2.35', unit: 'Gm' },
    ] : landed ? [
      { title: 'HULL', value: '98', unit: '%' }, { title: 'H2 FUEL', value: '71', unit: '%' },
      { title: 'QT FUEL', value: '86', unit: '%' }, { title: 'SHIELDS', value: '100', unit: '%' },
    ] : station && (demo === 'dock' || demo === 'exit') ? [
      { title: 'SPEED', value: '125', unit: 'm/s' }, { title: 'H2 FUEL', value: '71', unit: '%' },
      { title: 'QT FUEL', value: '86', unit: '%' }, { title: 'HULL', value: '98', unit: '%' },
    ] : station ? [
      { title: 'FOOD', value: '84', unit: '%' }, { title: 'WATER', value: '72', unit: '%' },
      { title: 'OXYGEN', value: '100', unit: '%' }, { title: 'GRAVITY', value: '1.0', unit: 'G' },
    ] : [
      { title: 'HDG', value: '068\u00b0' }, { title: 'SPEED', value: '285', unit: 'm/s' },
      { title: 'HEIGHT AGL', value: '830', unit: 'm' }, { title: 'DISTANCE', value: '14.2', unit: 'km' },
    ],
  }
}

export default function TransitionPreview({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLDialogElement>(null)
  const drag = useRef({ x: 0, y: 0 })
  const [run, setRun] = useState({ demo: 'open' as Demo, replay: 0 })
  const [after, setAfter] = useState(false)
  const frame = useMemo(() => previewFrame(run.demo, after), [run, after])
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    if (!frame.card.trip?.travelling) return
    const start = performance.now()
    const arrival = isArrival(run.demo)
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - start
      setProgress(arrival ? Math.min(1, 0.78 + elapsed / 10000) : Math.min(1, elapsed / 12000))
      if (elapsed >= (arrival ? 2200 : 12000)) window.clearInterval(timer)
    }, 80)
    return () => window.clearInterval(timer)
  }, [frame, run.demo])
  const card = frame.card.trip ? { ...frame.card, trip: { ...frame.card.trip, progress } } : frame.card

  useEffect(() => {
    if (run.demo === 'open') return
    const timer = window.setTimeout(() => setAfter(true), isArrival(run.demo) ? 2350 : 1250)
    return () => window.clearTimeout(timer)
  }, [run])

  function move(x: number, y: number) {
    const el = panel.current!
    el.style.left = Math.max(0, Math.min(x, innerWidth - el.offsetWidth)) + 'px'
    el.style.top = Math.max(0, Math.min(y, innerHeight - el.offsetHeight)) + 'px'
  }
  useLayoutEffect(() => {
    const el = panel.current!
    el.showModal()
    move((innerWidth - el.offsetWidth) / 2, (innerHeight - el.offsetHeight) / 2)
    const fit = () => move(el.offsetLeft, el.offsetTop)
    window.addEventListener('resize', fit)
    return () => {
      window.removeEventListener('resize', fit)
      el.close()
    }
  }, [])

  return (
    <dialog ref={panel} className="transition-preview" aria-labelledby="preview-title"
      onCancel={onClose} onKeyDown={e => e.stopPropagation()}>
      <header>
        <h2 id="preview-title"
          onPointerDown={e => {
            if (e.button !== 0 || !e.isPrimary) return
            const rect = panel.current!.getBoundingClientRect()
            drag.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={e => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              move(e.clientX - drag.current.x, e.clientY - drag.current.y)
            }
          }}>
          <span aria-hidden>⠿</span> Mini map preview
        </h2>
        <button type="button" className="ghost-btn" onClick={onClose}>Close</button>
      </header>
      <div className="preview-layout">
        <div className="preview-stage" aria-hidden="true">
          <FlightCard card={card} demo={{ ...frame.demo, replay: run.replay }} />
        </div>
        <div className="preview-list" role="group" aria-label="Transitions">
          {demos.map(([id, label]) => (
            <button type="button" key={id} aria-pressed={run.demo === id}
              onClick={() => {
                setProgress(isArrival(id) ? 0.78 : 0)
                setAfter(false)
                setRun({ demo: id, replay: run.replay + (id === 'open' ? 1 : 0) })
              }}>
              <span aria-hidden>{run.demo === id ? '↻' : '▷'}</span> {label}
            </button>
          ))}
        </div>
      </div>
      <footer>Sample data · Select a transition again to replay it. Drag the title to move.</footer>
    </dialog>
  )
}
