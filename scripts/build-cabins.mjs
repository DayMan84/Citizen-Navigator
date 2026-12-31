/**
 * Builds public/data/cabins.json: how many passengers fit in each ship, and the list of them in the README. Run
 * `npm run data:cabins` after a new game version. The sizes come from the Star Citizen Wiki's public API, as the game's
 * telemetry gives none. People get floor to stand and walk on, however high the hold is, and are not stacked like cargo.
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

/** Square metres for one person with a seat and bags, and for the way to the door. They give the numbers John named. */
const M2_EACH = 4.25, WAY_M2 = 5, WAY_SHARE = 0.2
/** Armour, weapons and machines take up part of the hold. */
const WORKING = 0.75

/**
 * Real seats, which the service leaves out: troop and passenger bays from the ships' own descriptions and, from John,
 * the lounge of the 600i Touring and the bar of the 890 Jump. Only the largest room counts: the same people use the bar, the atrium and the dining room.
 */
const SEATS = { AEGS_Vanguard_Hoplite: 8, ANVL_Valkyrie: 20, ARGO_MPUV_Transport: 8, DRAK_Cutlass_Steel: 18, ESPR_Prowler: 16, ORIG_600i_Touring: 17, ORIG_890Jump: 56 }
/**
 * Our estimates, where the hold says little: big ships with other uses for their floor, yachts and medical ships with
 * rooms outside the hold, and warships. The 600i has no lounge: two scanning seats, and five people in the hold. The
 * Phoenix has three passenger seats, from John, and room for about five on its lounge benches. John named the range for the Ironclads.
 */
const ESTIMATES = {
  AEGS_Hammerhead: 10, AEGS_Idris: 80, AEGS_Javelin: 80, AEGS_Reclaimer: 15, AEGS_Redeemer: 4, AEGS_Retaliator: 4, AEGS_Tiburon: 10,
  ANVL_Carrack: 40, ANVL_Hornet_F7C_Mk2: 0, ANVL_Liberator: 20, ANVL_Terrapin: 1, ARGO_RAFT: 2,
  CRUS_Starlifter_A2: 25, CRUS_Starlifter_C2: 60, CRUS_Starlifter_M2: 45,
  DRAK_Caterpillar: 30, DRAK_Cutlass_Red: 3, DRAK_Herald: 1, DRAK_Ironclad: 40, DRAK_Ironclad_Assault: 30,
  MISC_Starfarer: 14, MISC_Starlancer_Max: 30,
  ORIG_400i: 8, ORIG_600i: 7,
  RSI_Apollo: 8, RSI_Constellation_Phoenix: 8, RSI_Galaxy: 10, RSI_Galaxy_TEMP_Cargo: 45, RSI_Galaxy_TEMP_Medical: 14,
  RSI_Hermes: 35, RSI_Polaris: 45, RSI_Zeus_ES: 10, VNCL_Mauler: 20,
}
/** Special editions carry the class name of their ship with something added. */
const lookUp = (table, id) => table[Object.keys(table).filter((k) => id === k || id.startsWith(`${k}_`)).sort((a, b) => b.length - a.length)[0]]
/** Listed as carrying their cargo outside, though their own descriptions speak of a hold or a cargo bay. */
const CLOSED = /^(ANVL_Asgard|ESPR_Prowler_Utility|RSI_Constellation_Mk5_Centaurus)/
/** Three entries for one ship, all with the same name. */
const NAMES = { RSI_Galaxy_TEMP_Cargo: 'Galaxy (cargo module)', RSI_Galaxy_TEMP_Medical: 'Galaxy (medical module)' }

function roomFor(v) {
  const seats = SEATS[v.class_name], guess = lookUp(ESTIMATES, v.class_name)
  if (seats) return { room: seats, from: 'seats' }
  if (guess != null) return { room: guess, from: 'estimate' }
  // Racks on the outside of the hull hold boxes, never people.
  const floor = (v.cargo_grids ?? []).filter((g) => !g.external || CLOSED.test(v.class_name)).reduce((sum, g) => sum + g.width * g.length, 0)
  const role = v.role?.en_EN ?? v.role ?? '', career = v.career?.en_EN ?? v.career ?? ''
  const dropship = /dropship/i.test(role)
  const walk = dropship ? 0 : Math.min(WAY_M2, floor * WAY_SHARE)
  const hold = Math.max(floor ? 1 : 0, Math.floor(((floor - walk) / M2_EACH) * (!dropship && /^(combat|industrial)/i.test(career) ? WORKING : 1)))
  // One or two can sit up front. The higher crew number counts beds as seats, the lower one sometimes seats that are not there.
  const spare = Math.max(0, Math.min(2, Math.min(v.crew?.min ?? 1, v.crew?.max ?? 1) - 1))
  return hold >= spare && hold ? { room: hold, from: 'floor' } : { room: spare, from: 'crew' }
}

const list = []
for (let page = 1, last = 1; page <= last; page++) {
  const json = await get(`https://api.star-citizen.wiki/api/v2/vehicles?page%5Bsize%5D=100&page%5Bnumber%5D=${page}`)
  list.push(...json.data)
  last = json.meta?.last_page ?? 1
}
const cabins = list.filter((v) => v.is_spaceship).map((v) => ({ id: v.class_name, name: NAMES[v.class_name] ?? v.name, ...roomFor(v) })).sort((a, b) => a.id.localeCompare(b.id))
const file = path.resolve(import.meta.dirname, '../public/data/cabins.json')
fs.writeFileSync(file, JSON.stringify({ source: 'Star Citizen Wiki API (api.star-citizen.wiki)', cabins }).replaceAll('},{', '},\n{') + '\n')
console.log(`${cabins.length} ships, ${cabins.filter((c) => c.room).length} with room for passengers, ${cabins.filter((c) => c.from === 'estimate').length} of them estimated`)

// The list in the README.
const MAKERS = { AEGS: 'Aegis', ANVL: 'Anvil', ARGO: 'Argo', BANU: 'Banu', CNOU: 'Consolidated Outland', CRUS: 'Crusader', DRAK: 'Drake', ESPR: 'Esperia', GAMA: 'Gatac', GLSN: "Grey's Market", KRIG: 'Kruger', MISC: 'MISC', MRAI: 'Mirai', ORIG: 'Origin', RSI: 'RSI', VNCL: 'Vanduul', XIAN: 'Aopoa', XNAA: 'Aopoa' }
/** Liveries and special editions carry as many as the ship they are based on. */
const SPECIAL = /Wikelo|PYAM|Edition|Alliance|CitizenCon|Pirate|Carrack Expedition/
const byMaker = new Map()
for (const c of cabins) {
  if (!c.room || SPECIAL.test(c.name)) continue
  const prefix = c.id.split('_')[0], maker = MAKERS[prefix] ?? prefix
  byMaker.set(maker, (byMaker.get(maker) ?? new Map()).set(c.name.replace(/^MISC /, ''), `**${c.room}**${c.from === 'estimate' ? '\\*' : ''}`))
}
const rows = [...byMaker].sort().map(([maker, ships]) => `| ${maker} | ${[...ships].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map((s) => s.join(' ')).join(' · ')} |`)
const readme = path.resolve(import.meta.dirname, '../README.md'), text = fs.readFileSync(readme, 'utf8'), eol = text.includes('\r\n') ? '\r\n' : '\n'
fs.writeFileSync(readme, text.replace(/(<!-- ship list -->)[^]*(<!-- end of ship list -->)/, (_, a, b) => [a, '', '| Maker | Ships and the most passengers they carry |', '| --- | --- |', ...rows, '', b].join(eol)))
