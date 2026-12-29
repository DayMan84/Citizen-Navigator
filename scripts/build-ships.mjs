/**
 * Builds public/data/ships.json: how fast each ship jumps with its stock quantum drive, how far one tank goes and
 * its top speed, from the Star Citizen Wiki's public API. Run `npm run data:ships` after a new game version.
 */
import fs from 'node:fs'
import path from 'node:path'

const API = 'https://api.star-citizen.wiki/api/v2'
async function all(route) {
  const list = []
  for (let page = 1, last = 1; page <= last; page++) {
    const res = await fetch(`${API}/${route}${route.includes('?') ? '&' : '?'}page%5Bsize%5D=200&page%5Bnumber%5D=${page}`, { headers: { accept: 'application/json' } })
    if (!res.ok) throw new Error(`${route}: ${res.status}`)
    const json = await res.json()
    list.push(...json.data)
    last = json.meta?.last_page ?? 1
  }
  return list
}

const drives = (await all('vehicle-items?filter%5Btype%5D=QuantumDrive')).flatMap((d) => d.quantum_drive?.standard_jump ?? [])
/** Seconds lost to speeding up and slowing down, against cruising all the way. The game changes pace half way through both. */
const lossS = (j) => j.drive_speed / 2 / j.stage_one_accel_rate + j.drive_speed / 2 / j.stage_two_accel_rate

const ships = (await all('vehicles')).flatMap((v) => {
  const q = v.quantum
  if (!q?.quantum_speed || !q.quantum_range) return []
  const drive = drives.find((d) => Math.abs(d.drive_speed - q.quantum_speed) < 1000)
  return [{
    id: v.class_name, name: v.name,
    speed: Math.round(q.quantum_speed), rangeGm: +(q.quantum_range / 1e9).toFixed(1), spool: q.quantum_spool_time ?? 5,
    ...(drive ? { loss: +lossS(drive).toFixed(1) } : {}), ...(v.speed?.max ? { cruise: Math.round(v.speed.max) } : {}),
  }]
}).sort((a, b) => a.id.localeCompare(b.id))
const file = path.resolve(import.meta.dirname, '../public/data/ships.json')
fs.writeFileSync(file, JSON.stringify({ source: 'Star Citizen Wiki API (api.star-citizen.wiki)', ships }).replaceAll('},{', '},\n{') + '\n')
console.log(`${ships.length} ships, ${ships.filter((s) => s.loss).length} with a known drive`)
