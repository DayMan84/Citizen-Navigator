/**
 * Builds public/data/cabins.json: how many passengers fit in each ship, and the list of them in the README. Run
 * `npm run data:cabins` after a new game version. The names and sizes come from the Star Citizen Wiki's public API. The
 * seats are written down here: the game's data names few of them, and none of the couches in a lounge.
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

/**
 * Seats for passengers, as John wants them counted: real seats, those in a lounge too, and never the crew's, a bed or the
 * floor of the hold. Seats in different rooms do not add up, as the same people use them. From the ships' own
 * descriptions, the Wiki's pages and the seats in the game's data (the Phoenix and the Prowlers), and from John: the
 * Centaurus, the 600i Touring and the bar of the 890 Jump.
 */
const SEATS = {
  AEGS_Vanguard_Hoplite: 8, ANVL_C8_Pisces: 2, ANVL_C8X_Pisces: 2, ANVL_Liberator: 16, ANVL_Valkyrie: 20, ARGO_MPUV_Transport: 8,
  CRUS_Starlifter_M2: 12, DRAK_Command_Module: 10, DRAK_Cutlass_Steel: 18, DRAK_Ironclad_Assault: 24, ESPR_Prowler: 16, ESPR_Prowler_Utility: 3,
  MISC_Starlancer_TAC: 8, ORIG_600i_Touring: 17, ORIG_890Jump: 56, RSI_Constellation_Mk5_Centaurus: 5, RSI_Constellation_Phoenix: 6,
}
/**
 * Our estimates, for ships with a lounge or a mess whose seats nobody has counted. John gave a number or a range for the
 * Freelancer, Zeus, Asgard and Ironclads, and says the two kinds of 600i are much alike. The
 * other Constellations follow the Centaurus.
 */
const ESTIMATES = {
  AEGS_Hammerhead: 8, AEGS_Idris: 24, AEGS_Javelin: 40, AEGS_Reclaimer: 6, AEGS_Redeemer: 2, AEGS_Retaliator: 2, AEGS_Tiburon: 8,
  ANVL_Asgard: 16, ANVL_Carrack: 6, ANVL_Paladin: 2, ARGO_MOLE: 2, ARGO_MOTH: 2, ARGO_RAFT: 2, ARGO_SRV: 2,
  CRUS_Spirit_C1: 2, CRUS_Star_Runner: 6, CRUS_Starlifter_A2: 4, CRUS_Starlifter_C2: 6,
  DRAK_Caterpillar: 4, DRAK_Corsair: 4, DRAK_Cutlass_Black: 4, DRAK_Cutlass_Blue: 2, DRAK_Cutlass_Red: 2, DRAK_Ironclad: 40,
  GAMA_Railen: 4, GAMA_Tyilui: 4, MISC_Freelancer: 6, MISC_Hull_C: 4, MISC_Starfarer: 6, MISC_Starlancer_Max: 8,
  ORIG_400i: 6, ORIG_600i: 17, RSI_Apollo: 4,
  RSI_Constellation_Andromeda: 5, RSI_Constellation_Aquila: 5, RSI_Constellation_Taurus: 5,
  RSI_Galaxy: 6, RSI_Hermes: 4, RSI_Perseus: 6, RSI_Polaris: 12, RSI_Zeus_CL: 15, RSI_Zeus_ES: 10, VNCL_Mauler: 8,
}
/**
 * John: a small ship with a cabin to walk into takes one passenger, so a new pilot can start, or more where it has jump
 * seats. The Pisces is the only one with a count we could find.
 */
const SMALL = [
  'AEGS_Avenger', 'AEGS_Vanguard', 'ANVL_Terrapin', 'CNOU_Mustang_Beta', 'CNOU_Nomad', 'CRUS_Intrepid', 'CRUS_Spirit_A1',
  'DRAK_Clipper', 'DRAK_Cutter', 'DRAK_Herald', 'DRAK_Vulture', 'GAMA_Hyun', 'GAMA_Syulen', 'GLSN_Shiv', 'MISC_Fortune', 'MISC_Hull_A', 'MISC_Hull_B',
  'MISC_Prospector', 'MISC_Reliant', 'ORIG_100i', 'ORIG_125a', 'ORIG_135c', 'ORIG_300i', 'ORIG_315p', 'ORIG_325a', 'ORIG_350r', 'RSI_Aurora',
]
for (const id of SMALL) ESTIMATES[id] = 1
/** Special editions carry the class name of their ship with something added. */
const lookUp = (table, id) => table[Object.keys(table).filter((k) => id === k || id.startsWith(`${k}_`)).sort((a, b) => b.length - a.length)[0]]
/** Three entries for one ship, all with the same name. */
const NAMES = { RSI_Galaxy_TEMP_Cargo: 'Galaxy (cargo module)', RSI_Galaxy_TEMP_Medical: 'Galaxy (medical module)' }

function roomFor({ class_name: id }) {
  const seats = lookUp(SEATS, id), guess = lookUp(ESTIMATES, id)
  return seats ? { room: seats, from: 'seats' } : guess ? { room: guess, from: 'estimate' } : { room: 0 }
}

/** Ships that can fly tours: exploration ships with seats, which is where the Wiki files the luxury ones too. Starter ships are no tourers. */
const isTourer = (v) => v.career === 'Exploration' && !/starter/i.test(v.role ?? '') && roomFor(v).room > 0

const list = []
for (let page = 1, last = 1; page <= last; page++) {
  const json = await get(`https://api.star-citizen.wiki/api/v2/vehicles?page%5Bsize%5D=100&page%5Bnumber%5D=${page}`)
  list.push(...json.data)
  last = json.meta?.last_page ?? 1
}
const cabins = list.filter((v) => v.is_spaceship).map((v) => ({ id: v.class_name, name: NAMES[v.class_name] ?? v.name, size: v.size_class, ...roomFor(v), ...(isTourer(v) && { touring: true }) })).sort((a, b) => a.id.localeCompare(b.id))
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
