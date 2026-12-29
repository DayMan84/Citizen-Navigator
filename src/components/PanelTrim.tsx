import type { Theme } from '@/nav/themes'
import { themedPath } from '@/nav/themes'

/** The theme's decoration, drawn on a panel's outline so it never covers a readout. */
export function PanelTrim({ theme, x = 0, y = 0, width, height, cut, opacity = 1 }: { theme: Theme; x?: number; y?: number; width: number; height: number; cut: number; opacity?: number }) {
  const { trim, accent, shape } = theme
  if (trim === 'none' || opacity <= 0) return null
  const [l, t, r, b] = [x + 1, y + 1, x + width - 1, y + height - 1]
  const line = { fill: 'none', stroke: accent, strokeWidth: 2.6, strokeLinecap: 'square' as const }
  if (trim === 'bar') return <path className="panel-trim" d={`M${l + cut + 4} ${t}H${l + cut + 4 + width * 0.24}`} {...line} opacity={opacity} />
  if (trim === 'ticks') {
    const n = 5, step = Math.min(9, width * 0.02)
    return <path className="panel-trim" d={Array.from({ length: n }, (_, i) => `M${r - cut - 6 - i * step} ${b}l${-step * 0.4} -2.6`).join('')} {...line} strokeWidth={1.8} opacity={opacity} />
  }
  if (trim === 'double') return <path className="panel-trim" d={themedPath(shape, { x: x + 3.5, y: y + 3.5, width: width - 7, height: height - 7, cut: Math.max(cut - 2, 3) })} fill="none" stroke={accent} strokeOpacity={0.45} strokeWidth={0.9} opacity={opacity} />
  // Brackets along the straight part of each side, just past the corner.
  const c = shape === 'square' ? 3 : cut, a = Math.min(16, height * 0.16)
  return <path className="panel-trim" d={`M${l + c + a} ${t}H${l + c}M${l} ${t + c}V${t + c + a}M${r - c - a} ${b}H${r - c}M${r} ${b - c}V${b - c - a}`} {...line} opacity={opacity} />
}
