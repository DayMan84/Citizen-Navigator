import type { Ship } from '@/data/ships'
import type { LayoutId } from '@/nav/dash'

/** Outline of the overlay's panels. */
export type PanelShape = 'cut' | 'round' | 'square' | 'slant' | 'notch'
/** A small decoration on that outline. */
export type Trim = 'none' | 'bar' | 'brackets' | 'ticks' | 'double'

/**
 * The look of the in-game overlay. Warning colours, fuel colours and the destination's cyan are not part of it,
 * because they have to mean the same thing in every ship.
 */
export type Theme = {
  id: string
  name: string
  /** Panel background. Dark in every theme, so that white and warning colours stay readable. */
  plate: string
  edge: string
  line: string
  label: string
  value: string
  accent: string
  shape: PanelShape
  trim: Trim
  /** Which arrangement of the separate pieces suits the ship. Only ships have one. */
  layout?: LayoutId
}
type Look = Omit<Theme, 'id' | 'name' | 'layout'>

export const STANDARD: Theme = {
  id: 'standard', name: 'Standard', plate: '#080c11', edge: '#8d98a3', line: '#aab4bd', label: '#a3adb6', value: '#ffffff', accent: '#59d3ff', shape: 'cut', trim: 'none',
}

type Maker = { theme: Theme; codes: string[]; names: RegExp }
const maker = (id: string, name: string, codes: string, names: RegExp, look: Look): Maker => ({ theme: { id, name, ...look }, codes: codes.split(' '), names })

