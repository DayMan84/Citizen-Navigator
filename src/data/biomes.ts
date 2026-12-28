/** Kinds of ground a survey can paint. The ids are shared with the surface files in public/data/surface. */
export const BIOMES = {
  water: { label: 'Water', color: '#1d4a63' },
  swamp: { label: 'Swamp', color: '#2f6b57' },
  forest: { label: 'Forest', color: '#3c5a34' },
  grass: { label: 'Grassland', color: '#74894a' },
  desert: { label: 'Desert', color: '#b98d5a' },
  rock: { label: 'Rock', color: '#7d776f' },
  tundra: { label: 'Tundra', color: '#8fa5ad' },
  snow: { label: 'Snow', color: '#eef2f4' },
  // Append new IDs so existing raster indices remain stable.
  regolith: { label: 'Regolith', color: '#99958d' },
  basalt: { label: 'Basalt', color: '#383640' },
  ash: { label: 'Volcanic ash', color: '#68616b' },
  lavaFlow: { label: 'Lava flow', color: '#e65121' },
  iron: { label: 'Iron dust', color: '#a64e35' },
  sulfur: { label: 'Sulfur', color: '#c4aa32' },
  salt: { label: 'Salt flats', color: '#d6cdb1' },
  dunes: { label: 'Dunes', color: '#e8ba73' },
  ice: { label: 'Glacial ice', color: '#93d4eb' },
  frost: { label: 'Frost', color: '#c9d8e6' },
  methane: { label: 'Methane ice', color: '#7696c5' },
  brine: { label: 'Brine', color: '#367d84' },
  acid: { label: 'Acid lakes', color: '#8cab37' },
  oil: { label: 'Tar pits', color: '#272d36' },
  jungle: { label: 'Jungle', color: '#174a32' },
  moss: { label: 'Moss', color: '#597e40' },
  savanna: { label: 'Savanna', color: '#a5a155' },
  scrub: { label: 'Scrubland', color: '#897c48' },
  alien: { label: 'Violet flora', color: '#885595' },
  crystal: { label: 'Crystals', color: '#54bcae' },
} as const
export type BiomeId = keyof typeof BIOMES
export const BIOME_IDS = Object.keys(BIOMES) as BiomeId[]
export const isBiome = (v: unknown): v is BiomeId => typeof v === 'string' && Object.hasOwn(BIOMES, v)

export const BIOME_GROUPS: Record<string, BiomeId[]> = {
  'Rock and dust': ['rock', 'regolith', 'desert', 'dunes', 'iron', 'salt'],
  'Volcanic and mineral': ['basalt', 'ash', 'lavaFlow', 'sulfur', 'crystal'],
  'Frozen': ['tundra', 'snow', 'ice', 'frost', 'methane'],
  'Liquids and wetlands': ['water', 'swamp', 'brine', 'acid', 'oil'],
  'Vegetation': ['forest', 'grass', 'jungle', 'moss', 'savanna', 'scrub', 'alien'],
}

// Editor suggestions only. Never restrict the pigments a survey can store.
const worlds: Record<string, BiomeId[]> = {
  microTech: ['snow', 'ice', 'tundra', 'forest', 'grass', 'water', 'rock'],
  Hurston: ['savanna', 'scrub', 'desert', 'oil', 'swamp', 'water', 'rock'],
  ArcCorp: ['basalt', 'rock', 'iron', 'ash', 'oil'],
  Crusader: ['frost', 'ash', 'sulfur', 'brine'],
  Daymar: ['dunes', 'desert', 'rock', 'salt', 'regolith'],
  Aberdeen: ['sulfur', 'ash', 'acid', 'basalt', 'desert'],
  Arial: ['iron', 'desert', 'sulfur', 'basalt'],
  Magda: ['crystal', 'rock', 'iron', 'regolith'],
  Ita: ['rock', 'iron', 'regolith', 'basalt'],
  Wala: ['crystal', 'regolith', 'rock', 'basalt'],
  Cellin: ['ash', 'basalt', 'rock', 'regolith'],
  Clio: ['brine', 'ice', 'frost', 'snow', 'rock'],
  Yela: ['ice', 'regolith', 'snow', 'rock', 'frost'],
  Lyria: ['snow', 'ice', 'crystal', 'rock'],
  Calliope: ['frost', 'rock', 'methane', 'ice'],
  Euterpe: ['ice', 'snow', 'frost', 'brine'],
  Bloom: ['grass', 'alien', 'scrub', 'forest', 'moss', 'water'],
  Monox: ['desert', 'iron', 'dunes', 'scrub', 'rock'],
  Terminus: ['water', 'swamp', 'grass', 'scrub', 'rock'],
  'Pyro I': ['lavaFlow', 'ash', 'basalt', 'sulfur', 'iron'],
  'Pyro IV': ['desert', 'rock', 'ash', 'iron'],
  'Nyx I': ['iron', 'basalt', 'rock', 'crystal'],
  'Nyx II': ['acid', 'sulfur', 'basalt', 'ash'],
  'Nyx III': ['methane', 'ice', 'frost', 'rock'],
  Delamar: ['regolith', 'rock', 'iron', 'basalt'],
}
export function suggestedBiomes(name: string): BiomeId[] {
  return worlds[name] ?? (['Ignis', 'Vatra', 'Fuego', 'Vuur'].includes(name)
    ? ['basalt', 'ash', 'rock', 'sulfur', 'lavaFlow'] : ['rock', 'regolith', 'basalt', 'ice', 'iron'])
}
