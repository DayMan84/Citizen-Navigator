import { useId } from 'react'
import { RING } from '../../electron/services/cardPlacement'
import { fit, useInfoCells } from '@/components/InfoStrip'
import { lerp } from '@/nav/cardFold'
import { bandArc, bandPath, onBand, shares, textAt, type RingPose } from '@/nav/ringFold'
import type { Row } from '@/nav/mode'
import { ZoneIcons, type Zone } from '@/components/ZoneMarks'

/** Room each kind of readout gets along the band. */
const WEIGHT = { main: 1.45, wide: 1.25, info: 1, zone: 0.95 }

/** The round card's readouts, all in one band: a ring round the globe, or a line once it opens. */
export function Band({ pose, rows, about, fill, width, preview, zone }: {
  pose: RingPose; rows: Row[]; about: boolean; fill: number; /** Width of the window, in the ring's units. */ width: number; preview: boolean; zone: Zone
}) {
  const id = useId()
  const extra = useInfoCells(preview)
  const info = extra.map((c) => ({ key: c.id as string, title: c.label, value: c.value, unit: '', colour: c.colour ?? '#fff', main: false, weight: c.wide || c.id === 'infoDensity' ? WEIGHT.wide : WEIGHT.info }))
  // Both icons, under the name of whoever is in charge.
  if (zone.law || zone.armistice !== undefined) info.push({ key: 'zone', title: zone.law?.short ?? 'WEAPONS', value: '', unit: '', colour: '#fff', main: false, weight: WEIGHT.zone })
  const main = rows.map((r, i) => {
    const goal = r.title === 'DISTANCE'
    return { key: `row-${i}`, title: r.title, value: (goal && about ? '≈ ' : '') + r.value, unit: r.unit ?? '', colour: r.colour ?? (goal ? '#2ff3f0' : '#fff'), main: true, weight: WEIGHT.main }
  })
  // The large readouts take the top of the ring. Cut at the top, the same ring runs the other way round from there.
  const left = Math.ceil(info.length / 2)
  const cells = pose.up
    ? [...[...info.slice(0, left), ...main.slice(0, 2)].reverse(), ...[...main.slice(2), ...info.slice(left)].reverse()]
    : [...info.slice(0, left), ...main, ...info.slice(left)]
  const spans = shares(cells.map((c) => c.weight))
  const edge = pose.thickness / 2
  return (
    <svg viewBox={`0 0 ${width} ${RING.size}`} className="card-band" aria-hidden>
      <path className="card-band-plate" d={bandPath(pose)} fill="#080c11" fillOpacity={fill} stroke="#8d98a3" strokeOpacity={0.6} strokeWidth={1.4} strokeLinejoin="round" />
      <path d={bandArc(pose, 0, 1, -edge + 2)} fill="none" stroke="#59d3ff" strokeOpacity={0.55} strokeWidth={2} />
      {cells.map((c, i) => {
        const { from, to } = spans[i]
        const { flipped, opacity } = textAt(pose, (from + to) / 2)
        const room = (to - from) * pose.length - 20
        const length = c.value.length + (c.unit ? c.unit.length * 0.76 + 0.4 : 0)
        const size = fit('0'.repeat(Math.ceil(length)), room, c.main ? lerp(28, 23, pose.open) : 17, 0.6)
        // Turned round, up is towards the globe.
        const line = (out: number) => bandArc(pose, ...(flipped === pose.up ? [from, to] as const : [to, from] as const), flipped ? -out : out)
        const key = `${id}-${c.key}`
        const middle = onBand(pose, (from + to) / 2, flipped ? 7 : -7)
        // Upright with the text beside it.
        const lean = ((((from + to) / 2 - 0.5) * pose.sweep * (pose.up ? -1 : 1) + (flipped !== pose.up ? Math.PI : 0)) * 180) / Math.PI
        const [a, b] = [onBand(pose, from, edge - 9), onBand(pose, from, 9 - edge)]
        return (
          <g key={c.key}>
            {i > 0 && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#aab4bd" strokeOpacity={0.45} />}
            <path id={`${key}-t`} d={line(12)} fill="none" />
            <path id={`${key}-v`} d={line(c.main ? -17 : -13)} fill="none" />
            {c.key === 'zone' && <g transform={`translate(${middle.x} ${middle.y}) rotate(${lean})`} opacity={opacity < 1 ? opacity : undefined}><ZoneIcons zone={zone} gap={32} /></g>}
            <g textAnchor="middle" opacity={opacity < 1 ? opacity : undefined}>
              <text fontSize={fit(c.title, room, c.main ? 13 : 11.5, 0.68)} fontWeight={500} letterSpacing={0.5} fill="#a3adb6">
                <textPath href={`#${key}-t`} startOffset="50%">{c.title}</textPath>
              </text>
              <text fontSize={size} fontWeight={600} fill={c.colour}>
                <textPath href={`#${key}-v`} startOffset="50%">{c.value}{c.unit && <tspan dx={4} fontSize={size * 0.76} fontWeight={500}>{c.unit}</tspan>}</textPath>
              </text>
            </g>
          </g>
        )
      })}
    </svg>
  )
}
