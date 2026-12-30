import { STRIP, cardLayout, type Frame, type Strip } from '../../electron/services/cardPlacement'
import { PanelTrim } from '@/components/PanelTrim'
import { STANDARD, themedPath, type Theme } from '@/nav/themes'
import { useHub } from '@/hooks/useFold'
import { useTelemetry } from '@/hooks/useTelemetry'
import { isGroundVehicle } from '@/nav/mode'
import { airSource } from '@/nav/telemetry'
import { useOverlayStore, type OverlayDisplay } from '@/store/overlayStore'

const ITEMS = ['infoShip', 'infoTemperature', 'infoAir', 'infoPressure', 'infoDensity'] as const satisfies readonly (keyof OverlayDisplay)[]
type Cell = { label: string; value: string; colour?: string; wide?: boolean }

/** Where the strip goes, or off when nothing in it is turned on. */
export function stripSide(s: OverlayDisplay): Strip {
  return ITEMS.some((k) => s[k]) ? s.infoSide : 'off'
}

export function useInfoCells(preview: boolean) {
  const current = useTelemetry((s) => s.frame)
  const f = useHub((s) => s.held) ?? current
  const shown = useOverlayStore()
  const air = f?.air
  // In a sealed ship the game measures the cabin, so say whose air this is.
  const where = f && air ? airSource(f).toUpperCase() + ' ' : ''
  const vacuum = air && air.temperature == null
  const density = f?.flight?.density
  const cells: Record<(typeof ITEMS)[number], Cell> = {
    infoShip: { wide: true, label: !f || f.vehicle != null ? (f && isGroundVehicle(f) ? 'VEHICLE' : 'SHIP') : 'PLAYER', value: !f ? '—' : f.ship || ['—', 'On foot', 'EVA', 'Seated'][f.locomotion ?? 0] || '—' },
    infoTemperature: { label: `${where}TEMP`, value: air?.temperature == null ? '—' : `${air.temperature.toFixed(0)} °C` },
    infoAir: {
      label: `${where}AIR`,
      value: !air ? '—' : vacuum ? 'No air' : air.breathable ? 'Breathable' : 'Unbreathable',
      colour: !air ? undefined : air.breathable && !vacuum ? '#5fe07a' : '#ffb02e',
    },
    infoPressure: { label: `${where}PRESS.`, value: !air || air.pressure == null ? '—' : `${air.pressure.toFixed(2)} atm` },
    infoDensity: { label: 'OUTSIDE DENSITY', value: density == null ? '—' : density < 0.001 ? 'Vacuum' : `${density.toFixed(3)} kg/m³` },
  }
  if (preview) {
    cells.infoShip = { label: 'SHIP', value: 'Gladius', wide: true }
    cells.infoTemperature = { label: 'CABIN TEMP', value: '21 C' }
    cells.infoAir = { label: 'CABIN AIR', value: 'Breathable', colour: '#5fe07a' }
    cells.infoPressure = { label: 'CABIN PRESS.', value: '1.00 atm' }
    cells.infoDensity = { label: 'OUTSIDE DENSITY', value: 'Vacuum' }
  }
  return ITEMS.filter((k) => shown[k]).map((k) => ({ ...cells[k], id: k }))
}

/** Largest size up to `most` at which the text fits. */
export const fit = (text: string, room: number, most: number, wide = 0.58) => Math.min(most, room / Math.max(text.length * wide, 1))

export function twoLines(text: string) {
  const words = text.split(' ')
  let best = [text]
  let longest = text.length
  for (let i = 1; i < words.length; i++) {
    const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
    const length = Math.max(...pair.map((p) => p.length))
    if (length < longest) [best, longest] = [pair, length]
  }
  return best
}

/** Extra readouts along one side of the flight card. */
export function InfoStrip({ side, frame = side, fill, merged = 0, preview = false, theme = STANDARD }: { theme?: Theme; preview?: boolean; side: Exclude<Strip, 'off'>; /** The card's box, where the passengers make it wider. */ frame?: Frame; fill: number; /** 1 once the card's own panel lies behind it. */ merged?: number }) {
  const cells = useInfoCells(preview)
  const { width: W, height: H } = cardLayout(frame).strip
  const column = W === STRIP.column
  // Ship names are the longest text, so they get more room in a row.
  const weights = cells.map((c) => (!column && c.wide ? 1.3 : 1))
  const total = weights.reduce((a, b) => a + b, 0)
  let from = 0
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="game-card-info" aria-hidden>
      <path d={themedPath(theme.shape, { x: 0, y: 0, width: W, height: H, cut: 10 })} fill={theme.plate} fillOpacity={fill * (1 - merged)} stroke={theme.edge} strokeOpacity={0.55 * (1 - merged)} strokeWidth={1.4} />
      <PanelTrim theme={theme} width={W} height={H} cut={10} opacity={1 - merged} />
      {cells.map((c, i) => {
        const span = ((column ? H : W) * weights[i]) / total
        const x = column ? 0 : from
        const y = column ? from : 0
        from += span
        const room = (column ? W : span) - 22
        const small = fit(c.value, room, 20)
        const lines = small < (column ? 17 : 15) ? twoLines(c.value) : [c.value]
        const size = lines.length > 1 ? Math.min(...lines.map((l) => fit(l, room, column ? 20 : 14.5))) : small
        const two = lines.length > 1
        const top = column ? y + span / 2 - (two ? 18 : 8) : two ? 17 : 22
        const step = column ? 21 : 15.5
        return (
          <g key={c.id} className="card-swap">
            {i > 0 && (column
              ? <line x1={14} x2={W - 14} y1={y} y2={y} stroke={theme.line} strokeOpacity={0.4} />
              : <line x1={x} x2={x} y1={11} y2={H - 11} stroke={theme.line} strokeOpacity={0.4} />)}
            <text x={x + 14} y={top} fontSize={fit(c.label, room, 11.5, 0.7)} fontWeight={500} letterSpacing={0.4} fill={theme.label}>{c.label}</text>
            {lines.map((line, k) => (
              <text key={k} x={x + 14} y={top + (two && !column ? 16 : 22) + k * step} fontSize={size} fontWeight={600} fill={c.colour ?? theme.value}>{line}</text>
            ))}
          </g>
        )
      })}
    </svg>
  )
}
