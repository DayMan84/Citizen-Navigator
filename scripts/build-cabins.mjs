/**
 * Builds public/data/cabins.json: the room each ship has for passengers and cargo, from the Star Citizen Wiki's public
 * API. Run `npm run data:cabins` after a new game version. The game's telemetry gives neither seats nor cargo space.
 */
import fs from 'node:fs'
import path from 'node:path'

/** The service sometimes answers 404 for a page that is there a moment later. */
async function get(url, tries = 4) {
  const res = await fetch(url, { headers: { accept: 'application/json' } })
  if (res.ok) return res.json()
  if (tries <= 1) throw new Error(`${url}: ${res.status}`)
  await new Promise((done) => setTimeout(done, 3000))
  return get(url, tries - 1)
}

/** Seats in the troop bays, which the service leaves out. From the ships' own descriptions. */
const TROOP_SEATS = { AEGS_Vanguard_Hoplite: 8, ANVL_Valkyrie: 20, DRAK_Cutlass_Steel: 18, ESPR_Prowler: 16 }
/** Listed as carrying its cargo outside, though its holds are closed. */
const CLOSED = /^DRAK_Caterpillar/

const list = []
for (let page = 1, last = 1; page <= last; page++) {
  const json = await get(`https://api.star-citizen.wiki/api/v2/vehicles?page%5Bsize%5D=100&page%5Bnumber%5D=${page}`)
  list.push(...json.data)
  last = json.meta?.last_page ?? 1
}
const cabins = list.filter((v) => v.is_spaceship).map((v) => {
  // Grids on the outside of the hull hold boxes, never people.
  const outside = (v.cargo_grids ?? []).filter((g) => g.external && !CLOSED.test(v.class_name)).reduce((sum, g) => sum + (g.scu ?? g.capacity ?? 0), 0)
  const scu = Math.max(0, Math.round((v.cargo_capacity ?? 0) - outside))
  const seats = v.seating?.jump_seats || TROOP_SEATS[v.class_name]
  return { id: v.class_name, name: v.name, crew: Math.max(1, v.crew?.max ?? 1), ...(seats ? { seats } : {}), ...(scu ? { scu } : {}) }
}).sort((a, b) => a.id.localeCompare(b.id))
const file = path.resolve(import.meta.dirname, '../public/data/cabins.json')
fs.writeFileSync(file, JSON.stringify({ source: 'Star Citizen Wiki API (api.star-citizen.wiki)', cabins }).replaceAll('},{', '},\n{') + '\n')
console.log(`${cabins.length} ships, ${cabins.filter((c) => c.seats).length} with passenger seats, ${cabins.filter((c) => c.scu).length} with cargo space`)
