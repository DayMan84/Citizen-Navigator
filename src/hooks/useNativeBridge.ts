import { followHotkeys } from '@/store/hotkeyStore'
import { toggleList, toggleSign } from '@/store/passengerStore'
import { useEffect } from 'react'
import { crumbKey } from '@/store/caveStore'
import { answerOffer } from '@/store/routeStore'
import { getBody, type MapPlace } from '@/data/stanton'
import { pinpoints, placeFromCode } from '@/data/gameCodes'
import { currentGlobalPosition, isSurfaceOffset } from '@/nav/frames'
import { fromLog } from '@/store/missionNoteStore'
import { useNavStore } from '@/store/navStore'
import { cancelHold, cancellable, useHolds } from '@/store/holdStore'
import { logOre, nextOre, useOreFinds } from '@/store/oreFindStore'
import { joined, answer, onDeath, onSeen, reportHere, say, useDanger } from '@/store/dangerStore'
import { useGuide } from '@/store/guideStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useWindowStore } from '@/store/windowStore'

/**
 * Resolve Game.log destination into a single map place.
 * Hops are obstruction "to" bodies — used only as a proxy when the dest is a mission beacon.
 * Never turn the projected start / intermediate hops into waypoints (that drew player→start).
 */
function resolveRoutePlaces(destination: string, hops: string[]): {
  places: MapPlace[]
  label: string
  missionOnly: boolean
} {
  const missionOnly = /^MISSION_/i.test(destination)
  const namedDest = missionOnly ? undefined : placeFromCode(destination)
  if (namedDest) {
    return { places: [namedDest], label: namedDest.name, missionOnly: false }
  }

  // Mission / unknown: last named hop is the drawable proxy (e.g. Magda).
  for (let i = hops.length - 1; i >= 0; i--) {
    const token = hops[i]
    if (/^MISSION_/i.test(token)) continue
    const place = placeFromCode(token)
    if (!place) continue
    return {
      places: [place],
      label: missionOnly ? `${place.name} (mission QT)` : place.name,
      missionOnly,
    }
  }

  return { places: [], label: destination, missionOnly }
}

/** A way round danger is only answered while the flight card shows it, which other warnings go before. */
function offerShows() {
  const { sighting, alert } = useDanger.getState()
  return !sighting && !alert && !cancellable(useHolds.getState().items, false)
}

