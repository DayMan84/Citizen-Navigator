import { BELT_BOX, BeltSign, METAL, STRAP_DOTS, beltColours } from '@/components/BeltSign'
import { airLeft, status } from '@/components/Passengers'
import { fit } from '@/components/InfoStrip'
import { bandArc, onBand, textAt, type RingPose } from '@/nav/ringFold'
import type { Theme } from '@/nav/themes'
import { PAX } from '../../electron/services/cardPlacement'
import { usePassengers } from '@/store/passengerStore'

/**
 * The passengers as a part of the flight card: the seatbelt sign, how the flight goes, and the button for the list.
 * The card itself lets every click through to the game. Whatever has `data-pax` gets a clickable spot laid over it by
 * HotSpots in Passengers.tsx.
 */
function useCabin() {
  const trip = usePassengers((s) => s.trip)
  const sign = usePassengers((s) => s.sign)
  const inCard = usePassengers((s) => s.inCard)
  const now = trip && status(trip), air = trip && airLeft(trip)
  return { trip, sign, now, air, count: inCard?.count ?? 0, hotkey: inCard?.hotkey ?? '' }
}

const SIGN = { x: 16, y: 8, width: 236, height: PAX.row - 16 }

/** A row along the top or bottom of the rectangle, inside its frame. */
export function PassengerRow({ x, y, width, line, theme, fill }: { x: number; y: number; width: number; /** Where the row meets the rest of the card. */ line: 'top' | 'bottom'; theme: Theme; fill: number }) {
  const { trip, sign, now, air, count, hotkey } = useCabin()
  const edge = line === 'top' ? 0 : PAX.row
  // Folded beside a column of readouts there is only room for the button.
  const narrow = width < 480
  const button = narrow ? { x: 8, width: width - 16 } : { x: width - 150, width: 134 }
  const scale = Math.min((SIGN.width - 16) / BELT_BOX.width, (SIGN.height - 4) / BELT_BOX.height)
  return (
    <g className="card-passengers" transform={`translate(${x} ${y})`} fontWeight={600}>
      <line x1={14} x2={width - 14} y1={edge} y2={edge} stroke={theme.line} strokeOpacity={0.45} />
      {!narrow && trip && now && (
        <>
          <g data-pax="sign">
            <rect {...SIGN} rx={5} fill="#050709" fillOpacity={Math.max(fill, 0.8)} stroke={sign ? '#ffd92e' : '#6d7a86'} strokeWidth={1.4} />
            <g transform={`translate(${SIGN.x + (SIGN.width - BELT_BOX.width * scale) / 2} ${SIGN.y + (SIGN.height - BELT_BOX.height * scale) / 2 + 2})`}>
              <BeltSign on={sign} width={BELT_BOX.width * scale} height={BELT_BOX.height * scale} />
            </g>
          </g>
          <text x={268} y={28} fontSize={fit(now.text, 176, 20)} fill={now.colour}>{now.text}</text>
          {air ? <text x={268} y={51} fontSize={18} fill="#ff5a4f"><tspan fontSize={13}>NO AIR </tspan>{air}</text>
            : <text x={268} y={51} fontSize={20} fill={theme.value}>{Math.ceil(trip.score)}<tspan dx={8} fontSize={14} fontWeight={500} fill={theme.label}>{trip.offer.passengers} PAX</tspan></text>}
        </>
      )}
      {!narrow && !trip && <text x={20} y={39} fontSize={20} fill={theme.value}><tspan fill="#5dffa0">{count}</tspan> passenger flight{count === 1 ? '' : 's'} here</text>}
      <g data-pax="list">
        <rect x={button.x} y={SIGN.y} width={button.width} height={SIGN.height} rx={5} fill={theme.accent} fillOpacity={0.12} stroke={theme.accent} strokeOpacity={0.8} strokeWidth={1.4} />
        <g textAnchor="middle">
          <text x={button.x + button.width / 2} y={29} fontSize={16} letterSpacing={0.6} fill={theme.value}>{narrow && count ? `${count} ` : ''}FLIGHTS</text>
          <text x={button.x + button.width / 2} y={47} fontSize={12.5} fontWeight={500} fill={theme.label}>{hotkey}</text>
        </g>
      </g>
    </g>
  )
}

/** Part of the band with its own background, a little inside the band's edges. */
function bandCell(pose: RingPose, from: number, to: number) {
  const gap = 5 / pose.length, edge = pose.thickness / 2 - 5
  return `${bandArc(pose, from + gap, to - gap, edge)}${bandArc(pose, to - gap, from + gap, -edge, false)}Z`
}

/** The sign bent along the band of the round card. */
export function BandSign({ pose, from, to }: { pose: RingPose; from: number; to: number }) {
  const sign = usePassengers((s) => s.sign)
  const { belt, arrow } = beltColours(sign)
  const middle = (from + to) / 2, room = (to - from) * pose.length - 26
  const scale = Math.min(room / BELT_BOX.width, (pose.thickness - 18) / BELT_BOX.height)
  const { flipped, opacity } = textAt(pose, middle)
  // Read from the outside or from the globe's side, whichever way is up here.
  const along = flipped === pose.up ? 1 : -1, out = flipped ? -1 : 1
  const at = (x: number, y: number) => onBand(pose, middle + (along * (x - BELT_BOX.width / 2) * scale) / pose.length, out * (BELT_BOX.height / 2 - 1 - y) * scale)
  return (
    <g data-pax="sign" opacity={opacity}>
      <path d={bandCell(pose, from, to)} fill="#050709" fillOpacity={0.85} stroke={sign ? '#ffd92e' : '#6d7a86'} strokeWidth={1.4} strokeLinejoin="round" />
      <path d={STRAP_DOTS.map(([x, y]) => { const p = at(x, y); return `M${p.x.toFixed(1)} ${p.y.toFixed(1)}h0` }).join('')} stroke={belt} strokeWidth={2.6 * scale} strokeLinecap="round" />
      {METAL.map(({ id, x, draw }) => {
        const p = at(x, 19), q = at(x + 1, 19)
        return <g key={id} transform={`translate(${p.x} ${p.y}) rotate(${(Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI}) scale(${scale}) translate(${-x} -19)`}>{draw(belt, arrow)}</g>
      })}
    </g>
  )
}

/** What the round card says about the flight, which is also the button for the list. */
export function useBandCabin() {
  const { trip, now, air, count, hotkey } = useCabin()
  if (!trip || !now) return { title: `${count} FLIGHT${count === 1 ? '' : 'S'} HERE`, value: hotkey, unit: '', colour: '#5dffa0' }
  return air ? { title: 'NO LIFE SUPPORT', value: air, unit: '', colour: '#ff5a4f' }
    : { title: `${trip.offer.passengers} PAX · SCORE ${Math.ceil(trip.score)}`, value: now.text, unit: '', colour: now.colour }
}
export const BandButton = ({ pose, from, to, theme }: { pose: RingPose; from: number; to: number; theme: Theme }) => (
  <path data-pax="list" d={bandCell(pose, from, to)} fill={theme.accent} fillOpacity={0.1} stroke={theme.accent} strokeOpacity={0.7} strokeWidth={1.4} strokeLinejoin="round" />
)
