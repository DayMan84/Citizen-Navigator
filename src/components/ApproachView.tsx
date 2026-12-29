import { DISC } from '@/nav/globeView'
import type { Guidance, Seen } from '@/nav/approachGuide'

const GREEN = '#7dffb2', AMBER = '#ffb02e', RED = '#ff5a4f', GREY = '#a9b7c3', CYAN = '#2ff3f0'
/** Card units for something as far to the side as it is ahead. Shows 42 degrees to each side. */
const ZOOM = DISC.r / Math.tan((42 * Math.PI) / 180)
/** Length of a needle's scale to each side. */
const SCALE = 62
const SIDE_Y = DISC.y + 104
const HEIGHT_X = DISC.x + 122

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export function metresText(m: number) {
  const n = Math.abs(m)
  return n < 1000 ? `${Math.round(n)} m` : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} km`
}
const heading = (deg: number) => `${String(Math.round(deg) % 360).padStart(3, '0')}°`
const onCard = (p: Seen) => ({ x: DISC.x + (p.x / p.z) * ZOOM, y: DISC.y - (p.y / p.z) * ZOOM })

/** What to do now, in a few words. */
export function adviceFor(g: Guidance): { text: string; colour: string } {
  if (g.phase === 'landed') return { text: 'LANDED', colour: GREEN }
  if (g.phase === 'missed') return { text: `CLIMB TO ${metresText(g.climbTo)}${g.leaveOn == null ? '' : ` · HDG ${heading(g.leaveOn)}`}`, colour: AMBER }
  if (g.rough) return { text: 'POSITION ROUGH · /showlocation', colour: AMBER }
  if (g.unstable) return { text: 'GO AROUND', colour: RED }
  if (g.phase === 'join') return { text: `TO GATE 1 · ${metresText(g.next)}`, colour: CYAN }
  if (g.phase === 'down') {
    const off = Math.hypot(g.pad.x, g.pad.z)
    return off > 15 ? { text: `PAD ${metresText(off)} OFF`, colour: '#fff' } : { text: 'OVER THE PAD · DESCEND', colour: GREEN }
  }
  const words: string[] = []
  if (g.right != null && Math.abs(g.right) > g.fullRight * 0.25) words.push(`${g.right > 0 ? 'LEFT' : 'RIGHT'} ${metresText(g.right)}`)
  if (g.above != null && Math.abs(g.above) > g.fullUp * 0.25) words.push(`${g.above > 0 ? 'DOWN' : 'UP'} ${metresText(g.above)}`)
  return words.length ? { text: words.join(' · '), colour: '#fff' } : { text: 'ON THE PATH', colour: GREEN }
}

function Needles({ g }: { g: Guidance }) {
  const scale = (off: number, full: number) => clamp(-off / full, -1, 1) * SCALE
  const colour = (off: number, full: number) => (g.rough ? GREY : Math.abs(off) > full ? RED : Math.abs(off) > full / 2 ? AMBER : GREEN)
  const dash = g.rough ? '3 3' : undefined
  const dots = [-1, -0.5, 0.5, 1]
  return (
    <>
      {g.right != null && (
        <g className="card-approach-side">
          <rect x={DISC.x - SCALE - 9} y={SIDE_Y - 9} width={SCALE * 2 + 18} height={18} rx={9} fill="#04080d" fillOpacity={0.75} />
          {dots.map((d) => <circle key={d} cx={DISC.x + d * SCALE} cy={SIDE_Y} r={2.6} fill="none" stroke="#dfe6ec" strokeWidth={1.2} />)}
          <path d={`M${DISC.x} ${SIDE_Y - 7}v14`} stroke="#fff" strokeWidth={1.6} />
          {/* The mark is the path, so fly towards it. */}
          <path d="M0 -8L7 0L0 8L-7 0Z" transform={`translate(${DISC.x + scale(g.right, g.fullRight)} ${SIDE_Y})`} fill={colour(g.right, g.fullRight)} fillOpacity={g.rough ? 0.25 : 1} stroke={g.rough ? AMBER : '#04141a'} strokeDasharray={dash} strokeWidth={1.4} />
        </g>
      )}
      {g.above != null && (
        <g className="card-approach-height">
          <rect x={HEIGHT_X - 9} y={DISC.y - SCALE - 9} width={18} height={SCALE * 2 + 18} rx={9} fill="#04080d" fillOpacity={0.75} />
          {dots.map((d) => <circle key={d} cx={HEIGHT_X} cy={DISC.y + d * SCALE} r={2.6} fill="none" stroke="#dfe6ec" strokeWidth={1.2} />)}
          <path d={`M${HEIGHT_X - 7} ${DISC.y}h14`} stroke="#fff" strokeWidth={1.6} />
          <path d="M0 -8L7 0L0 8L-7 0Z" transform={`translate(${HEIGHT_X} ${DISC.y - scale(g.above, g.fullUp)})`} fill={colour(g.above, g.fullUp)} stroke="#04141a" strokeWidth={1.4} />
        </g>
      )}
    </>
  )
}

/** Gates ahead with the horizon level. The game does not send the ship's pitch or roll, so this is not the view from the cockpit. */
function Gates({ g }: { g: Guidance }) {
  const next = g.ahead[0]
  const seen = g.ahead.filter((p) => p.z > 20)
  const centres = seen.map(onCard)
  const pad = g.pad.z > 20 ? onCard(g.pad) : null
  const line = [...centres, ...(pad ? [pad] : [])]
  const aim = next ? (next.z > 20 ? onCard(next) : null) : pad
  const target = next ?? g.pad
  const lost = !aim || Math.hypot(aim.x - DISC.x, aim.y - DISC.y) > DISC.r - 18
  const angle = aim ? Math.atan2(aim.y - DISC.y, aim.x - DISC.x) : target.x === 0 && target.z <= 20 ? Math.PI / 2 : Math.atan2(target.z > 20 ? -target.y : 0, target.x)
  return (
    <>
      <path d={`M${DISC.x - DISC.r} ${DISC.y}h${DISC.r * 2}`} stroke="#5d7486" strokeOpacity={0.8} strokeWidth={1.2} />
      {line.length > 1 && <path d={`M${line.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`} fill="none" stroke={GREEN} strokeOpacity={0.45} strokeWidth={1.6} strokeDasharray="3 5" />}
      {/* The furthest first, so that nearer ones are on top. */}
      {seen.map((p, i) => ({ p, i, at: centres[i] })).reverse().map(({ p, i, at }) => {
        const w = Math.max(5, (p.w / p.z) * ZOOM), h = Math.max(4, (p.h / p.z) * ZOOM)
        const first = p === next
        return (
          <g key={p.n} className="card-approach-gate" opacity={first ? 1 : Math.max(0.35, 0.8 - i * 0.12)}>
            <rect x={at.x - w} y={at.y - h} width={w * 2} height={h * 2} rx={2} fill="none" stroke={first ? GREEN : '#9fd8ff'} strokeWidth={first ? 3 : 1.6} />
            {first && !lost && <text x={clamp(at.x, DISC.x - 110, DISC.x + 100)} y={clamp(at.y - h - 6, DISC.y - 66, DISC.y + 80)} textAnchor="middle" fontSize={13} fontWeight={700} fill={GREEN}>{p.n}</text>}
          </g>
        )
      })}
      {pad && <path d="M-7 0L0 -4L7 0L0 4Z" transform={`translate(${pad.x} ${pad.y})`} fill={CYAN} stroke="#04141a" />}
      {lost && <path className="card-approach-arrow" d="M0 -12L10 8L0 3L-10 8Z" fill={GREEN} stroke="#04141a" strokeWidth={1.6}
        transform={`translate(${DISC.x + Math.cos(angle) * (DISC.r - 18)} ${DISC.y + Math.sin(angle) * (DISC.r - 18)}) rotate(${(angle * 180) / Math.PI + 90})`} />}
      <path d={`M${DISC.x - 16} ${DISC.y}h10M${DISC.x + 6} ${DISC.y}h10M${DISC.x} ${DISC.y - 5}v10`} stroke="#fff" strokeWidth={2} />
    </>
  )
}

/** Straight down over the pad, with the way the ship faces at the top. */
function Pad({ g }: { g: Guidance }) {
  const off = Math.hypot(g.pad.x, g.pad.z)
  const reach = [25, 50, 100, 200, 400].find((r) => off < r * 0.9) ?? 800
  const unit = 95 / reach
  return (
    <>
      {[0.5, 1].map((k) => <circle key={k} cx={DISC.x} cy={DISC.y} r={95 * k} fill="none" stroke="#5d7486" strokeOpacity={0.8} />)}
      <text x={DISC.x + 70} y={DISC.y + 76} fontSize={11} fill={GREY}>{reach} m</text>
      <g className="card-approach-pad" transform={`translate(${DISC.x + clamp(g.pad.x * unit, -95, 95)} ${DISC.y - clamp(g.pad.z * unit, -95, 95)})`} fill="none" stroke={CYAN}>
        <circle r={13} strokeWidth={2.4} /><path d="M-5 -6v12M5 -6v12M-5 0h10" strokeWidth={2.2} />
      </g>
      <path d={`M${DISC.x} ${DISC.y - 13}L${DISC.x + 9} ${DISC.y + 9}L${DISC.x} ${DISC.y + 4}L${DISC.x - 9} ${DISC.y + 9}Z`} fill="#fff" fillOpacity={0.9} stroke="#04141a" />
    </>
  )
}

/** Takes the place of the globe on the flight card while an approach is flown. */
export function ApproachView({ g, speed }: { g: Guidance; speed?: number | null }) {
  const advice = adviceFor(g)
  const fast = speed != null && speed > g.speed * 1.25 + 5
  const top = g.phase === 'final' ? (g.gate ? `GATE ${g.gate} OF ${g.gates} · ${metresText(g.next)}` : `FINAL · ${metresText(g.next)}`)
    : g.phase === 'join' ? 'APPROACH' : g.phase === 'down' ? 'TOUCHDOWN' : g.phase === 'missed' ? 'MISSED APPROACH' : 'APPROACH'
  const fly = [g.heading == null ? null : `HDG ${heading(g.heading)}`, g.phase === 'landed' || g.phase === 'missed' ? null : `${Math.round(g.speed)} m/s`].filter(Boolean).join(' · ')
  return (
    <g className="card-approach" clipPath="url(#disc)">
      <circle cx={DISC.x} cy={DISC.y} r={DISC.r} fill="#050b12" />
      {g.phase === 'down' ? <Pad g={g} /> : g.phase !== 'landed' && g.phase !== 'missed' && <Gates g={g} />}
      <Needles g={g} />
      <g textAnchor="middle" fontWeight={600} stroke="#04080d" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
        <text x={DISC.x} y={DISC.y - 128} fontSize={13} letterSpacing={0.6} fill={GREY}>{top}</text>
        <text x={DISC.x} y={DISC.y - 107} fontSize={Math.min(17, 215 / (advice.text.length * 0.62))} fill={advice.colour}>{advice.text}</text>
        <text x={DISC.x} y={DISC.y - 86} fontSize={15} fill={fast ? AMBER : '#fff'}>{fly}</text>
        <text x={DISC.x} y={SIDE_Y + 24} fontSize={12.5} fill="#dbe4ec">
          {g.phase === 'landed' ? '' : `${metresText(g.toGo)} TO GO`}{g.height != null && g.phase !== 'landed' ? ` · ${g.height < 0 ? '−' : ''}${metresText(g.height)} ${g.overGround ? 'AGL' : 'UP'}` : ''}
        </text>
        {g.phase === 'final' && <text x={DISC.x} y={SIDE_Y + 40} fontSize={10.5} fill={g.clear != null && g.clear < 30 ? AMBER : GREY}>{g.clear != null ? `CLEARANCE ${g.clear} m` : 'TERRAIN UNKNOWN'}</text>}
      </g>
    </g>
  )
}
