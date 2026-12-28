import type { BiomeId } from '@/data/biomes'
import type { HeightMode } from '@/nav/survey'

/**
 * What the survey tools offer first on each world. These are only suggestions: every biome and brush works everywhere.
 *
 * They follow what the Star Citizen Wiki (starcitizen.tools) and the Alpha 5.0 patch notes say about the ground, and
 * the kind of world in this app's own data. `sure` tells how much of that there is, and `why` says it to the player.
 */

/** A brush ready for one kind of land. Heights and widths are starting points to paint with, not measurements. */
type Landform = { label: string; mode: HeightMode; /** Height of a stroke, or the level to bring the ground to. */ metres: number; /** Brush radius as a share of the world's radius. */ size: number; blend: number }
export const LANDFORMS = {
  mountains: { label: 'Mountains', mode: 'ridge', metres: 2000, size: 0.03, blend: 1 },
  hills: { label: 'Hills', mode: 'raise', metres: 200, size: 0.02, blend: 1 },
  dunes: { label: 'Dunes', mode: 'ridge', metres: 60, size: 0.004, blend: 1 },
  mesa: { label: 'Mesa', mode: 'level', metres: 400, size: 0.008, blend: 0.2 },
  volcano: { label: 'Volcano', mode: 'raise', metres: 1500, size: 0.015, blend: 1 },
  crater: { label: 'Crater', mode: 'crater', metres: 600, size: 0.02, blend: 1 },
  canyon: { label: 'Canyon', mode: 'lower', metres: 800, size: 0.005, blend: 0.4 },
  valley: { label: 'River valley', mode: 'lower', metres: 120, size: 0.006, blend: 1 },
  basin: { label: 'Sea or lake bed', mode: 'lower', metres: 300, size: 0.04, blend: 0.6 },
  islands: { label: 'Islands', mode: 'raise', metres: 100, size: 0.005, blend: 0.7 },
  spires: { label: 'Rock spires', mode: 'raise', metres: 80, size: 0.0005, blend: 0.6 },
  plain: { label: 'Flat ground', mode: 'flatten', metres: 0, size: 0.04, blend: 0.65 },
  worn: { label: 'Worn ground', mode: 'erode', metres: 200, size: 0.02, blend: 1 },
} as const satisfies Record<string, Landform>
export type LandformId = keyof typeof LANDFORMS

export type WorldGround = {
  biomes: BiomeId[]; land: LandformId[]
  /** `yes` when a source describes the ground, `part` when it only says some of it, `no` when nothing does. */
  sure: 'yes' | 'part' | 'no'
  why: string
}

