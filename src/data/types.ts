export type BodyKind =
  | 'star'
  | 'planet'
  | 'moon'
  | 'station'
  | 'poi'
  | 'lagrange'
  | 'orbital-marker'
  | 'qt'
  | 'jumppoint'

/** Community metadata from starmap.space (all optional). */
export type PoiMeta = {
  type?: string
  subtype?: string
  faction?: string
  description?: string
  nextQt?: string
  nextPoi?: string
  missions?: string
  npcs?: string
  defenses?: string
  entries?: string
  landingPads?: number
  vehiclePads?: number
  terminals?: number
  medBay?: boolean
  armistice?: boolean
  noFly?: boolean
  trespass?: boolean
  atmosphere?: boolean
  tempMin?: number
  tempMax?: number
  loot?: string
  updated?: string
}

export type MapPlace = {
  id: string
  name: string
  kind: BodyKind | string
  /** Drawn as an irregular rock. It still behaves like a planet for navigation. */
  shape?: 'asteroid'
  parentId?: string
  containerId?: string
  containerName?: string
  position: [number, number, number]
  visualRadius: number
  radiusKm?: number
  omRadiusKm?: number
  /** Hours per sidereal rotation (Valalol "Rotation Speed"). */
  rotationSpeedHours?: number
  /** Rotation state at 2020-01-01T00:00Z, degrees. */
  rotationAdjustDeg?: number
  color: string
  emissive?: string
  atmosphere?: string
  /** How much the air hides the ground from orbit, 0 to 1, in the atmosphere's colour. */
  haze?: number
  /** How high thin air glows over the edge, as a share of the radius. It fades out upwards. Others get an even ring. */
  glow?: number
  texture?: string
  qtMarker?: boolean
  description?: string
  tags?: string[]
  localKm?: [number, number, number]
  /** starmap.space POI Type, e.g. "Cave", "Onyx Facility", "Comm Array". */
  poiType?: string
  meta?: PoiMeta
  /** Sent in by a player and approved. */
  fromPlayers?: true
  /** Jump points: system id on the far side of the gate (when mapped). */
  linkSystem?: string
}

/** System-scale ring of asteroid segments (Nyx Glaciem ring, Keeger belt). */
export type SystemBelt = { name: string; radiusGm: number }

export type StantonDump = {
  meta: {
    system: string
    systemId?: string
    belts?: SystemBelt[]
    source: string
    sourceUrl?: string
    starmapApi?: string
    starmapApiNote?: string
    units: string
    generatedAt: string
    bodyCount: number
    poiCount: number
    qtCount: number
  }
  bodies: MapPlace[]
  pois: MapPlace[]
}
