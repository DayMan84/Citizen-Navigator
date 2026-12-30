import type { ReactNode } from 'react'

/** Our own drawing of a fasten seatbelt sign: two dotted straps, an open buckle, and an arrow that closes it. */
const DOT = 3.7
/** Rows of dots along a strap that rises from its loose end to the metal. */
const strap = (x: number, dir: 1 | -1) => Array.from({ length: 15 * 7 }, (_, n): [number, number] => {
  const i = Math.floor(n / 7), t = i / 14
  return [x + dir * i * DOT, 16.5 + (n % 7) * DOT - t * t * (3 - 2 * t) * 9]
})
export const STRAP_DOTS = [...strap(3, 1), ...strap(207, -1)]
const STRAPS = STRAP_DOTS.map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h0`).join('')

export const BELT_BOX = { width: 210, height: 44 }
export const beltColours = (on: boolean) => ({ belt: on ? '#ffd92e' : '#6d7a86', arrow: on ? '#ff3b30' : '#56616c' })

/** The solid pieces, each with its middle, so the round card can bend the sign. */
export const METAL: { id: string; x: number; draw: (belt: string, arrow: string) => ReactNode }[] = [
  { id: 'buckle', x: 76, draw: (belt) => (
    <>
      <rect x={61} y={4} width={30} height={30} rx={5} fill="none" stroke={belt} strokeWidth={3.4} />
      <rect x={69.5} y={12.5} width={13} height={13} rx={1.5} fill={belt} />
    </>
  ) },
  { id: 'arrow', x: 108, draw: (_, arrow) => <path d="M97 19l11-10.500v6.500h12v8h-12v6.500z" fill={arrow} stroke={arrow} strokeWidth={2.4} strokeLinejoin="round" /> },
  { id: 'tongue', x: 138, draw: (belt) => <path d="M145 8.5h4.5v21H145l-3.500-4.500h-11.500a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3h11.500z" fill="none" stroke={belt} strokeWidth={3.4} strokeLinejoin="round" /> },
]

export function BeltSign({ on, width, height }: { on: boolean; width?: number; height?: number }) {
  const { belt, arrow } = beltColours(on)
  return (
    <svg viewBox={`0 0 ${BELT_BOX.width} ${BELT_BOX.height}`} width={width} height={height} aria-hidden>
      <path d={STRAPS} stroke={belt} strokeWidth={2.6} strokeLinecap="round" />
      {METAL.map(({ id, draw }) => <g key={id}>{draw(belt, arrow)}</g>)}
    </svg>
  )
}
