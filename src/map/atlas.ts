import { biomeGrid, nearLand, type SurfaceFile } from './surfaceLayers'
import { fbm3 } from './lushWorld'
import { SurveyRaster, varied, type Stroke } from '../nav/survey'
import { BIOME_IDS, BIOMES } from '../data/biomes'

export type AtlasInput = {
  file: SurfaceFile; strokes: Stroke[]; biome: number; height: number
  sites: number[][]; strength?: number
  /** Shade the generated landforms too, and not only the heights that were set. On unless told otherwise. */
  bumps?: boolean
  /** The strokes as layers, when they are painted already. */
  edits?: SurveyRaster | null
}
const clamp = (n: number) => Math.min(1, Math.max(0, n))
const smooth = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t) }
const tint: Record<string, string> = {
  water: '#42677b', forest: '#657663', grass: '#939776', desert: '#c7a887',
  swamp: '#56756b', tundra: '#939c96', snow: '#a6a9aa', rock: '#918b83',
}
const palette = BIOME_IDS.map(id => [1,3,5].map(k => parseInt((tint[id] ?? BIOMES[id].color).slice(k,k+2),16)))

// North up, OM-5 at the centre. The generated landforms are for illustration
// only and never enter the measurement, navigation or shared survey stores.
export function atlas({ file, strokes, biome, height, sites, strength = 1, bumps = true, edits: painted }: AtlasInput, w = 4096) {
  const h = w / 2, n = w * h, size = Math.min(2048, w), rows = size / 2
  const grid = biomeGrid(file.layers, size, rows)
  const local = nearLand(grid, size, rows, 2)
  const shelf = nearLand(grid, size, rows, Math.max(3, Math.round(size / 110)))
  const relief = new Float32Array(n), pixels = new Uint8ClampedArray(n * 4)
  const edits = painted ?? (strokes.length ? new SurveyRaster(file.radiusKm, size) : null)
  if (edits && !painted) for (const stroke of strokes) edits.apply(stroke)
  const snowId = BIOME_IDS.indexOf('snow')
  const pi = Math.PI
  const cos = Array.from({length:w}, (_,i) => Math.cos(2*pi*((i+.5)/w-.5)))
  const sin = Array.from({length:w}, (_,i) => Math.sin(2*pi*((i+.5)/w-.5)))
  const cell = (x: number, y: number) => Math.max(0, Math.min(rows-1, Math.floor(y))) * size + ((Math.floor(x) % size) + size) % size
  // Keep the decorative shoreline from moving inland over surveyed sites.
  const protectedLand = new Float32Array(grid.length)
  for (const [x,y,z] of sites) {
    const u = (.5+Math.atan2(y,x)/(2*pi))*size
    const v = (.5-Math.atan2(z,Math.hypot(x,y))/pi)*rows
    for (let j=Math.floor(v)-5;j<=v+5;j++) for (let i=Math.floor(u)-5;i<=u+5;i++) {
      const q=cell(i,j)
      protectedLand[q]=Math.max(protectedLand[q],smooth((5-Math.hypot(i+.5-u,j+.5-v))/3))
    }
  }
  const mix = (a: number, b: number, t: number) => a + (b-a)*t
  function sample(data: Float32Array | Uint8Array, x: number, y: number, channels=1, channel=0, where=cell) {
    const fx = x-Math.floor(x), fy = y-Math.floor(y)
    const at = (u: number,v: number) => data[where(u,v)*channels+channel]
    return mix(mix(at(x,y),at(x+1,y),fx),mix(at(x,y+1),at(x+1,y+1),fx),fy)
  }
  // The player's edits, which can have a finer grid.
  const wide = edits?.width ?? size, finer = wide/size
  const spot = (x: number, y: number) => Math.max(0, Math.min(wide/2-1, Math.floor(y))) * wide + ((Math.floor(x) % wide) + wide) % wide
  const edited = (data: Float32Array | Uint8Array, u: number, v: number, channels=1, channel=0) => sample(data, u*finer-.5, (rows-v)*finer-.5, channels, channel, spot)
  for (let j=0;j<h;j++) {
    const lat = pi*(.5-(j+.5)/h), y = Math.sin(lat), ring = Math.cos(lat)
    for (let i=0;i<w;i++) {
      const x = cos[i]*ring, z = sin[i]*ring, p = j*w+i
      const u = (i+.5)*size/w, v = (j+.5)*size/w
      const a = fbm3(x*11+13,y*11,z*11,5)-.5
      const b = fbm3(x*13,y*13+37,z*13,5)-.5
      const grain = fbm3(x*210,y*210,z*210,3)-.5
      const jitter = fbm3(x*62,y*62,z*62+7,3)-.5
      const dx = (a*32+grain*3+jitter*9)*size/2048, dy = (b*32+grain*3-jitter*6)*size/2048
      const sx = u+dx, sy = v+dy
      const proximity = sample(shelf,sx-.5,sy-.5)
      const coast = .77*sample(local,sx-.5,sy-.5) + .23*proximity
      const land = Math.max(sample(protectedLand,u-.5,v-.5), smooth((coast + grain*.42 - .35)/.3))
      const edge = smooth(proximity*1.7)
      const offset = edits && height ? height*edited(edits.metres,u,v) : 0
      const alpha = edits ? edited(edits.rgba,u,v,4,3)/255 * biome : 0
      const k = p*4
      pixels[k+3]=255
      if (land === 0) {
        relief[p] = offset
        const depth = smooth(proximity*1.95)
        pixels[k] = 63 + depth*61 + a*8
        pixels[k+1] = 97 + depth*69 + a*11
        pixels[k+2] = 119 + depth*57 + a*14
      } else {
        // Warp broad ranges, then nest progressively smaller ridges inside them.
        const xx = x+a*.066, yy = y+b*.075, zz = z+(a-b)*.047
        const continent = fbm3(xx*4+3,yy*4,zz*4,4)
        const belt = smooth((continent-.27)*2.65)
        let amplitude = 1, weight = 1, ridge = 0, f = 14
        for (let oct=0;oct<6;oct++) {
          const r = 1-Math.abs(2*fbm3(xx*f+oct*17,yy*f+oct*9,zz*f+oct*7,1)-1)
          const signal = r*r*weight
          ridge += amplitude*signal
          weight = clamp(signal*1.65)
          f *= 2.09
          amplitude *= .55
        }
        const rise = land * edge * (150 + continent*780 + (420+2050*belt)*ridge + grain*170)
        relief[p] = (bumps ? rise * (1 - (edits && height ? height*edited(edits.worn,u,v)/255 : 0)) : 0) + offset
        const spread = size/245 * (1.3+grain)
        const id = grid[cell(sx,sy)] || 5
        const one = palette[grid[cell(sx-spread,sy-spread)] || id]
        const two = palette[grid[cell(sx+spread,sy-spread)] || id]
        const three = palette[grid[cell(sx-spread,sy+spread)] || id]
        const four = palette[grid[cell(sx+spread,sy+spread)] || id]
        const stone = smooth((rise+offset-1350)/2400)*.78
        const glacial = id === snowId ? 1 : 0
        const snow = smooth((rise+offset+Math.abs(y)*2200+grain*1200+glacial*1200-5310)/1240)
        const light = 1+grain*.16+a*.12
        for(let c=0;c<3;c++) {
          const base = (one[c]+two[c]+three[c]+four[c]+palette[id][c]*2)/6
          const ground = mix(mix(base,154-c*3,stone),232+c*6,snow)*light
          pixels[k+c] = mix(143+c*22,ground,land)
        }
      }
      if (edits && alpha) {
        const at = (data: Uint8Array, channels: number, c: number) => edited(data, u, v, channels, c)/255
        const whole = alpha/biome
        let paint = [0,1,2].map(c => at(edits.rgba,4,c)/whole)
        const some = at(edits.shift,4,3)
        if (some) paint = varied(paint, at(edits.shift,4,0)*2/some-1, at(edits.shift,4,1)*2/some-1)
        for(let c=0;c<3;c++) pixels[k+c] = pixels[k+c]*(1-alpha)+paint[c]*255*alpha
      }
    }
  }
  // Derive the light from the elevation field, independent of surface colour.
  const metres = 2*pi*file.radiusKm*1000/w
  for (let j=0;j<h;j++) {
    const ring = Math.max(.18,Math.sin(pi*(j+.5)/h))
    for (let i=0;i<w;i++) {
      const p=j*w+i
      const east=(relief[j*w+(i+1)%w]-relief[j*w+(i+w-1)%w])/(2*metres*ring)
      const north=(relief[j ? p-w : p]-relief[j<h-1 ? p+w : p])/(2*metres)
      const slope = Math.hypot(east,north)
      const shade = 1+strength*((east*.88-north*.64)*2.4/(1+3*slope)-.13*smooth(slope))
      for (let c=0;c<3;c++) pixels[p*4+c] *= shade
    }
  }
  return pixels
}
