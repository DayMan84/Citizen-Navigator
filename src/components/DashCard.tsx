import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { PanelTrim } from '@/components/PanelTrim'
import { ZoneIcons, useZone } from '@/components/ZoneMarks'
import { FlightCard, type CardData } from '@/components/GameCard'
import { fit, twoLines, useInfoCells } from '@/components/InfoStrip'
import { useDangerAlert } from '@/components/DangerAlert'
import { cabinCell, useAboard } from '@/components/Passengers'
import { useHub } from '@/hooks/useFold'
import { LAYOUTS, LAYOUT_NAMES, PIECES, PIECE_NAMES, boxOf, columnsFor, dragPiece, fitLayout, type Layout, type LayoutId, type Piece, type PieceGrip, type PieceId } from '@/nav/dash'
import { moodOf } from '@/nav/passengers'
import { themedPath, type Theme } from '@/nav/themes'
import { useApproaches } from '@/store/approachStore'
import { ScopeButton } from '@/components/CardPlacer'
import { saveLayout, screenShape, shownPieces, useDress } from '@/store/cockpitStore'
import { usePassengers } from '@/store/passengerStore'
import { useOverlayStore } from '@/store/overlayStore'

type Cell = { key: string; label: string; value: string; unit?: string; colour?: string }

/** Text sizes are worked out in these units, which are a thousandth of the screen height. */
const UNIT = 1000

