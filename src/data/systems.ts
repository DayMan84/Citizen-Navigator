export type SystemId = 'stanton' | 'pyro' | 'nyx'

export type GalaxyNode = {
  id: string
  name: string
  /** Galaxy-view position (abstract units, roughly the in-game starmap layout). */
  x: number
  y: number
  color: string
  /** Has map data in this overlay. */
  playable: boolean
  tagline?: string
  faction?: string
}

export const SYSTEM_IDS: SystemId[] = ['stanton', 'pyro', 'nyx']

export const GALAXY_NODES: GalaxyNode[] = [
  { id: 'stanton', name: 'Stanton', x: 0, y: 0, color: '#ffb347', playable: true, tagline: 'Corporate system', faction: 'UEE · Corporate-owned' },
  { id: 'pyro', name: 'Pyro', x: -150, y: 95, color: '#ff6a2a', playable: true, tagline: 'Lawless frontier', faction: 'Unclaimed' },
  { id: 'nyx', name: 'Nyx', x: -300, y: 20, color: '#c8a0ff', playable: true, tagline: 'Glaciem ring · Levski', faction: 'Unclaimed · People’s Alliance' },
  { id: 'terra', name: 'Terra', x: 165, y: -70, color: '#7ec8ff', playable: false, tagline: 'Not yet in game' },
  { id: 'magnus', name: 'Magnus', x: 95, y: 130, color: '#9ab0c8', playable: false, tagline: 'Not yet in game' },
  { id: 'castra', name: 'Castra', x: -390, y: -95, color: '#9ab0c8', playable: false, tagline: 'Not yet in game' },
]

/** Jump lanes with a jump-point body in the map data. */
export const GALAXY_LANES: [string, string][] = [
  ['stanton', 'pyro'],
  ['pyro', 'nyx'],
  ['stanton', 'terra'],
  ['stanton', 'nyx'],
]

export function systemName(id: string) {
  return GALAXY_NODES.find((n) => n.id === id)?.name ?? id
}

export function isSystemId(id: string | undefined | null): id is SystemId {
  return Boolean(id) && (SYSTEM_IDS as string[]).includes(id as string)
}
