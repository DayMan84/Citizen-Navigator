import { BELT_BOX, BeltSign, METAL, STRAP_DOTS, beltColours } from '@/components/BeltSign'
import { airLeft, schedule, status } from '@/components/Passengers'
import { fit } from '@/components/InfoStrip'
import { bandArc, onBand, textAt, type RingPose } from '@/nav/ringFold'
import type { Theme } from '@/nav/themes'
import { PAX } from '../../electron/services/cardPlacement'
import { rankName, usePassengers } from '@/store/passengerStore'

/**
 * The passengers as a part of the flight card: the seatbelt sign, how the flight goes, and the button for the list.
 * The card itself lets every click through to the game. Whatever has `data-pax` gets a clickable spot laid over it by
 * HotSpots in Passengers.tsx.
 */
function useCabin() {
  const trip = usePassengers((s) => s.trip)
  const sign = usePassengers((s) => s.sign)
  const inCard = usePassengers((s) => s.inCard)
  const asking = usePassengers((s) => s.asking)
  const now = trip && status(trip), air = trip && airLeft(trip), due = trip && schedule(trip)
  return { trip, asking, due, sign, now, air, count: inCard?.count ?? 0, hotkey: inCard?.hotkey ?? '' }
}

/** The same rows as the readouts on the card's right: the middle of the first, and the distance to the next. */
const ROW = { first: 68, step: 93 }
const LEFT = 16, WIDE = PAX.column - 2 * LEFT, SIGN = 76

/** The column on the left inside the rectangle's frame. Folded, it is as low as a row and only has the button. */
export function PassengerColumn({ x, y, height, joined, theme, fill }: { x: number; y: number; height: number; /** How far it has become one with a strip on its left. */ joined: number; theme: Theme; fill: number }) {
  const { trip, asking, due, sign, now, air, count, hotkey } = useCabin()
  const rank = usePassengers((s) => rankName(s.points))
  const open = Math.min(Math.max((height - 240) / 140, 0), 1)
  const button = 46 + 18 * open, top = height - button - (6 + 18 * open)
  const scale = (WIDE - 12) / BELT_BOX.width
  const cells: { label: string; value: string; colour: string; beside?: { label: string; value: string; colour?: string } | null }[] = trip && now
    ? [{ label: `${trip.offer.passengers} PASSENGER${trip.offer.passengers === 1 ? '' : 'S'}`, value: now.text, colour: now.colour },
        air ? { label: 'NO LIFE SUPPORT', value: air, colour: '#ff5a4f' } : { label: 'SCORE', value: String(Math.ceil(trip.score)), colour: theme.value, beside: due }]
    : [{ label: 'PILOT RANK', value: rank, colour: theme.value }, { label: 'FLIGHTS HERE', value: String(count), colour: '#5dffa0' }]
  // Open, the number stands above the button.
  const many = !trip && open < 0.5 ? count : 0
  return (
    <g className="card-passengers" transform={`translate(${x} ${y})`} fontWeight={600}>
      {joined > 0 && <line x1={0} x2={0} y1={14} y2={height - 14} stroke={theme.line} strokeOpacity={0.4 * joined} />}
      <line x1={PAX.column} x2={PAX.column} y1={11 + 12 * open} y2={height - 11 - 13 * open} stroke={theme.line} strokeOpacity={0.4} />
      {open > 0 && (
        <g opacity={open}>
          <g data-pax="sign">
            <rect x={LEFT} y={ROW.first - SIGN / 2 - 4} width={WIDE} height={SIGN} rx={5} fill="#050709" fillOpacity={Math.max(fill, 0.8)} stroke={sign ? '#ffd92e' : '#6d7a86'} strokeWidth={1.4} />
            <g transform={`translate(${LEFT + 6} ${ROW.first - 2 - (BELT_BOX.height * scale) / 2})`}>
              <BeltSign on={sign} width={BELT_BOX.width * scale} height={BELT_BOX.height * scale} />
            </g>
          </g>
          {cells.map(({ label, value, colour, beside }, i) => (
            <g key={i} transform={`translate(${LEFT + 2} ${ROW.first + (i + 1) * ROW.step})`}>
              <line x1={0} x2={WIDE - 4} y1={-53.5} y2={-53.5} stroke={theme.line} strokeOpacity={0.45} />
              {[{ label, value, colour }, ...(beside ? [beside] : [])].map((c, k) => {
                // Two in a row: the score needs less room than the time.
                const wide = !beside ? WIDE : k ? WIDE * 0.55 : WIDE * 0.4
                return (
                  <g key={k} transform={`translate(${k * WIDE * 0.43} 0)`}>
                    <text y={-20} fontSize={fit(c.label, wide, 19, 0.68)} fontWeight={500} letterSpacing={0.6} fill={theme.label}>{c.label}</text>
                    <text y={16} fontSize={fit(c.value, wide, 33)} fill={c.colour ?? theme.value}>{c.value}</text>
                  </g>
                )
              })}
            </g>
          ))}
          <line x1={LEFT + 2} x2={PAX.column - LEFT - 2} y1={ROW.first + 3 * ROW.step - 53.5} y2={ROW.first + 3 * ROW.step - 53.5} stroke={theme.line} strokeOpacity={0.45} />
        </g>
      )}
      <g data-pax="list" transform={`translate(0 ${top})`}>
        <rect x={LEFT} width={WIDE} height={button} rx={5} fill={theme.accent} fillOpacity={0.12} stroke={theme.accent} strokeOpacity={0.8} strokeWidth={1.4} />
        <g textAnchor="middle">
          <text x={PAX.column / 2} y={button / 2 - 2} fontSize={16 + 3 * open} letterSpacing={0.6} fill={asking ? '#ffd24a' : theme.value}>{asking ? 'TRANSFER?' : `${many ? `${many} ` : ''}FLIGHT${many === 1 ? '' : 'S'}`}</text>
          <text x={PAX.column / 2} y={button / 2 + 15 + 2 * open} fontSize={12.5 + open} fontWeight={500} fill={theme.label}>{hotkey}</text>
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
  const { trip, asking, due, now, air, count, hotkey } = useCabin()
  if (asking) return { title: 'TRANSFER PASSENGERS?', value: hotkey, unit: '', colour: '#ffd24a' }
  if (!trip || !now) return { title: `${count} FLIGHT${count === 1 ? '' : 'S'} HERE`, value: hotkey, unit: '', colour: '#5dffa0' }
  return air ? { title: 'NO LIFE SUPPORT', value: air, unit: '', colour: '#ff5a4f' }
    : { title: `SCORE ${Math.ceil(trip.score)} · ${due ? `${due.short ?? due.label} ${due.value}` : `${trip.offer.passengers} PAX`}`, value: now.text, unit: '', colour: now.colour }
}
export const BandButton = ({ pose, from, to, theme }: { pose: RingPose; from: number; to: number; theme: Theme }) => (
  <path data-pax="list" d={bandCell(pose, from, to)} fill={theme.accent} fillOpacity={0.1} stroke={theme.accent} strokeOpacity={0.7} strokeWidth={1.4} strokeLinejoin="round" />
)