/** A few readouts on a panel of any shape. They line up in whichever rows and columns leave the text largest. */
export function DashPanel({ cells, piece, theme, fill, icons, three }: { cells: Cell[]; piece: Piece; theme: Theme; fill: number; /** Drawn on the right, in a box 40 high, and the readouts make room for it. */ icons?: ReactNode; /** The box is 72 wide, or 110 with three icons. */ three?: boolean }) {
  const W = piece.width * UNIT, H = piece.height * UNIT
  const cut = Math.min(12, H * 0.2)
  const aside = icons ? Math.min(W * (three ? 0.36 : 0.26), H * (three ? 1.65 : 1.1)) : 0
  const columns = columnsFor(cells.length, W - aside, H)
  const rows = Math.ceil(cells.length / columns)
  const w = (W - aside) / columns, h = H / rows
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="dash-panel" aria-hidden>
      <path d={themedPath(theme.shape, { x: 0, y: 0, width: W, height: H, cut })} fill={theme.plate} fillOpacity={fill} stroke={theme.edge} strokeOpacity={0.6} strokeWidth={1.3} />
      <PanelTrim theme={theme} width={W} height={H} cut={cut} />
      {icons && <svg className="dash-zone" x={W - aside - 4} y={H * 0.06} width={aside} height={aside / (three ? 2.75 : 1.8)} viewBox={three ? '-108 -20 110 40' : '-70 -20 72 40'}>{icons}</svg>}
      {cells.map((c, i) => {
        const x = (i % columns) * w, y = Math.floor(i / columns) * h
        const pad = Math.min(14, w * 0.09)
        const length = c.value.length + (c.unit ? c.unit.length * 0.76 + 0.5 : 0)
        // A steady size: a digit more or less must not make the number jump.
        const size = fit('0'.repeat(Math.max(5, Math.ceil(length))), w - pad * 2, h * 0.46, 0.62)
        const lines = !c.unit && length > 14 ? twoLines(c.value) : [c.value]
        const two = lines.length > 1 ? Math.min(...lines.map((l) => fit(l, w - pad * 2, h * 0.27))) : 0
        const label = fit(c.label, w - pad * 2, Math.min(h * 0.25, 17), 0.68)
        return (
          <g key={c.key}>
            {i % columns > 0 && <line x1={x} x2={x} y1={y + h * 0.18} y2={y + h * 0.82} stroke={theme.line} strokeOpacity={0.4} />}
            {i >= columns && <line x1={x + pad} x2={x + w - pad} y1={y} y2={y} stroke={theme.line} strokeOpacity={0.4} />}
            <text x={x + pad} y={y + h * 0.36} fontSize={label} fontWeight={500} letterSpacing={0.4} fill={theme.label}>{c.label}</text>
            <text x={x + pad} y={y + h * 0.79} fontSize={two || size} fontWeight={600} fill={c.colour ?? theme.value}>
              {two ? lines.map((l, k) => <tspan key={k} x={x + pad} y={y + h * (0.59 + k * 0.27)}>{l}</tspan>) : c.value}{c.unit && <tspan dx={size * 0.18} fontSize={size * 0.76} fontWeight={500}>{c.unit}</tspan>}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function useScreenShape() {
  const [shape, setShape] = useState(screenShape)
  useEffect(() => {
    const read = () => setShape(screenShape())
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [])
  return shape
}

/** The flight card taken apart: its map and readouts as separate pieces, spread over the free parts of a cockpit. */
export function DashCard({ card, hotkey, placing }: { card: CardData; hotkey: string; placing: boolean }) {
  const { theme, layout: saved, ship } = useDress()
  const aspect = useScreenShape()
  const [draft, setDraft] = useState<Layout | null>(null)
  const fill = useOverlayStore((s) => s.gameCardOpacity)
  const motion = useOverlayStore((s) => s.cardMotion)
  const info = useInfoCells(false)
  const zone = useZone(false)
  // At a station the map is not needed, as on the card. A warning brings it back, because it is shown there.
  const settled = useHub((s) => s.folded)
  const compact = useOverlayStore((s) => s.compactAtHubs)
  const danger = useDangerAlert()
  const aboard = useAboard()
  const sign = usePassengers((s) => s.sign)
  const landing = useApproaches((s) => Boolean(s.guidance?.near && s.guidance.phase !== 'landed'))
  const mapAway = settled && compact && !placing && !danger && !landing && !aboard

  const layout = draft ?? fitLayout(saved, aspect)
  const pieces = shownPieces(layout).filter((id) => id !== 'ship' || info.length > 0)
  const box = placing ? { x: -aspect / 2, y: 0, width: aspect, height: 1 } : boxOf(layout.ship.on && !info.length ? { ...layout, ship: { ...layout.ship, on: false } } : layout)
  if (!box) return null
  const lies = ({ x, y, width, height }: Piece): CSSProperties => ({
    left: `${((x - box.x) / box.width) * 100}%`, top: `${((y - box.y) / box.height) * 100}%`, width: `${(width / box.width) * 100}%`, height: `${(height / box.height) * 100}%`,
  })
  const rows = card.rows.map((r, i) => {
    const goal = r.title === 'DISTANCE'
    return { key: `row-${i}`, label: r.title, value: (goal && card.about ? '≈ ' : '') + r.value, unit: r.unit, colour: r.colour ?? (goal ? '#2ff3f0' : undefined) }
  })
  const cells: Record<Exclude<PieceId, 'map'>, Cell[]> = { main1: rows.slice(0, 2), main2: rows.slice(2), ship: info.map((c) => ({ key: c.id, label: c.label, value: c.value, colour: c.colour })) }
  // Without the map, which has them in its corner, the passengers join whatever is shown.
  if (aboard && !layout.map.on) (layout.ship.on && info.length ? cells.ship : layout.main2.on ? cells.main2 : cells.main1).push(cabinCell(aboard, sign))
  return (
    <div className={`dash ${motion ? '' : 'still'}`} role="status" aria-label="Flight card">
      {pieces.map((id) => (
        <div key={`${ship?.key}-${id}`} className={`dash-piece ${id === 'map' && mapAway ? 'away' : ''}`} style={lies(layout[id])}>
          {id === 'map' ? <FlightCard card={card} hotkey={hotkey} placing={placing} piece /> : <DashPanel cells={cells[id]} piece={layout[id]} theme={theme} fill={fill} three={Boolean(aboard && zone.law && zone.armistice !== undefined)} icons={id === 'main2' && (mapAway || !layout.map.on) && (aboard || zone.law || zone.armistice !== undefined) ? <ZoneIcons zone={zone} mood={aboard && moodOf(aboard)} /> : undefined} />}
        </div>
      ))}
      {placing && <DashPlacer key={ship?.key} layout={layout} lies={lies} aspect={aspect} onDraft={setDraft} />}
    </div>
  )
}

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const

/** Handles over every piece while the player arranges them. The window covers the whole screen meanwhile. */
function DashPlacer({ layout, lies, aspect, onDraft }: { layout: Layout; lies: (p: Piece) => CSSProperties; aspect: number; onDraft: (l: Layout | null) => void }) {
  const drag = useRef<{ id: PieceId; grip: PieceGrip; x: number; y: number; start: Piece } | null>(null)
  const latest = useRef(layout)
  latest.current = layout
  useEffect(() => () => onDraft(null), [onDraft])
  const commit = (next: Layout) => { onDraft(next); saveLayout(next) }
  const moved = (e: PointerEvent) => {
    const d = drag.current!
    return { ...latest.current, [d.id]: dragPiece(d.id, d.start, d.grip, (e.clientX - d.x) / window.innerHeight, (e.clientY - d.y) / window.innerHeight, aspect) }
  }
  const handlers = (id: PieceId, grip: PieceGrip) => ({
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { id, grip, x: e.clientX, y: e.clientY, start: latest.current[id] }
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => { if (drag.current) { e.stopPropagation(); onDraft(moved(e)) } },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      if (!drag.current) return
      e.stopPropagation()
      const next = moved(e)
      drag.current = null
      commit(next)
    },
    onPointerCancel: () => { drag.current = null },
  })
  const shown = shownPieces(layout)
  return (
    <div className="dash-placer">
      {shown.map((id) => (
        <div key={id} className="dash-grab" style={lies(layout[id])} {...handlers(id, 'move')}>
          <span>{PIECE_NAMES[id]}</span>
          {CORNERS.map((c) => <div key={c} className={`card-grip ${c}`} {...handlers(id, c)} />)}
        </div>
      ))}
      <div className="dash-bar">
        <p>Drag a piece to move it, or a corner to resize it.</p>
        <div>
          <ScopeButton onOnly={() => saveLayout(latest.current)} />
        </div>
        <div role="group" aria-label="Pieces shown">
          {PIECES.map((id) => (
            <button key={id} type="button" aria-pressed={layout[id].on} disabled={layout[id].on && shown.length === 1} onClick={() => commit({ ...layout, [id]: { ...layout[id], on: !layout[id].on } })}>{PIECE_NAMES[id]}</button>
          ))}
        </div>
        <div role="group" aria-label="Start from">
          <small>Start from</small>
          {(Object.keys(LAYOUTS) as LayoutId[]).map((id) => <button key={id} type="button" onClick={() => commit(fitLayout(LAYOUTS[id], aspect))}>{LAYOUT_NAMES[id]}</button>)}
        </div>
        <div>
          <button type="button" onClick={() => void window.scNav.setCardPlacing(false)}>Done</button>
          <button type="button" onClick={() => void window.scNav.setInteractive(true)}>Map</button>
        </div>
      </div>
    </div>
  )
}
