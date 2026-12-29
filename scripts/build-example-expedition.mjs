// Writes the example expedition that ships with the app, from places on the map and a drawn sketch.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import sharp from 'sharp'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/nav/adventure'; export * from './src/data/stanton'; export { latLonOf } from './src/nav/frames'", resolveDir: root },
  define: { 'import.meta.env': '{}' }, bundle: true, platform: 'node', format: 'cjs', write: false,
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(root + 'public/data/systems/stanton.json', 'utf8')) })
await m.loadSystemDump('stanton')

const at = (id, name) => { const p = m.getBody(id); if (!p?.localKm) throw Error(`${id} is not on the map`); return { system: 'stanton', body: p.containerId, km: p.localKm, name: name ?? p.name } }
const settlement = at('daymar__dunlow-ridge-aid-shelter'), facility = at('daymar__onyx-facility-s2b7', 'Abandoned research facility')
const camp = at('daymar__starfarer-a-wreck', 'Survey camp'), cave = at('daymar__sand-cave-012', 'Cave of the last log')
const [f, c] = [facility, camp].map((p) => m.latLonOf(p.km)), north = Math.round(c.lat - f.lat), west = Math.round(f.lon - c.lon)
const told = { ...camp, km: m.kmAt(f.lat + north, f.lon - west, Math.hypot(...camp.km)) }

