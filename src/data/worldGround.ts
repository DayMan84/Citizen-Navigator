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
  ridges: { label: 'Low ridges', mode: 'ridge', metres: 120, size: 0.004, blend: 1 },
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
  hurston: { sure: 'yes', biomes: ['sulfur', 'iron', 'desert', 'trash', 'mined', 'savanna', 'tainted', 'water', 'dunes', 'rock'], land: ['hills', 'plain', 'basin', 'canyon'], why: 'The developers name six biomes: Acidic, Desert, Trash, Strip Mined, Savannah and Polluted Coast. Which color on the map is Strip Mined, Savannah or Polluted Coast is a guess.' },
  aberdeen: { sure: 'part', biomes: ['scrub', 'sulfur', 'desert', 'rock'], land: ['hills', 'worn', 'plain'], why: 'Dead grassland under yellow sulfur haze. The shape of the land is not described.' },
  arial: { sure: 'yes', biomes: ['rock', 'dunes', 'iron', 'basalt', 'desert', 'sulfur'], land: ['plain', 'hills', 'crater', 'mesa', 'worn'], why: 'Screenshots from the game show olive-brown ground broken up by pale tan sand, and large rust-orange areas that turn light orange and yellow toward the middle. Round rust spots with dark edges lie between them. The land is mostly gentle, with small craters and low plateaus with worn edges.' },
  magda: { sure: 'yes', biomes: ['desert', 'rock', 'dunes', 'frost', 'regolith', 'basalt'], land: ['hills', 'mountains', 'crater', 'ridges', 'plain', 'worn'], why: 'Screenshots from the game show dusty pink ground with darker maroon areas and peach edges, wide fields of dense hills, and regions of blue frost with craters and lone mountains. Dark veins branch through the grey ground between them.' },
  ita: { sure: 'yes', biomes: ['basalt', 'rock', 'regolith', 'desert', 'iron', 'frost'], land: ['crater', 'mountains', 'ridges', 'mesa', 'spires', 'plain'], why: 'Screenshots from the game show dark plains full of craters, lone clusters of steep mountains, low ridges, terraces and rock spires. Dusty red patches have orange edges, and pale streaks branch over the dark ground.' },
  crusader: { sure: 'yes', biomes: [], land: [], why: 'A gas giant, with no ground to paint.' },
  cellin: { sure: 'yes', biomes: ['ash', 'rock', 'regolith', 'basalt', 'sulfur'], land: ['volcano', 'crater', 'hills'], why: 'Over a hundred dormant volcanoes, geysers and corrosive gas.' },
  daymar: { sure: 'part', biomes: ['desert', 'dunes', 'rock', 'salt'], land: ['dunes', 'hills', 'plain'], why: 'A desert moon with dust storms. The shape of the land is not described.' },
  yela: { sure: 'part', biomes: ['snow', 'ice', 'frost', 'rock'], land: ['plain', 'hills', 'crater'], why: 'A crust of water ice. The shape of the land is not described.' },
  arccorp: { sure: 'yes', biomes: ['rock', 'iron', 'basalt'], land: ['plain'], why: 'Nearly all of it is built over, with little natural ground left.' },
  lyria: { sure: 'yes', biomes: ['ice', 'snow', 'frost', 'rock'], land: ['volcano', 'crater', 'hills'], why: 'Dirty ice with active ice volcanoes and geysers.' },
  wala: { sure: 'part', biomes: ['regolith', 'rock', 'ash', 'crystal'], land: ['hills', 'spires', 'worn'], why: 'Barren, with outcrops of crystals. The rest of the land is not described.' },
  microtech: { sure: 'yes', biomes: ['snow', 'frost', 'tundra', 'water', 'rock', 'ice', 'forest', 'grass'], land: ['mountains', 'plain', 'valley', 'basin'], why: 'Mountains and ice sheets, with greener tundra in warmer places and little open water.' },
  calliope: { sure: 'part', biomes: ['rock', 'snow', 'frost', 'regolith'], land: ['mountains', 'hills', 'plain'], why: 'An icy, windy moon. The shape of the land is not described.' },
  clio: { sure: 'yes', biomes: ['water', 'snow', 'rock', 'ice'], land: ['mountains', 'valley', 'basin'], why: 'Oceans with icebergs, and snowy mountains and valleys down to the coast.' },
  euterpe: { sure: 'yes', biomes: ['ice', 'snow', 'rock', 'frost'], land: ['plain', 'islands', 'spires'], why: 'Frozen oceans with clusters of islands and chimney-like rocks.' },
  // Pyro
  'pyro-i': { sure: 'part', biomes: ['rock', 'ash', 'basalt', 'crystal'], land: ['hills', 'worn', 'canyon'], why: 'Charred black rock. The shape of the land is not described.' },
  monox: { sure: 'part', biomes: ['iron', 'desert', 'rock', 'dunes'], land: ['dunes', 'mesa', 'canyon'], why: 'Home of the sandworms, with places named after mesas and dry land. The ground itself is not described.' },
  bloom: { sure: 'part', biomes: ['rock', 'snow', 'savanna', 'scrub', 'water', 'ice', 'tundra'], land: ['mountains', 'valley', 'basin'], why: 'Frozen land, with salt water where it is milder. The shape of the land is not described.' },
  'pyro-iv': { sure: 'part', biomes: ['water', 'iron', 'scrub', 'rock', 'regolith', 'moss', 'grass'], land: ['crater', 'mountains', 'basin'], why: 'A giant crater ringed by mountains and bays. Low grass, moss and heather come from one guide only.' },
  'pyro-v': { sure: 'yes', biomes: [], land: [], why: 'A gas giant, with no ground to paint.' },
  ignis: { sure: 'part', biomes: ['rock', 'desert', 'dunes', 'frost'], land: ['canyon', 'valley', 'worn'], why: 'Dry, with deep canyons and old riverbeds. The kind of ground is not described.' },
  vatra: { sure: 'part', biomes: ['rock', 'basalt', 'iron', 'oil'], land: ['basin', 'hills', 'plain'], why: 'Very cold, with scattered lakes of hydrocarbons. The land around them is not described.' },
  adir: { sure: 'yes', biomes: ['regolith', 'ash', 'rock', 'basalt', 'iron'], land: ['crater', 'hills', 'mountains'], why: 'Covered in craters, with rocky hills and a 700 km streak of obsidian. Basalt is the closest to obsidian.' },
  fairo: { sure: 'part', biomes: ['iron', 'rock', 'desert', 'dunes', 'water'], land: ['basin', 'islands', 'hills'], why: 'A blood-red ocean runs round the equator. The land is not described.' },
  fuego: { sure: 'part', biomes: ['sulfur', 'dunes', 'rock', 'basalt', 'iron'], land: ['hills', 'crater', 'worn'], why: 'Yellow and black from iron sulfides. The shape of the land is not described.' },
  vuur: { sure: 'yes', biomes: ['regolith', 'rock', 'desert', 'dunes', 'basalt', 'iron'], land: ['hills', 'crater', 'mountains', 'mesa', 'ridges', 'worn'], why: 'Screenshots from the game show grey-brown soil and dark gravel, with a long winding streak of orange sand and boulders of dark and rust-colored rock. The land has folded hills, many round shallow craters, cone-shaped peaks and flat-topped mountains.' },
  terminus: { sure: 'part', biomes: ['rock', 'frost', 'ice', 'regolith', 'methane'], land: ['hills', 'worn', 'plain'], why: 'Barren and extremely cold, with methane in the air. The shape of the land is not described.' },
  // Nyx
  'nyx-i': { sure: 'yes', biomes: ['forest', 'grass', 'swamp', 'water', 'desert', 'tundra', 'snow', 'rock'], land: ['mountains', 'hills', 'valley', 'basin', 'plain'], why: 'Plains, forests, swamps, beaches, mountains, deserts and a cold north, as in the Alpha 5.0 patch notes.' },
  'nyx-ii': { sure: 'part', biomes: ['rock', 'desert', 'acid', 'sulfur'], land: ['canyon', 'hills', 'worn'], why: 'Twisted land under clouds of acid. Only the game\'s lore describes it.' },
  'nyx-iii': { sure: 'yes', biomes: [], land: [], why: 'An ice giant, with no ground to paint.' },
  delamar: { sure: 'part', biomes: ['rock', 'regolith'], land: ['crater', 'worn', 'hills'], why: 'A large asteroid. Its ground is not described.' },
}
/** For worlds added later. */
const UNKNOWN: WorldGround = { sure: 'no', biomes: ['rock', 'regolith'], land: ['hills', 'crater', 'worn'], why: 'Nothing is known about this ground yet.' }
export const groundOf = (bodyId: string): WorldGround => WORLD_GROUND[bodyId] ?? UNKNOWN
