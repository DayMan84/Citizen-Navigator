/**
 * Builds public/data/cabins.json: the room each ship has for passengers and cargo, from the Star Citizen Wiki's public
 * API, and the list of them in the README. Run `npm run data:cabins` after a new game version. The game's telemetry gives neither seats nor cargo space.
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

/** Seats in the troop and passenger bays, which the service leaves out. From the ships' own descriptions. */
const BAY_SEATS = { AEGS_Vanguard_Hoplite: 8, ANVL_Valkyrie: 20, ARGO_MPUV_Transport: 8, DRAK_Cutlass_Steel: 18, ESPR_Prowler: 16 }
/** Listed as carrying their cargo outside, though their own descriptions speak of a hold or a cargo bay. */
const CLOSED = /^(ANVL_Asgard|DRAK_Caterpillar|DRAK_Ironclad|ESPR_Prowler_Utility|RSI_Constellation_Mk5_Centaurus)/
/** Three entries for one ship, all with the same name. */
const NAMES = { RSI_Galaxy_TEMP_Cargo: 'Galaxy (cargo module)', RSI_Galaxy_TEMP_Medical: 'Galaxy (medical module)' }
/** Beds that people are strapped into, and their sheets, are seats to the game, and the service counts them as crew. */
const BED = /_Bed_(Lower|Upper|Rear)|Seat_Bed|bedding/i
const bedsIn = (ports) => (ports ?? []).reduce((sum, p) => sum + (p.type === 'Seat' && BED.test(p.equipped_item?.class_name ?? p.class_name ?? '') ? 1 : 0) + bedsIn(p.ports), 0)

const list = []
for (let page = 1, last = 1; page <= last; page++) {
  const json = await get(`https://api.star-citizen.wiki/api/v2/vehicles?page%5Bsize%5D=100&page%5Bnumber%5D=${page}`)
  list.push(...json.data)
  last = json.meta?.last_page ?? 1
}
const beds = new Map(), crewed = list.filter((v) => v.is_spaceship && (v.crew?.max ?? 1) > 1)
await Promise.all([1, 2, 3, 4].map(async () => {
  for (let v; (v = crewed.pop());) beds.set(v.class_name, bedsIn((await get(`https://api.star-citizen.wiki/api/vehicles/${v.uuid}`)).data.ports))
}))
const cabins = list.filter((v) => v.is_spaceship).map((v) => {
  // Grids on the outside of the hull hold boxes, never people.
  const outside = (v.cargo_grids ?? []).filter((g) => g.external && !CLOSED.test(v.class_name)).reduce((sum, g) => sum + (g.scu ?? g.capacity ?? 0), 0)
  const scu = Math.max(0, Math.round((v.cargo_capacity ?? 0) - outside))
  const seats = v.seating?.jump_seats || BAY_SEATS[v.class_name]
  return { id: v.class_name, name: NAMES[v.class_name] ?? v.name, crew: Math.max(1, (v.crew?.max ?? 1) - (beds.get(v.class_name) ?? 0)), ...(seats ? { seats } : {}), ...(scu ? { scu } : {}) }
}).sort((a, b) => a.id.localeCompare(b.id))
const file = path.resolve(import.meta.dirname, '../public/data/cabins.json')
fs.writeFileSync(file, JSON.stringify({ source: 'Star Citizen Wiki API (api.star-citizen.wiki)', cabins }).replaceAll('},{', '},\n{') + '\n')
console.log(`${cabins.length} ships, ${cabins.filter((c) => c.seats).length} with passenger seats, ${cabins.filter((c) => c.scu).length} with cargo space`)

// The list in the README. A Captain's 200 is the most anyone can carry.
const MOST = 200, SCU_EACH = 4
const MAKERS = { AEGS: 'Aegis', ANVL: 'Anvil', ARGO: 'Argo', BANU: 'Banu', CNOU: 'Consolidated Outland', CRUS: 'Crusader', DRAK: 'Drake', ESPR: 'Esperia', GAMA: 'Gatac', GLSN: "Grey's Market", KRIG: 'Kruger', MISC: 'MISC', MRAI: 'Mirai', ORIG: 'Origin', RSI: 'RSI', VNCL: 'Vanduul', XIAN: 'Aopoa', XNAA: 'Aopoa' }
/** Liveries and special editions carry as many as the ship they are based on. */
const SPECIAL = /Wikelo|PYAM|Edition|Alliance|CitizenCon|Pirate|Carrack Expedition/
const byMaker = new Map()
for (const c of cabins) {
  const fits = Math.min(MOST, (c.seats ?? 0) + c.crew - 1 + Math.ceil((c.scu ?? 0) / SCU_EACH)), prefix = c.id.split('_')[0]
  if (!fits || SPECIAL.test(c.name)) continue
  const maker = MAKERS[prefix] ?? prefix
  byMaker.set(maker, (byMaker.get(maker) ?? new Map()).set(c.name.replace(/^MISC /, ''), fits))
}
const rows = [...byMaker].sort().map(([maker, ships]) => `| ${maker} | ${[...ships].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([name, n]) => `${name} **${n}**`).join(' · ')} |`)
const readme = path.resolve(import.meta.dirname, '../README.md'), text = fs.readFileSync(readme, 'utf8'), eol = text.includes('\r\n') ? '\r\n' : '\n'
fs.writeFileSync(readme, text.replace(/(<!-- ship list -->)[^]*(<!-- end of ship list -->)/, (_, a, b) => [a, '', '| Maker | Ships and the most passengers they carry |', '| --- | --- |', ...rows, '', b].join(eol)))