const sketch = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 600">
  <rect width="900" height="600" fill="#e8dcc0"/><g stroke="#3d3325" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
  <path d="M30 455C190 435 270 462 420 450S720 430 870 452" /><path d="M0 330C90 290 150 320 230 300S330 330 380 322M620 318C700 285 780 322 900 296" stroke-width="2" opacity=".55"/>
  <path fill="#cbb58a" d="M250 455C262 380 240 330 276 262C300 205 352 168 402 160L420 205C372 214 342 250 334 300C326 352 344 400 338 452Z"/>
  <path fill="#cbb58a" d="M560 450C552 390 574 340 556 282C545 240 520 214 488 202L508 158C566 176 612 222 626 282C642 346 628 400 646 448Z"/>
  <path fill="#bda679" d="M418 446L432 418L470 424L488 448ZM498 449L512 432L534 446Z"/>
  <path d="M280 330L310 322M270 380L322 372M582 320L612 312M578 380L624 374M300 240L330 256" stroke-width="2"/><path d="M402 160L410 182L396 190L420 205M488 202L498 186L490 176L508 158" stroke-width="3"/></g>
  <g fill="#3d3325" font-family="Segoe Print, Comic Sans MS, cursive"><text x="40" y="60" font-size="30">Day 2. Stopped here at noon.</text><text x="40" y="545" font-size="26">The middle has come down, both sides still stand.</text></g></svg>`
const photo = { id: '5e1f0a10-0000-4000-8000-000000000001', caption: 'From the surveyor’s notebook (a drawing)', data: `data:image/jpeg;base64,${(await sharp(Buffer.from(sketch)).jpeg({ quality: 82 }).toBuffer()).toString('base64')}` }

// Ids are fixed, so that making the file again does not make another expedition.
const id = (n) => `5e1f0a10-0000-4000-8000-${String(n).padStart(12, '0')}`
const stage = (n, name, goal, more) => ({ ...m.newStage(name), id: id(n), goal: { ...m.newGoal(goal.type), ...goal }, ...more })
const rescue = { id: id(90), name: 'The surveyor comes home', photos: [], text: 'Dunlow Ridge reads the log aloud over the open channel. By evening three ships are on their way to the cave, with ropes, lights and a medic.\n\nThe next survey map of Daymar has a new name on it: yours.' }
const silence = { id: id(91), name: 'What the sand keeps', photos: [], text: 'You put the log back where you found it and seal the entrance with stones.\n\nSome weeks later a new survey team is hired. Nobody tells them about the first one.' }
const dice = [0.4, 0.62]
const adventure = {
  ...m.newAdventure(Date.UTC(2026, 11, 29)), id: id(0), name: 'The Lost Surveyor', by: 'Citizen Navigator',
  summary: 'A geological survey team disappeared on Daymar three days ago. An example with five stages, an optional night visit and two endings.',
  intro: 'A geological survey team disappeared three days ago. Their last transmission referenced an unusual rock formation northeast of Dunlow Ridge.\n\nThe people at the aid shelter were the last to see them. They point you to a research facility nobody has used in years.',
  starts: [settlement], photos: [photo], endings: [rescue, silence],
  stages: [
    stage(1, 'The abandoned facility', { type: 'reach', place: facility, radiusKm: 2 }, {
      text: 'The team wanted to leave their first samples at the old research facility. Go and see whether they made it.', warning: 'The facility may not be as empty as they say. You only have to get within 2 km.',
      after: 'The samples are there, neatly labelled. Beside them lies a notebook. The last pages are torn out, but one drawing is left.',
    }),
    stage(2, 'The rock formation', { type: 'answer', question: 'Which formation did they draw: Twin Needles, Broken Arch or Table Rock?', answers: ['Broken Arch', 'The Broken Arch', 'Arch'] }, {
      text: 'The facility’s wall map has three formations marked by hand: Twin Needles, Broken Arch and Table Rock. The drawing must be one of them.', photos: [photo.id],
      clues: ['Read what is written under the drawing.', 'It once was one piece, and you could have walked under it.'], after: `Broken Arch. Under that name on the wall map someone wrote: “Camp from here: ${north} degrees north, ${west} degrees west.”`,
    }),
    stage(3, 'The missing camp', { type: 'locate', place: told, radiusKm: 12 }, {
      text: `The note on the wall map counts from the facility you are in: ${north} degrees north and ${west} degrees west of it. Work out where the camp has to be.`,
      clues: ['The coordinates of the facility are under Completed, in the first stage.', 'Going north makes the latitude larger. Going west makes the longitude smaller.', `The facility is at ${f.lat.toFixed(1)}° and ${f.lon.toFixed(1)}°. Add ${north} to the first number and take ${west} from the second.`],
      after: 'From orbit the camp is a few dark specks beside the wreck of a Starfarer. The tents are empty. A line of footprints leads away from them.',
    }),
    stage(4, 'The cave entrance', { type: 'reach', place: cave, radiusKm: 2, shown: 'area', area: m.hideIn(cave, 25, () => dice.shift()) }, {
      text: 'The footprints fade in the open sand. Somewhere in this area there has to be a cave.', warning: 'Sand hides the entrance until you are close. Bring a light, and enough oxygen for the way back.',
      clues: ['Fly low and look for a dark opening at the foot of the rocks.'], after: 'Just inside the entrance lies the last log. The surveyor is alive but trapped behind a fallen slab, and asks for one thing: that Dunlow Ridge hears about it.',
      ways: [{ id: id(41), label: 'Take the log to Dunlow Ridge', to: id(5) }, { id: id(42), label: 'Leave the log and tell nobody', to: silence.id }],
    }),
    stage(6, 'The wreck by night', { type: 'reach', place: { ...camp, name: 'Starfarer wreck' }, radiusKm: 2, light: 'night' }, {
      optional: true, text: 'The camp’s logbook mentions lights in the wreck of the Starfarer, but only after dark.', warning: 'Nights on Daymar are cold. Watch the temperature of your suit.', after: 'Nothing but starlight on bare metal. Or did something just move?',
    }),
    stage(5, 'Back to Dunlow Ridge', { type: 'reach', place: settlement, radiusKm: 2 }, { text: 'Bring the log back to the settlement where all of this began.' }),
  ],
}
const wrong = m.problems(adventure)
if (wrong.length) throw Error(wrong.map((p) => p.text).join('\n'))
mkdirSync(root + 'public/data/expeditions', { recursive: true })
const text = await m.writeFile(adventure)
const back = await m.readFile(text)
if (typeof back === 'string') throw Error(back)
writeFileSync(root + 'public/data/expeditions/the-lost-surveyor.expedition.json', text + '\n')
console.log(`Written, ${Math.round(text.length / 1024)} kB. Camp ${north}° north and ${west}° west of the facility, ${Math.hypot(...told.km.map((v, i) => v - camp.km[i])).toFixed(1)} km from the wreck.`)
