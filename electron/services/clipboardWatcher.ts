import { clipboard } from 'electron'

export type ParsedPosition = {
  x: number
  y: number
  z: number
  raw: string
  at: number
}

// Matches: Coordinates: x:12850457093 y:0 z:0  (meters, system-relative)
const COORD_RE =
  /Coordinates:\s*x:([-\d.]+)\s*y:([-\d.]+)\s*z:([-\d.]+)/i

export function parseShowLocation(text: string): ParsedPosition | null {
  const match = COORD_RE.exec(text)
  if (!match) return null
  return {
    x: Number(match[1]),
    y: Number(match[2]),
    z: Number(match[3]),
    raw: match[0],
    at: Date.now(),
  }
}

export class ClipboardWatcher {
  private timer: NodeJS.Timeout | null = null
  private lastText = ''
  private onPosition: ((pos: ParsedPosition) => void) | null = null

  start(onPosition: (pos: ParsedPosition) => void) {
    this.onPosition = onPosition
    this.stop()
    this.timer = setInterval(() => this.tick(), 400)
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private tick() {
    try {
      const text = clipboard.readText()
      if (!text || text === this.lastText) return
      this.lastText = text
      const parsed = parseShowLocation(text)
      if (parsed) this.onPosition?.(parsed)
    } catch {
      // Clipboard can throw briefly when contested; ignore.
    }
  }
}
