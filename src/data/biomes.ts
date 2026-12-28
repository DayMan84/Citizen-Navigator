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
} as const
export type BiomeId = keyof typeof BIOMES
export const BIOME_IDS = Object.keys(BIOMES) as BiomeId[]
export const isBiome = (v: unknown): v is BiomeId => typeof v === 'string' && Object.hasOwn(BIOMES, v)