export function useNativeBridge() {
  const setPlayer = useNavStore((s) => s.setPlayer)
  const setInteractive = useNavStore((s) => s.setInteractive)
  const setHint = useNavStore((s) => s.setHint)
  const setLogStatus = useNavStore((s) => s.setLogStatus)

  useEffect(() => {
    if (!window.scNav) return

    let bound: MapPlace | undefined
    const unsubs = [
      window.scNav.onInteractive((v) => setInteractive(v)),
      window.scNav.onPosition((pos) => {
        setPlayer({
          x: pos.x,
          y: pos.y,
          z: pos.z,
          source: 'clipboard',
          at: pos.at,
          label: '/showlocation',
        })
        setHint(`Position fix · ${new Date(pos.at).toLocaleTimeString()}`)
      }),
      window.scNav.onLogEvent((event) => {
        if (event.type === 'status') {
          setLogStatus(event.message)
          return
        }
        if (event.type === 'killed') return void onDeath(event.killer, event.at)
        if (event.type === 'patch') {
          useGuide.setState({ build: event.build })
          return useOreFinds.setState({ patch: event.patch })
        }
        if (event.type === 'shard') return joined(event.shard)
        if (event.type === 'missions') return fromLog(event.list)
        if (event.type === 'seen') return onSeen(event.handle, event.at)
        if (event.type === 'system') {
          setLogStatus(`System: ${event.system}`)
          return
        }
        const { destination, waypoints } = useNavStore.getState()
        if (event.type === 'route-destination') bound = placeFromCode(event.place)
        if ((event.type === 'route-destination' || event.type === 'route-cleared') &&
            (destination?.id.startsWith('pin:') || waypoints.some(w => w.id.startsWith('pin:')))) return
        if (event.type === 'route-destination') {
          const hops = event.hops ?? []
          setLogStatus(`Game.log route: ${[...hops, event.place].join(' › ')}`)
          if (!useOverlayStore.getState().syncGameRoute) {
            setHint('Game route seen — turn on Sync game route in OVERLAY')
            return
          }
          const resolved = resolveRoutePlaces(event.place, hops)
          if (!resolved.places.length) {
            setHint(
              resolved.missionOnly
                ? 'Mission QT beacon has no mapped body nearby — set a named destination to draw a route'
                : `Game route name not in map data: ${event.place}`,
            )
            return
          }
          useNavStore.getState().setRouteFromPlaces(resolved.places)
          setHint(`Game route · ${resolved.label}`)
          setLogStatus(`Route: ${resolved.label}`)
          return
        }
        if (event.type === 'route-cleared') {
          if (!useOverlayStore.getState().syncGameRoute) return
          useNavStore.getState().clearRoute()
          setHint('Game route cleared')
          setLogStatus('Route cleared')
          return
        }
        if (event.type === 'location-hint' || event.type === 'arrived') {
          const body = event.type === 'arrived' ? bound : placeFromCode(event.place)
          const label = body?.name ?? (event.type === 'arrived' ? 'your destination' : event.place)
          setLogStatus(`Near: ${label}`)
          const landing = event.type === 'arrived' && body?.localKm && isSurfaceOffset(body.localKm, getBody(body.containerId ?? '') ?? body)
          if (body && pinpoints(body) && !landing) {
            const current = useNavStore.getState().player
            const stale =
              !current ||
              current.source === 'log' ||
              Date.now() - current.at > 120_000
            if (stale) {
              const [x, y, z] = currentGlobalPosition(body, event.at)
              setPlayer({
                x,
                y,
                z,
                source: 'log',
                at: event.at,
                label,
              })
            }
          }
        }
      }),
      window.scNav.onCommand((command) => {
        const overlay = useOverlayStore.getState()
        if (command === 'toggle-chrome') overlay.toggle('showChrome')
        else if (command === 'toggle-background') overlay.toggle('showBackground')
        else if (command === 'log-ore') void logOre()
        else if (command === 'next-ore') void nextOre()
        else if (command === 'report-pvp') void reportHere('pvp')
        else if (command === 'report-griefing') void reportHere('griefing')
        else if (command === 'cave-crumb') crumbKey('drop')
        else if (command === 'cave-back') crumbKey('back')
        else if (command === 'seatbelt-sign') toggleSign()
        else if (command === 'passenger-list') toggleList()
        else if (command === 'area-active') {
          if (!(offerShows() && answerOffer(true))) void answer(true)
        }
        else if (command === 'area-quiet') {
          // The same key is "no" to a report just made.
          const { sighting, alert } = useDanger.getState()
          const held = cancellable(useHolds.getState().items, !sighting && Boolean(alert?.ask))
          if (held) cancelHold(held.id)
          else if (offerShows() && answerOffer(false)) return
          else void answer(false)
        }
        else if (command === 'toggle-follow') {
          overlay.toggle('followPlayer')
          setHint(useOverlayStore.getState().followPlayer ? 'Following player' : 'Follow off')
        }
      }),
      followHotkeys(),
      window.scNav.onHint((hint) => {
        setHint(hint.message)
        // Also on the flight card, which is all there is in game mode.
        if (hint.warn) say(hint.message, false, 10_000)
        window.setTimeout(() => {
          const latest = useNavStore.getState().hint
          if (latest === hint.message) setHint(null)
        }, 5000)
      }),
    ]

    unsubs.push(
      window.scNav.onWindowState((s) =>
        useWindowStore.getState().apply({
          pinned: s.pinned,
          hudMode: s.hudMode,
          onTop: s.onTop,
          maximized: s.maximized,
          fullscreen: s.fullscreen,
          placing: s.placing,
          cardAt: s.cardAt,
        }),
      ),
    )
    void window.scNav.getWindowState().then((s) =>
      useWindowStore.getState().apply({
        pinned: s.pinned,
        hudMode: s.hudMode,
        onTop: s.onTop,
        maximized: s.maximized,
        fullscreen: s.fullscreen,
        cardAt: s.cardAt,
      }),
    )
    void window.scNav.getInteractive().then(setInteractive)
    return () => unsubs.forEach((u) => u())
  }, [setHint, setInteractive, setLogStatus, setPlayer])
}
