import { DISC } from '@/nav/globeView'

/** Fits between the edge of the disc and the height needle of the approach view. */
const HALF = 108, PAD = 6

/**
 * A small box for warnings while an approach is on the flight card. Its advice, needles and distance must stay in sight,
 * so there are two places: under the advice, and over the side needle. They never touch.
 */
export function CardSlot({ at, colour, title, lines = [], className }: { at: 'top' | 'bottom'; colour: string; title: string; lines?: string[]; className?: string }) {
  const height = 23 + lines.length * 15
  const top = at === 'top' ? DISC.y - 80 : DISC.y + 93 - height
  const fit = (text: string, size: number) => (text.length * size * 0.56 > HALF * 2 - PAD * 2 ? { textLength: HALF * 2 - PAD * 2, lengthAdjust: 'spacingAndGlyphs' as const } : {})
  return (
    <g className={className} textAnchor="middle" fontWeight={600}>
      <rect x={DISC.x - HALF} y={top} width={HALF * 2} height={height} rx={6} fill="#0a0f15" fillOpacity={0.94} stroke={colour} strokeWidth={1.6} />
      <text x={DISC.x} y={top + 16} fontSize={13} fontWeight={700} fill={colour} {...fit(title, 13)}>{title}</text>
      {lines.map((line, i) => <text key={i} x={DISC.x} y={top + 31 + i * 15} fontSize={12} fill="#fff" {...fit(line, 12)}>{line}</text>)}
    </g>
  )
}
