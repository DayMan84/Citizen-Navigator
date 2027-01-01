import { useId } from 'react'
import { usePassengers } from '@/store/passengerStore'
import { RING } from '../../electron/services/cardPlacement'
import { BandButton, BandSign, useBandCabin } from '@/components/CardPassengers'
import { fit, useInfoCells } from '@/components/InfoStrip'
import { lerp } from '@/nav/cardFold'
import { aroundFoot, bandArc, bandPath, onBand, shares, textAt, type RingPose } from '@/nav/ringFold'
import { STANDARD, type Theme } from '@/nav/themes'
import type { Row } from '@/nav/mode'
import { ZoneIcons, type Zone } from '@/components/ZoneMarks'
import type { Mood } from '@/nav/passengers'

/** Room each kind of readout gets along the band. */
const WEIGHT = { main: 1.45, wide: 1.25, info: 1, sign: 1.95, cabin: 1.35 }

/** The round card's readouts, all in one band: a ring round the globe, or a line once it opens. */
export function Band({ pose, rows, about, fill, width, preview, zone, mood, theme = STANDARD, passengers = false }: {
  /** Whether the passengers have their part of the band. */ passengers?: boolean
  theme?: Theme;  pose: RingPose; rows: Row[]; about: boolean; fill: number; /** Width of the window, in the ring's units. */ width: number; preview: boolean; zone: Zone; mood?: Mood | null
}) {
  const id = useId()
  const extra = useInfoCells(preview)
  const info = extra.map((c) => ({ key: c.id as string, title: c.label, value: c.value, unit: '', colour: c.colour ?? theme.value, main: false, weight: c.wide || c.id === 'infoDensity' ? WEIGHT.wide : WEIGHT.info }))
  const main = rows.map((r, i) => {
    const goal = r.title === 'DISTANCE'
    return { key: `row-${i}`, title: r.title, value: (goal && about ? '≈ ' : '') + r.value, unit: r.unit ?? '', colour: r.colour ?? (goal ? '#2ff3f0' : theme.value), main: true, weight: WEIGHT.main }
  })
  // The large readouts take the top of the ring. Cut at the top, the same ring runs the other way round from there.
  // Across from them, the passengers get the foot of the ring.
  const cabin = useBandCabin(), aboard = usePassengers((s) => Boolean(s.trip))
  const sign = passengers && aboard ? [{ key: 'sign', title: '', value: '', unit: '', colour: '', main: false, weight: WEIGHT.sign }] : []
  const flight = passengers ? [{ key: 'cabin', ...cabin, main: false, weight: WEIGHT.cabin }] : []
  // The sign is in the middle of the foot, so the readouts on its two sides should take about the same room.
  const weigh = (list: { weight: number }[]) => list.reduce((sum, c) => sum + c.weight, 0)
  const halves = (left: number) => pose.up
    ? [[...info.slice(0, left), ...main.slice(0, 2)].reverse(), [...flight, ...[...main.slice(2), ...info.slice(left)].reverse()]]
    : [[...flight, ...info.slice(0, left), ...main.slice(0, 2)], [...main.slice(2), ...info.slice(left)]]
  const uneven = (left: number) => { const [a, b] = halves(left); return Math.abs(weigh(a) - weigh(b)) }
  const even = Math.ceil(info.length / 2)
  const [before, after] = halves(sign.length ? [...info.keys(), info.length].reduce((a, b) => (uneven(b) < uneven(a) ? b : a), even) : even)
  const cells = pose.up ? [...before, ...sign, ...after] : [...before, ...after, ...sign]
  const weights = (list: { weight: number }[]) => list.map((c) => c.weight)
  const spans = sign.length ? aroundFoot(pose, weights(before), WEIGHT.sign, weights(after)) : shares(weights(cells))
  const edge = pose.thickness / 2
  // Opened out there is no minimap, so the zone icons sit at the right hand end of the line, on the side facing the screen.
  const ends = [onBand(pose, 0, 0), onBand(pose, 1, 0)]
  const end = ends[0].x > ends[1].x ? ends[0] : ends[1]
  return (
    <svg viewBox={`0 0 ${width} ${RING.size}`} className="card-band" aria-hidden>
      <path className="card-band-plate" d={bandPath(pose)} fill={theme.plate} fillOpacity={fill} stroke={theme.edge} strokeOpacity={0.6} strokeWidth={1.4} strokeLinejoin="round" />
      <path d={bandArc(pose, 0, 1, -edge + 2)} fill="none" stroke={theme.accent} strokeOpacity={0.55} strokeWidth={2} />
      {cells.map((c, i) => {
        const { from, to } = spans[i]
        if (c.key === 'sign') return <BandSign key="sign" pose={pose} from={from} to={to} />
        const { flipped, opacity } = textAt(pose, (from + to) / 2)
        const room = (to - from) * pose.length - 20
        const length = c.value.length + (c.unit ? c.unit.length * 0.76 + 0.4 : 0)
        const size = fit('0'.repeat(Math.ceil(length)), room, c.main ? lerp(28, 23, pose.open) : 17, 0.6)
        // Turned round, up is towards the globe.
        const line = (out: number) => bandArc(pose, ...(flipped === pose.up ? [from, to] as const : [to, from] as const), flipped ? -out : out)
        const key = `${id}-${c.key}`
        const [a, b] = [onBand(pose, from, edge - 9), onBand(pose, from, 9 - edge)]
        return (
          <g key={c.key}>
            {i > 0 && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={theme.line} strokeOpacity={0.45} />}
            {c.key === 'cabin' && <BandButton pose={pose} from={from} to={to} theme={theme} />}
            <path id={`${key}-t`} d={line(12)} fill="none" />
            <path id={`${key}-v`} d={line(c.main ? -17 : -13)} fill="none" />
            <g textAnchor="middle" opacity={opacity < 1 ? opacity : undefined}>
              <text fontSize={fit(c.title, room, c.main ? 13 : 11.5, 0.68)} fontWeight={500} letterSpacing={0.5} fill={theme.label}>
                <textPath href={`#${key}-t`} startOffset="50%">{c.title}</textPath>
              </text>
              <text fontSize={size} fontWeight={600} fill={c.colour}>
                <textPath href={`#${key}-v`} startOffset="50%">{c.value}{c.unit && <tspan dx={4} fontSize={size * 0.76} fontWeight={500}>{c.unit}</tspan>}</textPath>
              </text>
            </g>
          </g>
        )
      })}
      {pose.open > 0.9 && <g transform={`translate(${end.x - 4} ${end.y + (pose.up ? -1 : 1) * (edge + 22)})`} opacity={pose.open * 10 - 9}><ZoneIcons zone={zone} mood={mood} /></g>}
    </svg>
  )
}