/** Own designs. Only Drake's colours come from a picture of the cockpit; the others are an impression of each maker's style. */
const MAKERS: Maker[] = [
  maker('aegis', 'Aegis Dynamics', 'AEGS', /^aegis/i, { plate: '#061013', edge: '#5f9aa0', line: '#6fa9ae', label: '#8fbcc0', value: '#eafcff', accent: '#35d0c8', shape: 'slant', trim: 'bar' }),
  maker('anvil', 'Anvil Aerospace', 'ANVL', /^anvil/i, { plate: '#0b0f0a', edge: '#84916f', line: '#93a07e', label: '#a9b594', value: '#f4f8ea', accent: '#a7cf5a', shape: 'cut', trim: 'brackets' }),
  maker('aopoa', 'Aopoa', 'XIAN XNAA AOPO', /^(aopoa|xi.?an)/i, { plate: '#070d12', edge: '#6aa7a0', line: '#74b3ab', label: '#97c4bd', value: '#effffb', accent: '#6df0c8', shape: 'round', trim: 'double' }),
  maker('argo', 'Argo Astronautics', 'ARGO', /^argo/i, { plate: '#100e08', edge: '#a8955a', line: '#b09d63', label: '#c4b586', value: '#fffaf0', accent: '#ffc933', shape: 'square', trim: 'ticks' }),
  maker('banu', 'Banu', 'BANU', /^banu/i, { plate: '#120b08', edge: '#a8795a', line: '#b28665', label: '#cda58a', value: '#fff5ec', accent: '#ff9d5c', shape: 'round', trim: 'bar' }),
  maker('consolidated', 'Consolidated Outland', 'CNOU', /^(consolidated|c\.?o\.? )/i, { plate: '#0a0d12', edge: '#8794a8', line: '#93a0b3', label: '#a9b5c6', value: '#f7faff', accent: '#ff7a45', shape: 'slant', trim: 'ticks' }),
  maker('crusader', 'Crusader Industries', 'CRUS', /^crusader/i, { plate: '#080d15', edge: '#7f9cc4', line: '#8aa6cc', label: '#a3bad9', value: '#f6faff', accent: '#6fb4ff', shape: 'round', trim: 'bar' }),
  maker('drake', 'Drake Interplanetary', 'DRAK', /^drake/i, { plate: '#120c05', edge: '#96703a', line: '#a37b43', label: '#c99a5b', value: '#ffe9c9', accent: '#ff8f2b', shape: 'square', trim: 'ticks' }),
  maker('esperia', 'Esperia', 'ESPR', /^esperia/i, { plate: '#10090b', edge: '#9c6470', line: '#a7707b', label: '#c8959f', value: '#fff1f3', accent: '#ff5f78', shape: 'notch', trim: 'double' }),
  maker('gatac', 'Gatac Manufacture', 'GAMA', /^gatac/i, { plate: '#0a0c14', edge: '#7f86b8', line: '#8b92c1', label: '#a8aed3', value: '#f5f6ff', accent: '#9fa8ff', shape: 'round', trim: 'double' }),
  maker('greys', "Grey's Market", 'GLSN', /^grey'?s/i, { plate: '#0d0d0c', edge: '#8c8a80', line: '#98968c', label: '#b0aea3', value: '#fbfaf5', accent: '#d8ff4a', shape: 'square', trim: 'brackets' }),
  maker('kruger', 'Kruger Intergalactic', 'KRIG', /^kruger/i, { plate: '#0b0c0f', edge: '#959aa5', line: '#a1a6b0', label: '#b2b7c0', value: '#ffffff', accent: '#ff4d4d', shape: 'slant', trim: 'double' }),
  maker('mirai', 'Mirai', 'MRAI', /^mirai/i, { plate: '#0c0914', edge: '#8b77b5', line: '#9784bf', label: '#b4a4d3', value: '#f9f5ff', accent: '#c07bff', shape: 'slant', trim: 'brackets' }),
  maker('misc', 'MISC', 'MISC', /^(misc|musashi)/i, { plate: '#090e0f', edge: '#7e9a9c', line: '#8aa5a7', label: '#a2b8ba', value: '#f5fcfc', accent: '#5fd0e6', shape: 'notch', trim: 'bar' }),
  maker('origin', 'Origin Jumpworks', 'ORIG', /^origin/i, { plate: '#0b0d11', edge: '#c3cad4', line: '#b9c1cc', label: '#bcc5d1', value: '#ffffff', accent: '#e8edf5', shape: 'round', trim: 'none' }),
  maker('rsi', 'Roberts Space Industries', 'RSI', /^(rsi|roberts)/i, { plate: '#060c17', edge: '#5f86bd', line: '#6b91c6', label: '#93b0d8', value: '#f1f7ff', accent: '#3f9dff', shape: 'cut', trim: 'bar' }),
  maker('vanduul', 'Vanduul', 'VNCL', /^vanduul/i, { plate: '#10060a', edge: '#9a4658', line: '#a65263', label: '#cf8795', value: '#ffecef', accent: '#ff3b4e', shape: 'slant', trim: 'brackets' }),
]

type ShipTheme = { theme: Theme; maker: string; keys: RegExp }
const ship = (id: string, name: string, of: string, keys: RegExp, layout: LayoutId, look: Partial<Look> = {}): ShipTheme =>
  ({ theme: { ...MAKERS.find((m) => m.theme.id === of)!.theme, ...look, id, name, layout }, maker: of, keys })

/** Ships with a look or an arrangement of their own, on top of their maker's. */
const SHIPS: ShipTheme[] = [
  ship('gladius', 'Gladius', 'aegis', /^AEGS_Gladius/, 'fighter', { accent: '#4fe0ff' }),
  ship('avenger', 'Avenger', 'aegis', /^AEGS_Avenger/, 'fighter', { accent: '#ffb648', trim: 'ticks' }),
  ship('sabre', 'Sabre', 'aegis', /^AEGS_Sabre/, 'fighter', { plate: '#07090d', accent: '#8f9dff' }),
  ship('hornet', 'Hornet', 'anvil', /^ANVL_Hornet/, 'fighter', { accent: '#ffcf4a' }),
  ship('lightning', 'F8 Lightning', 'anvil', /^ANVL_Lightning/, 'fighter', { accent: '#ff6b4a', shape: 'slant' }),
  ship('arrow', 'Arrow', 'anvil', /^ANVL_Arrow/, 'fighter', { accent: '#7fe08a', shape: 'slant' }),
  ship('carrack', 'Carrack', 'anvil', /^ANVL_Carrack/, 'bridge', { accent: '#5fd6c0', trim: 'double' }),
  ship('mole', 'MOLE', 'argo', /^ARGO_MOLE/, 'cab'),
  ship('nomad', 'Nomad', 'consolidated', /^CNOU_Nomad/, 'cab'),
  ship('spirit', 'Spirit', 'crusader', /^CRUS_Spirit/, 'bridge', { accent: '#ff9a5a' }),
  ship('hercules', 'Hercules', 'crusader', /^CRUS_Starlifter/, 'bridge'),
  ship('clipper', 'Clipper', 'drake', /^DRAK_Clipper/, 'centre'),
  ship('cutlass', 'Cutlass', 'drake', /^DRAK_Cutlass/, 'cab', { accent: '#ffb02e', trim: 'brackets' }),
  ship('corsair', 'Corsair', 'drake', /^DRAK_Corsair/, 'bridge', { accent: '#ff6a3d' }),
  ship('vulture', 'Vulture', 'drake', /^DRAK_Vulture/, 'cab', { accent: '#e6d34a' }),
  ship('freelancer', 'Freelancer', 'misc', /^MISC_Freelancer/, 'cab', { accent: '#ffb35c' }),
  ship('prospector', 'Prospector', 'misc', /^MISC_Prospector/, 'cab', { accent: '#ffd05a' }),
  ship('300', '300 series', 'origin', /^ORIG_3\d\d/, 'fighter', { accent: '#9fc6ff' }),
  ship('aurora', 'Aurora', 'rsi', /^RSI_Aurora/, 'fighter', { accent: '#6fc3ff', trim: 'none' }),
  ship('constellation', 'Constellation', 'rsi', /^RSI_Constellation/, 'bridge', { trim: 'double' }),
  ship('zeus', 'Zeus', 'rsi', /^RSI_Zeus/, 'bridge', { accent: '#5fe0ff', trim: 'brackets' }),
]

export const MAKER_THEMES = MAKERS.map((m) => m.theme)
export const SHIP_THEMES = SHIPS.map((s) => s.theme)
const BY_ID = new Map([STANDARD, ...MAKER_THEMES, ...SHIP_THEMES].map((t) => [t.id, t]))
export const themeById = (id: string) => BY_ID.get(id)

/** The ship being flown: one key for every edition of it, as they share a cockpit. */
export type Flown = { key: string; name: string; /** Theme id of its maker. */ maker?: string }
export const ON_FOOT: Flown = { key: 'foot', name: 'On foot' }

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** Paint jobs, reward editions and loadouts of the same ship. */
const EDITION = /_(Collector|Exec|PIR|Pirate|BIS\d+|EX|Plat|CitizenCon\d+|BTALA|TEMP|GS|Mod)(_.*)?$/
export const cabin = (id: string) => id.replace(EDITION, '')

const makerOf = (code: string, name: string) =>
  (MAKERS.find((m) => m.codes.includes(code.split('_')[0])) ?? MAKERS.find((m) => m.names.test(name)))?.theme.id

/** The ship telemetry names, from its game code if there is one and its display name otherwise. Null for no ship. */
export function flownShip(ships: Ship[], name = '', code = ''): Flown | null {
  if (!plain(name) && !plain(code)) return null
  const c = plain(code), n = ` ${name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
  const longest = (list: Ship[], by: (s: Ship) => number) => [...list].sort((a, b) => by(b) - by(a))[0]
  // Special editions carry more words after the ship's own name, such as Drake Clipper Wikelo War Special.
  const found = (c && longest(ships.filter((s) => c.startsWith(plain(s.id))), (s) => s.id.length)) ||
    (n.trim() && longest(ships.filter((s) => n.includes(` ${s.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `)), (s) => s.name.length)) || null
  if (found) return { key: cabin(found.id), name: found.name, maker: makerOf(found.id, name) }
  return { key: `other-${plain(code || name).slice(0, 60)}`, name: name || code, maker: makerOf(code, name) }
}

/** Every ship once, for choosing one by hand. */
export function cabins(ships: Ship[]): Flown[] {
  const out = new Map<string, Flown>()
  for (const s of ships) {
    const key = cabin(s.id), had = out.get(key)
    if (!had || s.name.length < had.name.length) out.set(key, { key, name: s.name, maker: makerOf(s.id, '') })
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** By its key, or for an edition the ship list does not have, by the ship's name in it. */
export const shipTheme = (flown: Pick<Flown, 'key' | 'name' | 'maker'> | null | undefined) => flown
  ? (SHIPS.find((s) => s.keys.test(flown.key)) ??
    SHIPS.find((s) => flown.key.startsWith('other-') && s.maker === flown.maker && ` ${flown.name.toLowerCase()} `.includes(` ${s.theme.name.toLowerCase()} `)))?.theme
  : undefined

/** The theme for a choice: a fixed one, or the ship's own, or else its maker's. */
export function pickTheme(choice: string, flown: Flown | null): Theme {
  if (choice !== 'auto') return BY_ID.get(choice) ?? STANDARD
  return shipTheme(flown) ?? (flown?.maker ? BY_ID.get(flown.maker) : undefined) ?? STANDARD
}

type Outline = { x: number; y: number; width: number; height: number; cut: number }

/** A panel's outline in the theme's shape. */
export function themedPath(shape: PanelShape, { x, y, width, height, cut }: Outline) {
  const [l, t, r, b] = [x + 1, y + 1, x + width - 1, y + height - 1]
  const c = Math.max(Math.min(cut, width / 3, height / 3) - 1, 0)
  if (shape === 'round') return `M${l + c} ${t}H${r - c}A${c} ${c} 0 0 1 ${r} ${t + c}V${b - c}A${c} ${c} 0 0 1 ${r - c} ${b}H${l + c}A${c} ${c} 0 0 1 ${l} ${b - c}V${t + c}A${c} ${c} 0 0 1 ${l + c} ${t}Z`
  if (shape === 'square') return `M${l + 2} ${t}H${r - 2}L${r} ${t + 2}V${b - 2}L${r - 2} ${b}H${l + 2}L${l} ${b - 2}V${t + 2}Z`
  if (shape === 'slant') return `M${l} ${t}H${r - c}L${r} ${t + c}V${b}H${l + c}L${l} ${b - c}Z`
  if (shape === 'notch') {
    // A shallow step in the lower edge, clear of the readouts.
    const [from, to, up] = [x + width * 0.36, x + width * 0.64, Math.min(4, c)]
    return `M${l + c} ${t}H${r - c}L${r} ${t + c}V${b - c}L${r - c} ${b}H${to}L${to - up} ${b - up}H${from + up}L${from} ${b}H${l + c}L${l} ${b - c}V${t + c}Z`
  }
  return `M${l + c} ${t}H${r - c}L${r} ${t + c}V${b - c}L${r - c} ${b}H${l + c}L${l} ${b - c}V${t + c}Z`
}
