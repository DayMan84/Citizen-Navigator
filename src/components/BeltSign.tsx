/** Our own drawing of a fasten seatbelt sign: two dotted straps, an open buckle, and an arrow that closes it. */
const DOT = 3.7
/** Rows of dots along a strap that rises from its loose end to the metal. */
function strap(x: number, dir: 1 | -1) {
  let d = ''
  for (let i = 0; i < 15; i++) {
    const t = i / 14, lift = t * t * (3 - 2 * t) * 9
    for (let row = 0; row < 7; row++) d += `M${(x + dir * i * DOT).toFixed(1)} ${(16.5 + row * DOT - lift).toFixed(1)}h0`
  }
  return d
}
const STRAPS = strap(3, 1) + strap(207, -1)

export const BELT_BOX = { width: 210, height: 44 }

export function BeltSign({ on, width, height }: { on: boolean; width?: number; height?: number }) {
  const belt = on ? '#ffd92e' : '#6d7a86', arrow = on ? '#ff3b30' : '#56616c'
  return (
    <svg viewBox={`0 0 ${BELT_BOX.width} ${BELT_BOX.height}`} width={width} height={height} aria-hidden>
      <path d={STRAPS} stroke={belt} strokeWidth={2.6} strokeLinecap="round" />
      <g fill="none" stroke={belt} strokeWidth={3.4} strokeLinejoin="round">
        <rect x={61} y={4} width={30} height={30} rx={5} />
        <path d="M145 8.5h4.5v21H145l-3.5-4.5h-11.5a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3h11.5z" />
      </g>
      <rect x={69.5} y={12.5} width={13} height={13} rx={1.5} fill={belt} />
      <path d="M97 19l11-10.500v6.500h12v8h-12v6.500z" fill={arrow} stroke={arrow} strokeWidth={2.4} strokeLinejoin="round" />
    </svg>
  )
}
