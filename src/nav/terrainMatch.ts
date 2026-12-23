import { latLonOf } from './frames'
import type { Frame } from '../../electron/services/telemetry'

type Vec = [number, number, number]
type Flight = NonNullable<Frame['flight']>
export type Grid = {
  system: string; body: string; build: string
  north: number; west: number; stepDeg: number; width: number; height: number
  metres: (number | null)[]
}

// North-west sample first. Missing cells must never turn into sea level.
export function parseGrid(g: Grid): Grid {
  if (!g || ![g.system,g.body,g.build].every(s => typeof s === 'string' && s.trim()) ||
    ![g.north,g.west,g.stepDeg].every(Number.isFinite) || g.stepDeg <= 0 ||
    ![g.width,g.height].every(n => Number.isInteger(n) && n >= 2) ||
    g.north > 90 || g.north - (g.height-1)*g.stepDeg < -90 || (g.width-1)*g.stepDeg > 360 ||
    !Array.isArray(g.metres) || g.metres.length !== g.width*g.height ||
    g.metres.some(h => h !== null && !Number.isFinite(h))) throw Error('Invalid elevation grid')
  return g
}

export function heightAt(g: Grid, point: Vec) {
  const { lat, lon } = latLonOf(point)
  const x = (((lon-g.west)%360)+360)%360/g.stepDeg
  const y = (g.north-lat)/g.stepDeg
  if (x < 0 || x >= g.width-1 || y < 0 || y >= g.height-1) return
  const j = Math.floor(y)*g.width + Math.floor(x)
  const a = g.metres[j], b = g.metres[j+1], c = g.metres[j+g.width], d = g.metres[j+g.width+1]
  if (a == null || b == null || c == null || d == null) return
  const u = x%1, v = y%1
  return (a*(1-u)+b*u)*(1-v) + (c*(1-u)+d*u)*v
}

export function groundHeight(i?: Flight) {
  if (i?.altitude == null || !Number.isFinite(i.radar) || i.radar <= 0 || i.radar >= 1e6) return
  return i.altitude - i.radar
}

export type Match = { course: number; local: Vec; residual: number }
// Short, constant-course hypotheses. Check the initial absolute height,
// then score changes relative to it. Reject incomplete search areas and competing paths.
export class TerrainMatch {
  private paths: { course: number; local: Vec; error: number }[] = []
  private samples = 0
  private elapsed = 0
  private travelled = 0
  private low = Infinity
  private high = -Infinity
  private lock?: Match
  private pending = 0
  private radius = 0
  constructor(private grid: Grid, start: Vec, private initial: number) {
    const h = heightAt(grid,start)
    if (h == null || Math.abs(initial-h)>20) return
    this.initial -= h
    this.radius = Math.hypot(...start)
    this.paths = Array.from({length:72},(_,k)=>({course:k*5,local:start,error:0}))
  }
  step(i: Flight, dt: number): Match | undefined {
    const h = groundHeight(i)
    this.elapsed += dt
    if (!this.paths.length || h == null || this.elapsed > 15 || i.landed || dt > 0.5) {
      this.paths = []
      return
    }
    this.pending += Math.sqrt(Math.max(0,i.speed**2-i.climb**2))*dt
    if (this.pending < 10) return this.lock
    this.lock = undefined
    const angle = this.pending/(1000*this.radius)
    this.travelled += this.pending
    this.pending = 0
    this.high = Math.max(this.high,h)
    this.low = Math.min(this.low,h)
    this.samples++
    for (const p of this.paths) {
      const [x,y,z] = p.local.map(v => v/this.radius)
      const xy = Math.hypot(x,y)
      if (xy < 1e-5) { this.paths=[]; return }
      const a = p.course*Math.PI/180
      const n = Math.cos(a)*Math.sin(angle), e = Math.sin(a)*Math.sin(angle), c = Math.cos(angle)
      p.local = [x*c-(z*x*n+y*e)/xy,y*c+(x*e-z*y*n)/xy,z*c+xy*n].map(v=>v*this.radius) as Vec
      const expected = heightAt(this.grid,p.local)
      if (expected == null) { this.paths=[]; return }
      p.error += (expected + this.initial - h)**2
    }
    if (this.samples < 12 || this.travelled < 200 || this.high-this.low < 25) return
    const best = this.paths.reduce((a,b)=>a.error<=b.error?a:b)
    const residual = Math.sqrt(best.error/this.samples)
    if (residual > 8 || this.paths.some(p => {
      const separation = Math.abs((p.course-best.course+540)%360-180)
      return separation >= 20 && Math.sqrt(p.error/this.samples) < residual+10
    })) return
    this.lock = {course:best.course,local:best.local,residual}
    return this.lock
  }
}
