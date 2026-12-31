/** What a ship does with its stock quantum drive (scripts/build-ships.mjs). */
export type Ship = {
  id: string
  name: string
  /** Metres a second in a jump. */
  speed: number
  /** How far one full tank goes. */
  rangeGm: number
  spool: number
  /** Seconds lost to speeding up and slowing down. */
  loss?: number
  /** Top speed outside a jump. */
  cruise?: number
}

let loading: Promise<Ship[]> | null = null
export function loadShips() {
  loading ??= fetch('/data/ships.json')
    .then((res) => {
      if (!res.ok) throw new Error(`Ship data: ${res.status}`)
      return res.json() as Promise<{ ships: Ship[] }>
    })
    .then((d) => d.ships)
    .catch((err) => {
      loading = null
      throw err
    })
  return loading
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The ship telemetry names, by its game code or its name with or without the maker in front. */
export function findShip<S extends { id: string; name: string }>(ships: S[], name: string | undefined) {
  // The lists know the 600i Explorer as the plain 600i.
  const n = plain(name ?? '').replace(/600iexplorer$/, '600i')
  if (n.length < 3) return
  return ships.find((s) => plain(s.id) === n || plain(s.name) === n) ??
    // The longest match, so an Avenger Titan Renegade is not taken for an Avenger Titan.
    ships.filter((s) => n.endsWith(plain(s.name)) || n.startsWith(plain(s.id))).sort((a, b) => b.name.length - a.name.length)[0]
}
