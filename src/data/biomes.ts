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
  trash: { label: 'Trash', color: '#544a63' },
  mined: { label: 'Strip mined', color: '#9a7f62' },
  tainted: { label: 'Polluted coast', color: '#34443f' },
} as const
export type BiomeId = keyof typeof BIOMES
export const BIOME_IDS = Object.keys(BIOMES) as BiomeId[]
export const isBiome = (v: unknown): v is BiomeId => typeof v === 'string' && Object.hasOwn(BIOMES, v)

export const BIOME_GROUPS: Record<string, BiomeId[]> = {
  'Rock and dust': ['rock', 'regolith', 'desert', 'dunes', 'iron', 'salt'],
  'Volcanic and mineral': ['basalt', 'ash', 'lavaFlow', 'sulfur', 'crystal'],
  'Frozen': ['tundra', 'snow', 'ice', 'frost', 'methane'],
  'Liquids and wetlands': ['water', 'swamp', 'brine', 'acid', 'oil'],
  'Industrial': ['trash', 'mined', 'tainted'],
  'Vegetation': ['forest', 'grass', 'jungle', 'moss', 'savanna', 'scrub', 'alien'],
}
