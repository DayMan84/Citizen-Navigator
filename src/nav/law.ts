import type { Frame } from '../../electron/services/telemetry'

export type Emblem = 'uee' | 'hurston' | 'microtech' | 'crusader' | 'arccorp' | 'local' | 'none'
/** Whose law applies. `short` fits on the flight card. */
export type Law = { emblem: Emblem; name: string; short: string }

const POLICED: [RegExp, Emblem, string][] = [
  [/^uee$|united empire|klescher/i, 'uee', 'UEE'],
  [/hurston/i, 'hurston', 'HURSTON'],
  [/micro ?tech/i, 'microtech', 'MICROTECH'],
  [/crusader/i, 'crusader', 'CRUSADER'],
  [/arc ?corp/i, 'arccorp', 'ARCCORP'],
]
const LAWLESS: Law = { emblem: 'none', name: 'Uncontrolled space', short: 'LAWLESS' }

/** Undefined while the game says nothing about where the player is, which is not the same as lawless space. */
export function lawOf(f: Pick<Frame, 'actor' | 'locations' | 'jurisdiction'> | undefined): Law | undefined {
  if (!f?.actor) return
  const name = f.jurisdiction?.name || f.jurisdiction?.id || ''
  if (!name) return f.locations.length ? LAWLESS : undefined
  if (/ungoverned|lawless/i.test(name)) return LAWLESS
  const known = POLICED.find(([words]) => words.test(name))
  // Groups such as Rough & Ready keep their own order in the places they hold.
  return known ? { emblem: known[1], name, short: known[2] } : { emblem: 'local', name, short: name.toUpperCase() }
}

/** Whether weapons are forbidden here. Undefined while it is not known. */
export function armisticeOf(f: Pick<Frame, 'actor' | 'locations' | 'jurisdiction' | 'armistice'> | undefined): boolean | undefined {
  if (!f?.actor) return
  if (f.armistice) return true
  return f.locations.length || f.jurisdiction ? false : undefined
}