/** By the ids in public/data/systems. */
export const WORLD_GROUND: Record<string, WorldGround> = {
  // Stanton
  hurston: { sure: 'part', biomes: ['savanna', 'scrub', 'desert', 'rock', 'water', 'oil'], land: ['hills', 'plain', 'basin', 'canyon'], why: 'Rocky land and oceans, with savanna ruined by mining and pollution. The shape of the land is not described.' },
  aberdeen: { sure: 'part', biomes: ['sulfur', 'scrub', 'desert', 'rock'], land: ['hills', 'worn', 'plain'], why: 'Dead grassland under yellow sulfur haze. The shape of the land is not described.' },
  arial: { sure: 'no', biomes: ['rock', 'desert', 'regolith'], land: ['hills', 'crater', 'worn'], why: 'Only known to be hot and rocky.' },
  magda: { sure: 'no', biomes: ['rock', 'regolith', 'desert'], land: ['hills', 'crater', 'worn'], why: 'Only known to be rocky.' },
  ita: { sure: 'no', biomes: ['rock', 'regolith', 'desert'], land: ['hills', 'crater', 'worn'], why: 'Only known to be rocky.' },
  crusader: { sure: 'yes', biomes: [], land: [], why: 'A gas giant, with no ground to paint.' },
  cellin: { sure: 'yes', biomes: ['ash', 'basalt', 'rock', 'sulfur'], land: ['volcano', 'crater', 'hills'], why: 'Over a hundred dormant volcanoes, geysers and corrosive gas.' },
  daymar: { sure: 'part', biomes: ['desert', 'dunes', 'rock'], land: ['dunes', 'hills', 'plain'], why: 'A desert moon with dust storms. The shape of the land is not described.' },
  yela: { sure: 'part', biomes: ['ice', 'snow', 'frost', 'rock'], land: ['plain', 'hills', 'crater'], why: 'A crust of water ice. The shape of the land is not described.' },
  arccorp: { sure: 'yes', biomes: ['rock', 'basalt'], land: ['plain'], why: 'Nearly all of it is built over, with little natural ground left.' },
  lyria: { sure: 'yes', biomes: ['ice', 'snow', 'frost', 'rock'], land: ['volcano', 'crater', 'hills'], why: 'Dirty ice with active ice volcanoes and geysers.' },
  wala: { sure: 'part', biomes: ['rock', 'regolith', 'crystal'], land: ['hills', 'spires', 'worn'], why: 'Barren, with outcrops of crystals. The rest of the land is not described.' },
  microtech: { sure: 'yes', biomes: ['snow', 'ice', 'tundra', 'forest', 'grass', 'rock', 'water'], land: ['mountains', 'plain', 'valley', 'basin'], why: 'Mountains and ice sheets, with greener tundra in warmer places and little open water.' },
  calliope: { sure: 'part', biomes: ['snow', 'frost', 'ice', 'rock'], land: ['mountains', 'hills', 'plain'], why: 'An icy, windy moon. The shape of the land is not described.' },
  clio: { sure: 'yes', biomes: ['water', 'snow', 'ice', 'rock'], land: ['mountains', 'valley', 'basin'], why: 'Oceans with icebergs, and snowy mountains and valleys down to the coast.' },
  euterpe: { sure: 'yes', biomes: ['ice', 'snow', 'frost', 'rock', 'basalt'], land: ['plain', 'islands', 'spires'], why: 'Frozen oceans with clusters of islands and chimney-like rocks.' },
  // Pyro
  'pyro-i': { sure: 'part', biomes: ['basalt', 'ash', 'rock'], land: ['hills', 'worn', 'canyon'], why: 'Charred black rock. The shape of the land is not described.' },
  monox: { sure: 'part', biomes: ['desert', 'dunes', 'rock', 'iron'], land: ['dunes', 'mesa', 'canyon'], why: 'Home of the sandworms, with places named after mesas and dry land. The ground itself is not described.' },
  bloom: { sure: 'part', biomes: ['snow', 'ice', 'tundra', 'water', 'rock'], land: ['mountains', 'valley', 'basin'], why: 'Frozen land, with salt water where it is milder. The shape of the land is not described.' },
  'pyro-iv': { sure: 'part', biomes: ['rock', 'moss', 'scrub', 'grass'], land: ['crater', 'mountains', 'basin'], why: 'A giant crater ringed by mountains and bays. Low grass, moss and heather come from one guide only.' },
  'pyro-v': { sure: 'yes', biomes: [], land: [], why: 'A gas giant, with no ground to paint.' },
  ignis: { sure: 'part', biomes: ['rock', 'desert', 'regolith'], land: ['canyon', 'valley', 'worn'], why: 'Dry, with deep canyons and old riverbeds. The kind of ground is not described.' },
  vatra: { sure: 'part', biomes: ['oil', 'rock', 'frost', 'methane'], land: ['basin', 'hills', 'plain'], why: 'Very cold, with scattered lakes of hydrocarbons. The land around them is not described.' },
  adir: { sure: 'yes', biomes: ['rock', 'regolith', 'basalt'], land: ['crater', 'hills', 'mountains'], why: 'Covered in craters, with rocky hills and a 700 km streak of obsidian. Basalt is the closest to obsidian.' },
  fairo: { sure: 'part', biomes: ['brine', 'water', 'rock'], land: ['basin', 'islands', 'hills'], why: 'A blood-red ocean runs round the equator. The land is not described.' },
  fuego: { sure: 'part', biomes: ['sulfur', 'basalt', 'iron', 'rock'], land: ['hills', 'crater', 'worn'], why: 'Yellow and black from iron sulfides. The shape of the land is not described.' },
  vuur: { sure: 'no', biomes: ['rock', 'basalt', 'regolith'], land: ['hills', 'crater', 'worn'], why: 'Only known to be cold and rich in carbon.' },
  terminus: { sure: 'part', biomes: ['rock', 'frost', 'methane', 'ice'], land: ['hills', 'worn', 'plain'], why: 'Barren and extremely cold, with methane in the air. The shape of the land is not described.' },
  // Nyx
  'nyx-i': { sure: 'yes', biomes: ['forest', 'grass', 'swamp', 'water', 'desert', 'tundra', 'snow', 'rock'], land: ['mountains', 'hills', 'valley', 'basin', 'plain'], why: 'Plains, forests, swamps, beaches, mountains, deserts and a cold north, as in the Alpha 5.0 patch notes.' },
  'nyx-ii': { sure: 'part', biomes: ['rock', 'desert', 'acid', 'sulfur'], land: ['canyon', 'hills', 'worn'], why: 'Twisted land under clouds of acid. Only the game\'s lore describes it.' },
  'nyx-iii': { sure: 'yes', biomes: [], land: [], why: 'An ice giant, with no ground to paint.' },
  delamar: { sure: 'part', biomes: ['rock', 'regolith'], land: ['crater', 'worn', 'hills'], why: 'A large asteroid. Its ground is not described.' },
}
/** For worlds added later. */
const UNKNOWN: WorldGround = { sure: 'no', biomes: ['rock', 'regolith'], land: ['hills', 'crater', 'worn'], why: 'Nothing is known about this ground yet.' }
export const groundOf = (bodyId: string): WorldGround => WORLD_GROUND[bodyId] ?? UNKNOWN
