import { useMemo } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { loadShips, type Ship } from '@/data/ships'
import { stripSide } from '@/components/InfoStrip'
import { LAYOUTS, PIECES, boxOf, fitLayout, readLayout, type Layout } from '@/nav/dash'
import { ON_FOOT, flownShip, pickTheme, shipTheme, type Flown } from '@/nav/themes'
import { useTelemetry } from '@/hooks/useTelemetry'
import { useOverlayStore, type CardStyle } from '@/store/overlayStore'
import { usePassengers } from '@/store/passengerStore'
import { useWindowStore } from '@/store/windowStore'

/** What the player chose for one ship. Anything left out is the same as in every other ship. */
export type Setup = Flown & { style?: CardStyle; theme?: string; pieces?: Layout; /** The card itself was moved for this ship. Its place is kept with the window settings. */ moved?: boolean; /** Added to the list by hand. */ listed?: boolean }

/** Kept on this computer only. The ship's name comes from telemetry, which may not be shared. */
type Setups = {
  ships: Record<string, Setup>
  /** The player's own arrangement for ships without one. */
  all: Layout | null
}
export const useSetups = create<Setups>()(persist((): Setups => ({ ships: {}, all: null }), {
  name: 'sc-nav-cockpits-v1',
  merge: (saved, start): Setups => {
    const s = (saved ?? {}) as { ships?: Record<string, Setup>; all?: unknown }
    const ships = Object.fromEntries(Object.entries(s.ships ?? {}).flatMap(([key, v]) =>
      v && typeof v.name === 'string' ? [[key, { ...v, key, pieces: readLayout(v.pieces) ?? undefined }]] : []))
    return { ...start, ships, all: readLayout(s.all) }
  },
}))

/** The ship the overlay is dressed for. */
export const useCockpit = create<{
  flown: Flown | null
  /** Ship being set up by hand, which goes before the one being flown. */
  editing: Flown | null
  /** Changes in the preview are for this ship only. */
  only: boolean
}>(() => ({ flown: null, editing: null, only: true }))

export const currentShip = () => useCockpit.getState().editing ?? useCockpit.getState().flown

export function changeSetup(ship: Flown, patch: Partial<Omit<Setup, 'key' | 'name' | 'maker'>>) {
  useSetups.setState(({ ships }) => ({ ships: { ...ships, [ship.key]: { ...ships[ship.key], key: ship.key, name: ship.name, maker: ship.maker, ...patch } } }))
}
export function forgetSetup(key: string) {
  useSetups.setState(({ ships: { [key]: _, ...ships } }) => ({ ships }))
  window.scNav?.forgetShip?.(key)
}

/** The arrangement for a ship: the player's own for it, then theirs for every ship, then the one that suits it. */
export function layoutFor(ship: Flown | null, setups: Setups): Layout {
  return (ship && setups.ships[ship.key]?.pieces) || setups.all || LAYOUTS[shipTheme(ship)?.layout ?? 'corner']
}

/** Style, theme and arrangement in use now. */
export function useDress() {
  const flown = useCockpit((s) => s.editing ?? s.flown)
  const setups = useSetups()
  const cardStyle = useOverlayStore((s) => s.cardStyle)
  const choice = useOverlayStore((s) => s.theme)
  return useMemo(() => {
    const own = flown ? setups.ships[flown.key] : undefined
    return { ship: flown, style: own?.style ?? cardStyle, theme: pickTheme(own?.theme ?? choice, flown), layout: layoutFor(flown, setups) }
  }, [flown, setups, cardStyle, choice])
}

/** Width over height of the screen the window is on. */
export const screenShape = () => (window.screen?.height ? window.screen.width / window.screen.height : 16 / 9)

/** Tells Electron how large the card is and whose place it takes. Safe to call when nothing changed. */
export function sendFit() {
  const display = useOverlayStore.getState()
  const ship = currentShip()
  const setups = useSetups.getState()
  const layout = fitLayout(layoutFor(ship, setups), screenShape())
  // With nothing turned on in it, the piece is not drawn.
  if (stripSide({ ...display, infoSide: 'bottom' }) === 'off') layout.ship = { ...layout.ship, on: false }
  window.scNav?.fitCard?.({
    ship: ship?.key ?? null, only: useCockpit.getState().only,
    shape: (ship && setups.ships[ship.key]?.style) || display.cardStyle, strip: stripSide(display), area: boxOf(layout),
    passengers: usePassengers.getState().inCard != null,
  })
}

/** Saves an arrangement for the ship on screen, or for every ship without its own. */
export function saveLayout(layout: Layout) {
  const ship = currentShip()
  if (ship && useCockpit.getState().only) return changeSetup(ship, { pieces: layout })
  useSetups.setState({ all: layout })
  if (ship && useSetups.getState().ships[ship.key]?.pieces) changeSetup(ship, { pieces: undefined })
}

/** Out of the seat this long, the player has left the ship and the overlay lets go of its place. */
const LEFT_MS = 3000

/** Follows the ship being flown. A gap in telemetry changes nothing. */
export function startCockpit() {
  let ships: Ship[] = []
  let last = '', left = 0
  const look = () => {
    // Never pull the card away while the player is placing it.
    if (useWindowStore.getState().placing) return
    const f = useTelemetry.getState().frame
    if (!f?.actor) return
    if (f.vehicle == null) {
      left ||= f.at
      if (f.at - left < LEFT_MS || last === ON_FOOT.key) return
      last = ON_FOOT.key
      return useCockpit.setState({ flown: ON_FOOT })
    }
    left = 0
    const seen = `${f.shipClass ?? ''}|${f.ship ?? ''}|${ships.length}`
    if (seen === last) return
    last = seen
    const flown = flownShip(ships, f.ship, f.shipClass)
    if (flown && flown.key !== useCockpit.getState().flown?.key) useCockpit.setState({ flown })
  }
  void loadShips().then((list) => { ships = list; look() }).catch(() => undefined)
  const offs = [
    useTelemetry.subscribe(look), useCockpit.subscribe(sendFit), useSetups.subscribe(sendFit), useOverlayStore.subscribe(sendFit),
    usePassengers.subscribe((s, was) => { if (!s.inCard !== !was.inCard) sendFit() }),
    useWindowStore.subscribe((s, was) => {
      if (was.placing && !s.placing) useCockpit.setState({ editing: null, only: true })
    }),
  ]
  window.addEventListener('resize', sendFit)
  sendFit()
  return () => { offs.forEach((off) => off()); window.removeEventListener('resize', sendFit) }
}

/** Opens the preview for a ship without flying it, or for the current one. */
export function placeFor(ship: Flown | null) {
  useCockpit.setState({ editing: ship, only: true })
  sendFit()
  void window.scNav?.setCardPlacing(true)
}

export const shownPieces = (layout: Layout) => PIECES.filter((id) => layout[id].on)
