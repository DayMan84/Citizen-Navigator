import { BIOMES, BIOME_IDS, type BiomeId } from '@/data/biomes'
import { toneOf } from '@/data/worldTones'

/**
 * The ground that each biome is made of. Everything is worked out from the place on the world, so there are no
 * pictures to load, it is sharp at every zoom, and it is the same for every player. Nothing here is game art.
 *
 * `low` and `high` are the colours of hollows and crests where a world has no colours of its own (see worldTones.ts), `relief` is how rough it is, and `bare` how easily steep
 * ground shows rock through it. `shore` is how much sand it gets along water.
 */
type Look = 'water' | 'trees' | 'grass' | 'dunes' | 'rock' | 'snow' | 'ice' | 'lava' | 'swamp'
const LOOKS: Look[] = ['water', 'trees', 'grass', 'dunes', 'rock', 'snow', 'ice', 'lava', 'swamp']
type Material = { look: Look; low: string; high: string; relief: number; bare: number; shore: number }
const m = (look: Look, low: string, high: string, relief: number, bare = 0, shore = 0): Material => ({ look, low, high, relief, bare, shore })
const MATERIALS: Record<BiomeId, Material> = {
  water: m('water', '#1c4a68', '#2b6480', 0.05), brine: m('water', '#235a63', '#4d9a96', 0.05),
  acid: m('water', '#5f7a20', '#b4cf52', 0.08), oil: m('water', '#14181f', '#3d4550', 0.04),
  swamp: m('swamp', '#1c3b3a', '#5a7a4a', 0.35, 0.2, 0.2),
  forest: m('trees', '#1d3320', '#5b7440', 0.8, 0.8, 1), jungle: m('trees', '#0c2c1c', '#2f6a3a', 0.95, 0.6, 1), alien: m('trees', '#4d2f5e', '#b583b8', 0.8, 0.7, 0.8),
  grass: m('grass', '#54703a', '#9a9c5a', 0.4, 0.9, 1), moss: m('grass', '#3c5c30', '#86a050', 0.4, 0.7, 0.5), savanna: m('grass', '#7d7a40', '#c6b872', 0.42, 0.8, 1),
  scrub: m('grass', '#5e5a36', '#ad9a62', 0.6, 0.9, 1), tundra: m('grass', '#6f8388', '#b4c0be', 0.5, 0.9, 0.3),
  desert: m('dunes', '#8f6238', '#e3bf8a', 0.72, 0.6, 1), dunes: m('dunes', '#c08c4c', '#f6d598', 0.9, 0.1, 1),
  rock: m('rock', '#4e4a46', '#a39a8c', 1), regolith: m('rock', '#6d6963', '#c0bbb0', 0.6), basalt: m('rock', '#1f1e25', '#5b5763', 1), ash: m('rock', '#443f48', '#8f8791', 0.5),
  iron: m('rock', '#6e2e20', '#cf7a54', 0.85), sulfur: m('rock', '#8a7420', '#ece07a', 0.6), crystal: m('rock', '#256e68', '#a8f0e2', 1.1),
  snow: m('snow', '#c3d3e2', '#ffffff', 0.4, 1), frost: m('snow', '#9fb4c8', '#eaf2f8', 0.5, 0.8), salt: m('ice', '#b3a88c', '#f3ecd8', 0.2),
  ice: m('ice', '#5fa9c8', '#d4f2fb', 0.4, 0.4), methane: m('ice', '#4f6ea3', '#aac4e6', 0.4, 0.3),
  lavaFlow: m('lava', '#1b1213', '#ff9a3c', 0.9),
  trash: m('rock', '#322c40', '#7d7288', 0.9), mined: m('rock', '#6b5540', '#c2a684', 1), tainted: m('rock', '#1a2522', '#5d6f62', 0.4, 0, 0.3),
}
const srgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const vec3 = (v: number[]) => `vec3(${v.map((n) => n.toFixed(4)).join()})`
const less = (a: string, b: string) => srgb(a).map((v, i) => v - srgb(b)[i])
const all = (kind: string, of: (m: Material) => string) => `${kind}[${BIOME_IDS.length}](${BIOME_IDS.map((id) => of(MATERIALS[id])).join()})`
/**
 * The colours of every kind of ground on a world, for uTones: the colour itself, and what makes its hollows and its crests.
 * The last three are bare rock, sand, and the sea of the world's map, which is black where that is not known. The map's own shades lie close together, so they are spread a little.
 */
export function tonesOf(bodyId?: string | null) {
  const out = BIOME_IDS.flatMap((id) => {
    const tone = toneOf(bodyId, id), { low, high, look } = MATERIALS[id]
    // Water is nearly one colour, and any change of it shows next to the water of the map. Only its shallows are lighter.
    if (tone && look === 'water') return [1, 0, 0.05].flatMap((k) => srgb(tone[1]).map((v) => v * k))
    return tone ? [...srgb(tone[1]), ...less(tone[2], tone[1]).map((v) => v * 2), ...less(tone[3], tone[1]).map((v) => v * 2)] : [...srgb(BIOMES[id].color), ...less(low, BIOMES[id].color), ...less(high, BIOMES[id].color)]
  })
  const rock = toneOf(bodyId, 'rock'), sand = toneOf(bodyId, 'dunes') ?? toneOf(bodyId, 'desert') ?? rock, sea = toneOf(bodyId, 'water')
  return [...out, ...(rock ? srgb(rock[1]).map((v) => v * 0.88) : [0.4, 0.37, 0.34]), ...(sand ? srgb(sand[1]) : [0.8, 0.71, 0.53]), ...(sea ? srgb(sea[1]) : [0, 0, 0])]
}
export const PLACE_OF_WATER = BIOME_IDS.indexOf('water')
export const isLiquid = (id: BiomeId | null) => id !== null && MATERIALS[id].look === 'water'

/**
 * How each kind of ground follows terrain. Water runs off anything higher than where it was painted, trees stop at a
 * ridge, and snow stays up high. `way` is 1 for what stays low, -1 for what stays high and 0 for what does not mind.
 * It always holds for `free` metres, and gives way somewhere in the `more` metres after that. `over` is how many metres
 * count as one brush for the width of a shore.
 */
export type Settle = { way: number; free: number; more: number; over: number }
const SETTLES: Record<Look, Settle> = {
  water: { way: 1, free: 10, more: 900, over: 900 }, swamp: { way: 1, free: 40, more: 800, over: 900 }, lava: { way: 1, free: 30, more: 500, over: 900 }, ice: { way: 1, free: 100, more: 500, over: 1000 },
  dunes: { way: 1, free: 150, more: 400, over: 1000 }, trees: { way: 1, free: 500, more: 700, over: 1500 }, grass: { way: 1, free: 700, more: 900, over: 1500 },
  snow: { way: -1, free: 300, more: 600, over: 1500 }, rock: { way: 0, free: 0, more: 0, over: 1 },
}
export const settleOf = (id: BiomeId | null) => (id === null ? SETTLES.rock : SETTLES[MATERIALS[id].look])

/** Needs NOISE_GLSL, and uBumps of SURVEY_GLSL. */
export const GROUND_GLSL = /* glsl */ `
/** From tonesOf. */
uniform vec3 uTones[${BIOME_IDS.length * 3 + 3}];
/** The green and blue that shallows add. A sea that is not blue only gets lighter. */
float groundTeal() { return uTones[${BIOME_IDS.length * 3 + 2}].g > 0.0 ? 0.2 : 1.0; }
/**
 * How much a colour of the map looks like its sea, in light. Untouched water is known by its colour only: either it is
 * blue, or it has the hue of this world's sea and is about as bright.
 */
float groundSea(vec3 bare) {
  float sea = smoothstep(2.0, 3.5, bare.b / (bare.r + 0.004)) * smoothstep(1.0, 1.25, bare.b / (bare.g + 0.002));
  vec3 own = uTones[${BIOME_IDS.length * 3 + 2}];
  if (own.g <= 0.0) return sea;
  vec3 c = pow(max(bare, 0.0), vec3(1.0 / 2.2));
  float sum = c.r + c.g + c.b, ownSum = own.r + own.g + own.b, ratio = sum / ownSum;
  float same = 1.0 - smoothstep(0.016, 0.03, length(c / max(sum, 1e-3) - own / ownSum));
  return max(sea, same * smoothstep(0.55, 0.7, ratio) * (1.0 - smoothstep(1.35, 1.6, ratio)));
}
const int GROUND_LOOKS[${BIOME_IDS.length}] = ${all('int', (m) => String(LOOKS.indexOf(m.look)))};
const vec3 GROUND_WAYS[${BIOME_IDS.length}] = ${all('vec3', (m) => vec3([m.relief, m.bare, m.shore]))};
const mat3 GROUND_TURN = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
/**
 * Bumps of every size that can be seen from here, from most of the view down to a pixel: their slope and height.
 * \`fold\` turns round bumps into ridges and gullies. A higher \`fine\` makes the small ones stronger.
 */
vec4 groundBumps(vec3 dir, float footprint, float fold, float fine) {
  vec4 sum = vec4(0.0);
  float total = 0.0, cells = 9.0;
  mat3 turn = GROUND_TURN;
  for (int i = 0; i < 17; i++) {
    float size = footprint * cells;
    float show = (1.0 - smoothstep(0.17, 0.45, size)) * smoothstep(0.0012, 0.005, size);
    if (size > 0.45) break;
    if (show > 0.0) {
      vec4 n = noiseSlope(turn * dir * cells + float(i) * 17.3);
      float weight = pow(size * 300.0, fine - 0.55) * show, a = n.x - 0.5;
      vec3 g = n.yzw * turn;
      sum += vec4(mix(g, -clamp(a * 9.0, -1.0, 1.0) * g * 1.8, fold), mix(a * 2.0, 0.8 - abs(a) * 5.0, fold)) * weight;
      total += weight * weight;
      dir += g * (0.12 / cells) * show;
    }
    turn = turn * GROUND_TURN;
    cells *= 2.07;
  }
  return sum / max(sqrt(total) * 1.15, 1e-4);
}
/** Crests across the wind, with a gentle and a steep side. Two sizes fade into each other as the view changes. */
vec4 groundDunes(vec3 dir, float footprint) {
  const vec3 wind = vec3(0.78, 0.34, 0.52);
  float level = log2(clamp(0.02 / footprint, 40.0, 60000.0)), low = floor(level);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 2; i++) {
    float cells = exp2(low + float(i));
    float phase = dot(dir, wind) * cells * 1.3 + noiseSlope(dir * cells * 0.31).x * 5.0 + noiseSlope(dir * cells * 1.1 + 7.0).x * 0.9;
    float x = fract(phase), up = smoothstep(0.0, 0.7, x) * (1.0 - smoothstep(0.7, 1.0, x));
    float lean = x < 0.7 ? 0.5 : -1.25;
    float tall = 0.35 + noiseSlope(dir * cells * 0.17 + 3.0).x;
    sum += vec4(wind * lean * smoothstep(0.0, 0.12, x) * (1.0 - smoothstep(0.93, 1.0, x)), up * 1.6 - 0.7) * tall * (i == 0 ? 1.0 - level + low : level - low);
  }
  return sum;
}
/** Distance to the nearest of a set of scattered points, and to the edge between two of them. */
vec2 groundCells(vec3 p) {
  vec3 base = floor(p - 0.5);
  float a = 9.0, b = 9.0;
  for (int i = 0; i < 8; i++) {
    vec3 c = base + vec3(i & 1, (i >> 1) & 1, i >> 2);
    ivec3 k = ivec3(c);
    vec3 d = p - c - 0.2 - 0.6 * vec3(cellValue(k), cellValue(k + 91), cellValue(k + 173));
    float far = length(d);
    if (far < a) { b = a; a = far; } else b = min(b, far);
  }
  return vec2(a, b - a);
}
struct Ground { vec3 color; vec3 slope; float shore; float liquid; float glow; };
/**
 * \`steep\` is the slope of the player's own terrain, \`wet\` how close water is: 0 far on land, 0.5 on the shore, 1 out at sea.
 * \`which\` is the kind of ground, counted from 0. \`pigment\` is its colour here, mixed with the ground it fades into, and \`by\` how far its hue and light are moved. \`stone\` is the bumps
 * of bare rock here. Colours come out linear. The bumps are worked out in as few calls as can be, as each one is
 * written out in full by the compiler of some graphics cards.
 */
Ground groundMade(int which, vec3 pigment, vec2 by, vec3 dir, float footprint, float worldM, float steep, float wet, vec4 stone) {
  int look = GROUND_LOOKS[which];
  vec3 low = uTones[which * 3 + 1], high = uTones[which * 3 + 2], way = GROUND_WAYS[which];
  // Water does not fade into land. Where other ground fades into its neighbour, its own light and dark fade as well.
  if (look == ${LOOKS.indexOf('water')}) pigment = uTones[which * 3];
  else {
    float own = 1.0 - 0.85 * smoothstep(0.03, 0.25, length(pigment - uTones[which * 3]));
    low *= own;
    high *= own;
  }
  vec3 rocky = uTones[${BIOME_IDS.length * 3}], sandy = uTones[${BIOME_IDS.length * 3 + 1}];
  Ground g = Ground(pigment, vec3(0.0), way.z, 0.0, 0.0);
  // Fold and fineness of the lie of the land, and of what grows or lies on it.
  vec4 how = vec4(0.4, 0.05, 0.0, 0.58);
  if (look == ${LOOKS.indexOf('water')}) how = vec4(0.0, 0.2, 0.0, 0.0);
  else if (look == ${LOOKS.indexOf('rock')} || look == ${LOOKS.indexOf('lava')}) how.x = 1.0;
  else if (look == ${LOOKS.indexOf('snow')}) how = vec4(0.8, -0.15, 0.0, 0.2);
  else if (look == ${LOOKS.indexOf('ice')}) how.xy = vec2(0.2, -0.1);
  vec4 land = groundBumps(dir, footprint, how.x, how.y), leaf = vec4(0.0);
  if (how.w > 0.0 && how.x < 1.0 && look != ${LOOKS.indexOf('dunes')} && look != ${LOOKS.indexOf('ice')}) leaf = groundBumps(dir + 0.37, footprint, how.z, how.w);
  // Seen from high up, the light and dark of the ground itself would hide the light and dark of the terrain.
  float calm = 0.75 * smoothstep(0.03, 0.28, steep) * smoothstep(40.0, 300.0, footprint * worldM);
  float h = 0.0;
  if (look == ${LOOKS.indexOf('water')}) {
    g.liquid = 1.0;
    vec4 n = land;
    // Deep water is dark. The bottom shows in the shallows.
    float deep = smoothstep(0.5, 0.97, wet);
    vec3 c = pigment + low * deep + (high * 1.5 + vec3(0.05, 0.13, 0.09) * groundTeal()) * (1.0 - deep) * (1.0 - deep) + n.w * 0.02;
    c = mix(c, vec3(0.86, 0.9, 0.88), 0.5 * (1.0 - smoothstep(0.5, 0.56, wet + n.w * 0.04)) * step(0.02, wet));
    g.color = c;
    g.slope = n.xyz * way.x;
  } else if (look == ${LOOKS.indexOf('dunes')}) {
    vec4 n = groundDunes(dir, footprint), rough = land;
    float dune = smoothstep(0.1, 0.8, way.x + rough.w * 0.35);
    h = mix(rough.w, n.w, dune) * 0.8;
    g.slope = (n.xyz * dune * 1.1 + rough.xyz * (1.1 - dune)) * way.x;
  } else if (look == ${LOOKS.indexOf('trees')}) {
    h = land.w * 0.45 + leaf.w * 0.95 - 0.12;
    g.slope = land.xyz * way.x * 0.7 + leaf.xyz * way.x * 0.55;
    // Single crowns, about 12 m apart.
    float crown = worldM / 12.0, close = 1.0 - smoothstep(0.12, 0.4, footprint * crown);
    if (close > 0.0) {
      vec2 c = groundCells(dir * crown);
      h = mix(h, 0.55 - c.x * 1.7 + leaf.w * 0.3, close * 0.85);
    }
    // Clearings, and fewer trees along the edge of high or open ground.
    float open = smoothstep(0.42, 0.62, land.w + leaf.w * 0.35);
    g.color = mix(pigment, pigment + high * 1.1 + vec3(0.05, 0.03, 0.0), open * 0.7 * (1.0 - calm));
    h *= 1.0 - open * 0.5;
  } else if (look == ${LOOKS.indexOf('grass')}) {
    h = land.w * 0.7 + leaf.w * 0.3;
    g.slope = land.xyz * way.x + leaf.xyz * way.x * 0.25;
    // Bushes gather in the hollows.
    float bush = smoothstep(0.3, 1.0, leaf.w - land.w * 0.5) * way.x * 1.2;
    g.color = mix(pigment, (pigment + low) * 0.62, clamp(bush, 0.0, 0.6));
  } else if (look == ${LOOKS.indexOf('rock')}) {
    h = land.w * 0.9;
    g.slope = land.xyz * way.x * 1.5;
  } else if (look == ${LOOKS.indexOf('snow')}) {
    h = land.w * 0.5 + leaf.w * 0.35;
    g.slope = land.xyz * way.x * 1.5 + leaf.xyz * way.x * 0.3;
    steep += max(0.0, length(land.xyz) * 0.38 - 0.1) * uBumps;
  } else if (look == ${LOOKS.indexOf('ice')}) {
    float cells = exp2(floor(log2(clamp(0.02 / footprint, 40.0, 60000.0))));
    float crack = 1.0 - smoothstep(0.0, 0.09, groundCells(dir * cells + land.xyz * 0.5).y);
    h = land.w * 0.7 - crack * 0.9;
    g.slope = land.xyz * way.x;
  } else if (look == ${LOOKS.indexOf('lava')}) {
    float hot = smoothstep(0.25, 0.75, land.w);
    g.color = mix(pigment + low, pigment + high * 0.7 * hot, hot);
    g.slope = land.xyz * way.x * (1.0 - hot);
    g.glow = hot;
  } else {
    // Pools and channels between the reeds.
    float pool = smoothstep(0.02, 0.12, -land.w - leaf.w * 0.2);
    h = leaf.w * 0.8 * (1.0 - pool);
    g.color = mix(pigment + high * 0.35, pigment * 0.45, pool);
    g.slope = (land.xyz * 0.6 + leaf.xyz * 0.5) * way.x * (1.0 - pool);
  }
  h *= 1.0 - calm;
  if (g.glow == 0.0 && g.liquid == 0.0) g.color += h > 0.0 ? high * min(h, 1.2) : low * min(-h, 1.4);
  g.color = surveyVaried(clamp(g.color, 0.0, 1.0), by);
  if (way.y > 0.0) {
    // Snow, soil and trees don't hold on steep ground.
    float bare = smoothstep(0.42, 0.74, steep + stone.w * 0.08) * way.y;
    g.color = mix(g.color, rocky * (1.0 + 0.45 * stone.w), bare);
    g.slope = mix(g.slope, stone.xyz * 1.4, bare);
  }
  if (way.z > 0.0) {
    // Sand first, then darker wet sand at the water's edge.
    float sand = smoothstep(0.27, 0.36, wet + h * 0.02) * way.z;
    g.color = mix(g.color, mix(sandy, sandy * 0.68, smoothstep(0.42, 0.5, wet)), sand);
    g.slope *= 1.0 - 0.8 * sand;
  }
  g.color = pow(g.color, vec3(2.2));
  return g;
}
`
