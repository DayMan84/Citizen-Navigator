import { CabinMark, useAboard } from '@/components/Passengers'
import { goalOf as flightGoal, moodOf } from '@/nav/passengers'
import { QuantumWarp } from './QuantumWarp'
import { ZoneIcons, useZone } from './ZoneMarks'
import { WormholeTunnel } from './WormholeTunnel'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { CARD, RING, STRIP, cardLayout, type Frame, type Strip } from '../../electron/services/cardPlacement'
import { InfoStrip, stripSide } from '@/components/InfoStrip'
import { SpaceView } from '@/components/SpaceView'
import { ApproachView } from '@/components/ApproachView'
import { useApproaches } from '@/store/approachStore'
import { DashCard } from '@/components/DashCard'
import { PanelTrim } from '@/components/PanelTrim'
import { MAP } from '@/nav/dash'
import { themedPath, type Theme } from '@/nav/themes'
import { useDress } from '@/store/cockpitStore'
import { Band } from '@/components/Band'
import { VideoLink, VideoStatic } from '@/components/VideoStatic'
import { BrakeCue } from '@/components/BrakeCue'
import { useWindowStore } from '@/store/windowStore'
import { ringPose } from '@/nav/ringFold'
import { ShipMark, useMarkerIcon } from '@/components/ShipMark'
import { distanceMeters, getBody, type MapPlace } from '@/data/stanton'
import { useTelemetry } from '@/hooks/useTelemetry'
import { useMiniZoom } from '@/hooks/useMiniZoom'
import { useFlightPose } from '@/hooks/useFlightPose'
import { useFold, useHub } from '@/hooks/useFold'
import { useTrip } from '@/hooks/useTrip'
import { useBeside } from '@/hooks/useBeside'
import { PassengerColumn } from '@/components/CardPassengers'
import { usePassengers } from '@/store/passengerStore'
import { cardMove, withPassengers, lerp, nearEdge, type FoldPose } from '@/nav/cardFold'
import { jumpPercent, type Trip } from '@/nav/jump'
import { useBodyTexture } from '@/map/textures'
import { useMappedOre, useMyFinds, useOreHeat, useOreSpots } from '@/components/OreFinder'
import { ENOUGH, OTHERS } from '@/nav/findHeat'
import { useOreFinds } from '@/store/oreFindStore'
import { clusterReadings, shareLabel } from '@/data/ores'
import { FoundOre, OreTint } from '@/map/oreTint'
import { useFogMap } from '@/map/fog'
import { DangerGround } from '@/map/dangerZones'
import { ExpeditionGround } from '@/map/expedition'
import { OperationGround } from '@/map/operation'
import { CardDanger, LOW, useCancellable, useDangerAlert } from '@/components/DangerAlert'
import { Haze } from '@/map/haze'
import { ReliefBall } from '@/map/surfaceRelief'
import { useSurvey } from '@/store/surveyStore'
import { containerForPoint, currentGlobalPosition, globalToLocalKm, isSurfaceOffset } from '@/nav/frames'
import { DISC, arcPath, cardTurn, discGoal, frameFor, globeView, headingOf, toCard, toGlobe, trailScale, type GlobeView } from '@/nav/globeView'
import { currentSystem, currentWorld, resolve } from '@/nav/telemetry'
import { dropOutIn } from '@/nav/dropOut'
import { SkyGate, compassCourse, fixCourse, flying, lineCourse, spaceNav, steerLeg, straightTo, wayHeading } from '@/nav/spaceNav'
import { currentStation, stationAt, stationNear } from '@/nav/station'
import { MODE_LABELS, Settled, formatElapsed, modeOf, rowsFor, type Mode, type Row } from '@/nav/mode'
import { StationHologram, type HologramId } from '@/map/stationHolograms'
import { fixReadout, FIX_LIFE_S, computeNavStatus, estimateMotion, extrapolate, formatEta, goalOf, remainingTargets, shownDistanceM } from '@/nav/liveNav'
import { useNavStore } from '@/store/navStore'
import { formatClock, formatWait, lightChangeS, sunAt, sunDirection } from '@/nav/sun'
import { NightShade } from '@/components/NightShade'
import { useOverlayStore } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'
import { systemName } from '@/data/systems'
import { useTrail } from '@/store/trailStore'

/** Card layout units. The window has the same shape, so everything scales with it. */
const { width: WIDTH, height: HEIGHT } = CARD

const whole = (n: number) => Math.round(n).toLocaleString('en-US')
const metres = (m: number) => (Math.abs(m) < 10_000 ? [whole(m), 'm'] : [(m / 1000).toFixed(1), 'km'])
function far(m: number) {
  if (m < 1000) return [whole(m), 'm']
  if (m < 1e6) return [(m / 1000).toFixed(1), 'km']
  if (m < 1e9) return [whole(m / 1000), 'km']
  return [(m / 1e9).toFixed(1), 'Gm']
}

function useTick(ms: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), ms)
    return () => window.clearInterval(timer)
  }, [ms])
  return now
}

/** How far back the zoom looks. Older trail is still drawn, but may run off the disc. */
const ZOOM_TRAIL_MS = 10 * 60_000

/** Everything the card shows, worked out from telemetry, /showlocation fixes and the route. */
function useCard() {
  const track = useNavStore((s) => s.track)
  const destination = useNavStore((s) => s.destination)
  const waypoints = useNavStore((s) => s.waypoints)
  const gameUnknown = useNavStore((s) => s.gameUnknown)
  const qtPlan = useNavStore((s) => s.qtPlan)
  const current = useTelemetry((s) => s.frame)
  const live = useHub((s) => s.held) ?? current
  const confidence = useTelemetry((s) => s.confidence)
  const measuredAt = useTelemetry(s => s.measuredAt)
  const way = useTelemetry((s) => s.way)
  const drift = useTelemetry((s) => s.drift)
  const fixes = useTrail((s) => s.fixes)
  const fix = useNavStore(s => s.player)
  const autoMode = useOverlayStore((s) => s.autoMode)
  const trip = useTrip((s) => s.trip)
  const systemId = useSystemStore((s) => s.systemId)
  const settled = useHub((s) => s.folded)
  const steady = useRef(new Settled<Mode | null>(800))
  const sky = useRef(new SkyGate())
  const now = useTick(200)
  const beside = useBeside()
  // The passenger flight keeps count of the way to its next sight for longer than the map keeps a position.
  const sightId = usePassengers((s) => (s.trip?.way ? flightGoal(s.trip).id : undefined))
  const sightM = usePassengers((s) => s.trip?.way?.m)

  return useMemo(() => {
    const status = computeNavStatus(track, remainingTargets(waypoints, destination, qtPlan), now)
    // Without a position there are no legs yet, and the next stop is still the first one.
    const next = waypoints[0] ?? destination
    const wormhole = trip?.wormhole
    const quantum = live?.qt?.state === 4 || Boolean(wormhole)
    const last = track[track.length - 1]
    const motion = last ? estimateMotion(track) : null
    const here = last ? extrapolate(last, motion, now) : null
    // The game names the world you are at even when it is not known where on it you are.
    const fixWorld = here ? containerForPoint(here) : null
    // In a jump, the place being left no longer matters.
    const world = quantum ? null : (live && currentWorld(live)) ?? fixWorld
    // Away from the ground, a waypoint is steered for by eye instead of over a map.
    const stop = goalOf(status?.legs ?? [])
    const grounded = Boolean(world && stop?.place?.localKm && stop.place.containerId === world.id && world.id === fixWorld?.id && isSurfaceOffset(stop.place.localKm, world))
    const low = here && !quantum ? sky.current.update(live, world, here, grounded) : true
    // Over the map the way to a place on the same world is the way over its ground. The stops of a jump hang in the sky, and the arrow turned to those as soon as the last stop was reached.
    // To another world it is the destination that counts, as the way round this one is the game's to work out.
    const away = Boolean(world && stop?.place && stop.place.id !== world.id && stop.place.containerId !== world.id && status?.active?.place?.kind === 'orbital-marker')
    const active = here && stop && low && (grounded || away) && !quantum && !qtPlan?.chosen ? straightTo(stop, here, now) : status?.active
    const place = wormhole ? undefined : quantum ? resolve(live?.qt?.target) : active?.place ?? (next ? getBody(next.id) : undefined)
    const station = quantum ? null : live?.locations.length ? currentStation(live) : here ? stationNear(here, now) : null

    // With no world underfoot, show the one being flown to.
    const host = place?.kind === 'planet' || place?.kind === 'moon' ? place : place?.containerId ? getBody(place.containerId) : undefined
    const hostWorld = host?.kind === 'planet' || host?.kind === 'moon' ? host : undefined
    const body: MapPlace | undefined = world ?? hostWorld
    const local = here && world && world.id === fixWorld?.id ? globalToLocalKm(here, world, now) : null
    const player = local ? toGlobe(local) : null
    // Just after a jump the place may be on any side of the ship, so no arrow leads to it. The last stretch to a landing is flown by eye.
    const gapM = here && active?.place && low && !quantum && live && drift ? distanceMeters(here, currentGlobalPosition(active.place, now)) : null
    const within = gapM != null && drift! > 1000 && gapM <= drift! ? gapM + drift! : null
    const target = within == null && body && place && hostWorld?.id === body.id && place.id !== body.id
      ? toGlobe(globalToLocalKm(currentGlobalPosition(place, now), body, now))
      : null

    // A place on another world has no spot on this one, but the way to it still has a direction over the ground.
    const beyond = !target && world && player && place && !quantum && low && hostWorld?.id !== world.id && place.kind !== 'star'
      ? toGlobe(globalToLocalKm(currentGlobalPosition(place, now), world, now)) : null

    // The other ways the player is going, on the same world.
    const others = body && player ? beside.flatMap(({ place: p, name, colour }) => {
      if (p.containerId !== body.id || p.id === place?.id) return []
      const there = currentGlobalPosition(p, now)
      return [{ id: p.id, name, colour, point: toGlobe(globalToLocalKm(there, body, now)), metres: distanceMeters(here!, there) }]
    }) : []

    const flight = live?.flight
    // Above the air the game sends a heading of zero.
    const heading = flight && flight.altitude == null ? (here && fixWorld ? wayHeading(here, fixWorld, way, now) : null) : flight?.heading ?? (last?.localKm && local && motion ? headingOf(local, motion.velocity) : null)
    const speed = quantum ? trip?.speed ?? null : flight?.speed ?? motion?.speedMps ?? null
    const fresh = fix?.label !== 'LAST KNOWN' && (live
      ? confidence === 'FIXED' || confidence === 'TRACKING' || confidence === 'QUANTUM'
      : Boolean(status && status.fixAgeSeconds < FIX_LIFE_S))
    const exact = fresh && (live ? confidence === 'FIXED' : Boolean(status && status.fixAgeSeconds < 10))

    const mode = steady.current.update(live ? (wormhole ? 'wormhole' : modeOf(live, Boolean(station))) : null, now)
    const inSystem = live && currentSystem(live)
    const elsewhere = Boolean(inSystem && inSystem !== systemId)
    const steer = here && !low && !elsewhere && flying(mode) ? steerLeg(status?.legs ?? [], here, now, qtPlan?.chosen) : null
    // Reaching the station you were going to shows the station itself.
    const arrived = Boolean(station && steer?.leg.place && stationAt(steer.leg.place)?.name === station.name)
    let space = null
    if (here && steer && !arrived) {
      const course = !flight ? fixCourse(fixes, steer.leg.place, now)
        : flight.altitude != null ? fixWorld && compassCourse(here, fixWorld, flight, now, true)
        : way ? { ...lineCourse(way.dir, way.at, way.by)!, held: way.until != null && now - way.until < 2000 } : null
      space = spaceNav(here, steer, course, now, live ? drift : 0)
    }
    const leg = space ? steer!.leg : active
    // On a jump that passes a destination in open space, count down to the moment to leave it.
    const goal = goalOf(status?.legs ?? [])
    const bound = quantum && !wormhole ? resolve(live?.qt?.target) : undefined
    const dropIn = bound && here && confidence === 'QUANTUM' && goal && goal.id !== bound.id && !goal.place?.qtMarker
      ? dropOutIn(here, currentGlobalPosition(bound, now), goal.place ? currentGlobalPosition(goal.place, now) : goal.position, trip?.speed ?? null)
      : null

    const sun = local && world ? sunAt(local, world, now) : null
    const change = sun ? lightChangeS(local!, world!, heading, flight?.landed ? 0 : speed, now) : null

    const row = (title: string, [value, unit]: string[]): Row => ({ title, value, unit })
    let height: Row
    if (quantum) height = row('QT ETA', [formatEta(live?.qt?.eta ?? null)])
    else if (flight && flight.radar >= 0) height = row('HEIGHT AGL', metres(flight.radar))
    else if (status?.altitudeKm != null) height = row('ALTITUDE', metres(status.altitudeKm * 1000))
    else height = world ? row('HEIGHT AGL', ['—']) : row('ETA', [formatEta(status?.etaSeconds ?? null)])
    // Settled in at a station or city, the way to the next place can wait until leaving.
    const distance = wormhole ? null : quantum && live?.qt?.remaining != null ? live.qt.remaining : settled || space?.near != null || within != null ? null : shownDistanceM(leg, world?.id, live?.flight?.radar) ?? (!here && next && next.id === sightId ? sightM ?? null : null)

    return {
      /** The map is on another star system, so nothing around the player is on it. */
      wrongMap: inSystem && inSystem !== systemId ? [`IN ${systemName(inSystem).toUpperCase()}`, `Map shows ${systemName(systemId)}`] : null,
      body, player, target: target ?? beyond, beyond: Boolean(beyond), others, heading,
      /** Flying high over the map, where only readings tell the direction. */
      blind: Boolean(flight && flight.altitude == null && !flight.landed && player && target && heading == null),
      speed, sun, change, station: space ? null : station, space, now, dropIn,
      radar: flight?.radar,
      mode: autoMode ? mode : null,
      /** Metres it is away at most, when it can't be said in which direction. */
      within,
      unplaced: world && !player ? world.name : null,
      name: quantum ? trip?.name ?? undefined : leg?.name ?? next?.name ?? (gameUnknown ? 'Set in the game' : undefined),
      trip,
      /** What to slow down for. Not on a jump, nor for a world as a whole from far off. */
      ahead: quantum || !leg ? null : { id: leg.id, metres: distance },
      position: fixReadout(now,fix,live ? confidence : undefined,measuredAt),
      signal: !here && !live ? 'none' : fresh ? 'good' : 'rough',
      rows: rowsFor(autoMode ? mode : null, {
        frame: live, heading, speed, height,
        inside: wormhole && Math.max(0, now - wormhole.since) / 1000,
        distance: distance == null ? null : row('DISTANCE', far(distance)),
      }),
      about: distance != null && !exact,
    }
  }, [track, destination, waypoints, qtPlan, live, confidence, now, autoMode, trip, measuredAt, fix, systemId, settled, way, drift, fixes, beside, sightId, sightM, gameUnknown])
}

/** Splits a long name over two lines at the space nearest its middle. */
function twoLines(name: string) {
  if (name.length <= 17) return [name]
  const spaces = [...name.matchAll(/ /g)].map((m) => m.index)
  if (!spaces.length) return [name]
  const cut = spaces.reduce((a, b) => (Math.abs(b - name.length / 2) < Math.abs(a - name.length / 2) ? b : a))
  return [name.slice(0, cut), name.slice(cut + 1)]
}

/** Keep the destination and progress centred as a single block, even with wrapped names. */
function TripPanel({ trip, name, dropIn }: { trip: Trip | null; name: string | null; /** Seconds until the jump passes the destination. */ dropIn: number | null }) {
  const lines = twoLines(name || (trip?.wormhole ? 'Wormhole' : 'Unknown'))
  const jumping = trip?.travelling
  const wormhole = trip?.wormhole
  // The count goes on between readings.
  const now = useTick(wormhole ? 250 : 60_000)
  const top = DISC.y - (jumping ? 9 : -14) - (lines.length - 1) * 15
  return (
    <g key={name} className="card-trip card-swap" textAnchor="middle"
      stroke="#020711" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
      {wormhole && name && <text x={DISC.x} y={top - 28} fontSize={14} fontWeight={600} letterSpacing={2} fill="#d9b8ff">WORMHOLE TO</text>}
      {!jumping && <text x={DISC.x} y={top - 28} fontSize={14} fontWeight={600} letterSpacing={2} fill="#7fd3f5">DESTINATION</text>}
      {lines.map((line, i) => (
        <text key={i} x={DISC.x} y={top + i * 30} fontSize={27} fontWeight={600} fill="#fff"
          textLength={line.length > 15 ? 230 : undefined} lengthAdjust="spacingAndGlyphs">{line}</text>
      ))}
      {jumping && (
        <text x={DISC.x} y={top + (lines.length - 1) * 30 + 43} fontSize={36} fontWeight={600}
          fill={wormhole ? '#d9b8ff' : '#8aeaff'}>{wormhole ? formatElapsed(Math.max(0, now - wormhole.since) / 1000) : `${jumpPercent(trip.progress)}%`}</text>
      )}
      {jumping && dropIn != null && (
        <text x={DISC.x} y={top + (lines.length - 1) * 30 + 72} fontSize={18} fontWeight={600} letterSpacing={0.6} fill="#ffb02e">
          {dropIn < 1.5 ? 'DROP OUT NOW' : `DROP OUT IN ${formatEta(dropIn)}`}
        </text>
      )}
    </g>
  )
}

/** Points the disc's camera straight down. It only draws when the view changes, to stay out of the game's way. */
function GlobeCamera({ view }: { view: GlobeView }) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    camera.position.copy(view.centre).multiplyScalar(2.5)
    camera.up.copy(view.north)
    camera.lookAt(0, 0, 0)
    camera.zoom = (view.scale * size.width) / (DISC.r * 2)
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, view, size, invalidate])
  return null
}

function GlobeSurface({ body, view }: { body: MapPlace; view: GlobeView }) {
  const shade = useOverlayStore((s) => s.showNightShade)
  // The shadow creeps, so moving it every few seconds is plenty.
  const slow = Math.floor(useTick(5000) / 5000) * 5000
  const sun = useMemo(() => {
    const v = shade ? sunDirection(body, slow) : null
    return v && toGlobe(v)
  }, [body, shade, slow])
  const hiRes = useOverlayStore((s) => s.hiResTextures)
  const relief = useOverlayStore((s) => s.showRelief)
  const air = useOverlayStore((s) => s.showAtmosphere)
  const kind = body.texture ?? 'rocky'
  const heat = useOreHeat(body.id)
  const finds = useOreSpots(body.id)
  const map = useBodyTexture(kind, body.id, hiRes ? '8k' : 'standard')
  const fog = useFogMap(body)
  const survey = useSurvey((s) => (s.shown ? s.rev : -1))
  const invalidate = useThree((s) => s.invalidate)
  // Painted maps finish in slices, so look again for a moment after they arrive.
  useEffect(() => {
    invalidate()
    const timers = [200, 800, 2000, 4000].map((ms) => window.setTimeout(invalidate, ms))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [map, survey, invalidate])
  // Lit from the upper left of the card, whichever way the globe is turned. With the night side shown,
  // the light is nearly head-on instead, or its shadow would look like night.
  const slant = sun ? 0.5 : 1.5
  const light = view.centre.clone().multiplyScalar(1.6).addScaledVector(view.north, slant).addScaledVector(view.east, -slant)
  return (
    <>
      <ambientLight intensity={sun ? 2 : 0.85} />
      <directionalLight position={light} intensity={sun ? 3 : 2.1} color="#fff6e8" />
      <ReliefBall bodyId={body.id} radius={1} map={map} kind={kind} enabled={relief} evenLight fog={fog} />
      {/* Zoomed in on a trail, the ground matters more than the view from orbit. */}
      {air && body.atmosphere && body.haze && <Haze radius={1} color={body.atmosphere} amount={view.scale > DISC.r * 3 ? body.haze * 0.4 : body.haze} />}
      {heat?.zones && <OreTint bodyId={body.id} radius={1} color={heat.color} fog={fog} />}
      {/* Close in, one shaded area can fill the disc, so let the ground show through. */}
      {finds.length > 0 && <FoundOre finds={finds} radius={1} opacity={view.scale > DISC.r * 3 ? 0.3 : 0.6} />}
      <DangerGround bodyId={body.id} bodyKm={body.radiusKm ?? 1000} radius={1} />
      <OperationGround bodyId={body.id} bodyKm={body.radiusKm ?? 1000} radius={1} />
      <ExpeditionGround bodyId={body.id} bodyKm={body.radiusKm ?? 1000} radius={1} />
      {sun && <NightShade sun={sun} />}
    </>
  )
}

/** Straight on, with room round the model for its name. */
const STATION_VIEW = globeView(new THREE.Vector3(0, 0, 1), DISC.r * 0.8)

/** A still projection of the station the player is at. */
function StationModel({ id }: { id: HologramId }) {
  const shown = useRef(0)
  // Levski hangs from its hangars down a long shaft, so it sits higher and smaller.
  const deep = id === 'levski'
  return (
    <group position={[0, deep ? 0.35 : 0, 0]}>
      <StationHologram id={id} viewDistance={2.5} radius={deep ? 0.7 : 1.6} shown={shown} highlight={0} />
    </group>
  )
}

const POINTS = Array.from({ length: 72 }, (_, i) => i * 5)

/** Compass ring for a world, with `turn` degrees at the top. The letters move round it but stay upright, and step inside it to pass over the line of text at the bottom, `text` wide. */
function Ring({ turn, text = 0 }: { turn: number; text?: number }) {
  return (
    <g>
      <circle cx={DISC.x} cy={DISC.y} r={169} fill="none" stroke="#c9d2da" strokeOpacity={0.75} strokeWidth={1.2} />
      {POINTS.map((deg) => {
        const main = deg % 90 === 0
        const reach = main ? 10 : deg % 15 === 0 ? 6 : 3.5
        return (
          <line
            key={deg}
            x1={DISC.x} x2={DISC.x} y1={DISC.y - 169} y2={DISC.y - 169 - reach}
            transform={`rotate(${deg - turn} ${DISC.x} ${DISC.y})`}
            stroke="#dfe6ec" strokeOpacity={main ? 1 : 0.7} strokeWidth={main ? 2 : 1.1}
          />
        )
      })}
      {['N', 'E', 'S', 'W'].map((letter, i) => {
        const a = THREE.MathUtils.degToRad(i * 90 - turn)
        const inside = text && Math.cos(a) < 0 ? 1 - THREE.MathUtils.smoothstep(Math.abs(Math.sin(a) * 188), text / 2 + 8, text / 2 + 24) : 0
        return (
          <text key={letter} x={DISC.x + Math.sin(a) * (188 - 33 * inside)} y={DISC.y - Math.cos(a) * (187 - 33 * inside) + 7} textAnchor="middle" fontSize={20} fontWeight={600} fill="#fff"
            stroke="#04080d" strokeOpacity={0.8 * inside} strokeWidth={4 * inside} paintOrder="stroke" strokeLinejoin="round">{letter}</text>
        )
      })}
    </g>
  )
}

/** Vertical speed, with the arrow for climbing or sinking lit. Red when the ground is less than eight seconds away. */
function ClimbMark() {
  const on = useOverlayStore((s) => s.showClimb)
  const flight = useTelemetry((s) => s.frame?.flight)
  if (!on || !flight || flight.altitude == null) return null
  const { climb, radar, landed } = flight
  const danger = !landed && climb < -2 && radar >= 0 && radar < -climb * 8
  const up = climb >= 0.5
  const down = climb <= -0.5
  const sink = danger ? '#ff5a4f' : '#ffb02e'
  const size = Math.abs(climb)
  return (
    <g className="card-climb">
      <path d="M405 346L414 359H396Z" fill={up ? '#27e03a' : 'none'} stroke={up ? '#27e03a' : '#7b858e'} strokeWidth={1.6} strokeLinejoin="round" />
      <text x={414} y={377} textAnchor="end" fontSize={15} fontWeight={600} fill={up ? '#27e03a' : down ? sink : '#fff'}>
        {size < 0.5 ? '0' : size < 10 ? size.toFixed(1) : whole(size)}
        <tspan dx={3} fontSize={10.5} fontWeight={500}>m/s</tspan>
      </text>
      <path d="M405 398L414 385H396Z" fill={down ? sink : 'none'} stroke={down ? sink : '#7b858e'} strokeWidth={1.6} strokeLinejoin="round" />
    </g>
  )
}

const RAYS = Array.from({ length: 8 }, (_, i) => i * 45)

/** The sun's direction on the compass ring. Hollow while it is below the horizon, when it points the short way to daylight. */
function SunMark({ bearing, up }: { bearing: number; up: boolean }) {
  const a = THREE.MathUtils.degToRad(bearing)
  const colour = up ? '#ffd35a' : '#9db8ff'
  return (
    <g className="card-sunmark" transform={`translate(${DISC.x + Math.sin(a) * 169} ${DISC.y - Math.cos(a) * 169})`}>
      <circle r={13} fill="#0a0f15" fillOpacity={0.9} />
      <circle r={5.5} fill={up ? colour : 'none'} stroke={colour} strokeWidth={2} />
      {RAYS.map((r) => <line key={r} y1={-8.5} y2={-11.5} transform={`rotate(${r})`} stroke={colour} strokeWidth={2} strokeLinecap="round" />)}
    </g>
  )
}

/**
 * The chosen ore, its share here, and its scanner signature for one rock and for each size of cluster.
 * Its colour also rings the globe where its places are not known. Away from any world there is no share to give.
 */
function OreMark({ bodyId, corner = false }: { bodyId?: string; /** On the round card: stacked up from its bottom left corner. */ corner?: boolean }) {
  const ore = useMappedOre()
  const heat = useOreHeat(bodyId ?? '')
  const finds = useMyFinds(bodyId ?? '')
  if (!ore) return null
  const absent = heat === null
  const x = corner ? -46 : 20
  const y = corner ? [480, 463, 447] : [66, 84, 99]
  return (
    <>
      {heat && !heat.zones && finds.length < ENOUGH && <circle className="card-ore-ring" cx={DISC.x} cy={DISC.y} r={164} fill="none" stroke={heat.color} strokeWidth={5} />}
      <text className="card-ore" x={x} y={y[0]} fontSize={12} fontWeight={600} fill={heat?.color ?? '#a3adb6'}>
        {absent ? `No ${ore.name}` : heat ? `${ore.name} ${shareLabel(heat)}` : ore.name}
      </text>
      {!absent && ore.signature && <text className="card-signature" x={x} y={y[1]} fontSize={14} fontWeight={700} fill="#fff">{ore.signature}</text>}
      {!absent && clusterReadings(ore).map((r, i) => (
        <text key={r.rocks} className="card-signature" x={x} y={y[2] + i * (corner ? -13 : 13)} fontSize={11} fontWeight={600} fill="#c9d2da">×{r.rocks} {r.reading}</text>
      ))}
    </>
  )
}

type OtherPlace = CardData['others'][number] & { at: NonNullable<ReturnType<typeof discGoal>> }
type NameBox = { /** Middle of the text. */ x: number; y: number; /** Half its width and height. */ half: number; high: number }
/** Gives the other places a name beside their mark, clear of the names that are there already. */
function placeNames(places: OtherPlace[], taken: NameBox[]) {
  const boxes = [...taken]
  return places.map((o) => {
    const [value, unit] = far(o.metres)
    const text = `${o.name.length > 16 ? o.name.slice(0, 15) + '…' : o.name} ${value} ${unit}`
    const half = text.length * 3.7
    const at = (y: number): NameBox => {
      // The disc is narrower away from its middle.
      const room = Math.max(0, Math.sqrt(Math.max(0, DISC.r ** 2 - (Math.abs(y - DISC.y) + 8) ** 2)) - 6 - half)
      return { x: THREE.MathUtils.clamp(o.at.x, DISC.x - room, DISC.x + room), y, half, high: 8 }
    }
    const free = (b: NameBox) => boxes.every((t) => Math.abs(t.x - b.x) >= t.half + b.half || Math.abs(t.y - b.y) >= t.high + b.high)
    const inward = o.at.y < DISC.y ? 1 : -1
    const box = [20, 38, 56, 74, 92].map((d) => at(o.at.y + inward * d)).find(free) ?? at(o.at.y + inward * 20)
    boxes.push(box)
    return { ...o, text, label: box }
  })
}

/** Somewhere else the player is going, smaller than the place the route leads to. */
function OtherMark({ colour, at, text, label }: ReturnType<typeof placeNames>[number]) {
  return (
    <g className="card-other">
      {at.edge
        ? <path d="M0 -9L7 6L0 3L-7 6Z" fill={colour} stroke="#06222b" strokeWidth={2} transform={`translate(${at.x} ${at.y}) rotate(${Math.atan2(at.y - DISC.y, at.x - DISC.x) * 180 / Math.PI + 90})`} />
        : <rect x={at.x - 6} y={at.y - 6} width={12} height={12} transform={`rotate(45 ${at.x} ${at.y})`} fill="#06222b" fillOpacity={0.75} stroke={colour} strokeWidth={2.5} />}
      <text x={label.x} y={label.y + 4.5} textAnchor="middle" fontSize={13} fontWeight={600} fill={colour} stroke="#04080d" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">{text}</text>
    </g>
  )
}

/** What the last press of the ore hotkeys did. */
function OreNote({ small }: { small?: boolean }) {
  const note = useOreFinds((s) => s.note)
  const held = useCancellable()
  // The report that can be cancelled is drawn in the same place.
  if (!note || held) return null
  const width = Math.min(312, note.text.length * 7.4 + 28)
  return (
    <g className="card-ore-note" transform={small ? LOW : undefined}>
      <rect x={DISC.x - width / 2} y={DISC.y - 114} width={width} height={28} rx={6} fill="#0a0f15" fillOpacity={0.95} stroke={note.good ? '#27e03a' : '#ffb02e'} strokeOpacity={0.8} />
      <text x={DISC.x} y={DISC.y - 95} textAnchor="middle" fontSize={14} fontWeight={600} fill="#fff" textLength={width < 312 ? undefined : 296} lengthAdjust="spacingAndGlyphs">{note.text}</text>
    </g>
  )
}

/** Dividers of the folded panel, which come in as it settles: between the readouts, and where it meets the strip. */
function FoldLines({ pose, side, theme }: { pose: FoldPose; side: Strip; theme: Theme }) {
  const shown = side === 'off' ? Math.max(0, pose.small * 5 - 4) : pose.merged
  if (!shown) return null
  const line = (key: string, x1: number, y1: number, x2: number, y2: number) => <line key={key} x1={x1} x2={x2} y1={y1} y2={y2} stroke={theme.line} strokeOpacity={0.4 * shown} />
  const { panel, cells } = pose
  const half = cells[0].width / 2
  const beside = side === 'left' || side === 'right'
  const seam = side === 'right' ? CARD.width + STRIP.gap : side === 'left' ? -STRIP.gap : side === 'top' ? -STRIP.gap : CARD.height + STRIP.gap
  return (
    <g className="card-fold-lines">
      {cells.slice(1).map((c, i) => beside
        ? line(String(i), c.x - half + 14, c.y - 53.5, c.x + half - 14, c.y - 53.5)
        : line(String(i), c.x - half, c.y - 18, c.x - half, c.y + 18))}
      {side !== 'off' && (beside ? line('seam', seam, 14, seam, panel.height - 14) : line('seam', 14, seam, panel.width - 14, seam))}
    </g>
  )
}

/** Compact in-flight card shown in game mode. It never takes mouse input: clicks go to the game. */
export function GameCard({ hotkey, placing = false }: { hotkey: string; /** Being moved or resized, which needs the whole card. */ placing?: boolean }) {
  const card = useCard()
  const { style } = useDress()
  if (style === 'dash') return <DashCard card={card} hotkey={hotkey} placing={placing} />
  return <FlightCard card={card} hotkey={hotkey} placing={placing} />
}

export type CardData = ReturnType<typeof useCard>

// Keep a full-size drawing buffer through the fold. While hidden, ignore position ticks
// but prepare a different body or station before the card opens again.
const DiscCanvas = memo(function DiscCanvas({ body, station, view }: {
  body: CardData['body']; station: CardData['station']; view: GlobeView; hidden: boolean
}) {
  return (
    <Canvas
      orthographic
      // Measured without the fold's scaling, or the globe would stay small after opening.
      resize={{ offsetSize: true }}
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ position: [0, 0, 2.5], near: 0.5, far: 5, zoom: 100 }}
      gl={{ antialias: true, alpha: true }}
    >
      <GlobeCamera view={station ? STATION_VIEW : view} />
      {station ? <StationModel key={station.model} id={station.model} /> : body && <GlobeSurface body={body} view={view} />}
    </Canvas>
  )
}, (a, b) => a.body === b.body && a.station?.model === b.station?.model &&
  ((a.hidden && b.hidden) || a.view === b.view))

/** A view changes when the subject or readout layout changes, never on a speed or position tick. */
export function cardSceneKey(card: CardData, station: CardData['station']) {
  if (card.trip?.travelling) return card.trip.wormhole ? 'wormhole' : 'quantum'
  return JSON.stringify([Boolean(card.space), station?.name ?? card.body?.id, card.mode,
    card.trip?.travelling, card.trip?.name ?? card.name, card.rows.map(r => r.title)])
}

type CardView = { card: CardData; station: CardData['station'] }

/** Quantum and location changes belong inside the disc. Only boarding or leaving a
 * vehicle changes the frame. A readout change alone needs no scene animation. */
export function cardTransition(from: CardView, to: CardView) {
  const jumping = (v: CardView) => v.card.trip?.travelling || v.card.mode === 'quantum'
  if (!jumping(from) && !jumping(to)) {
    const onFoot = (mode: Mode | null) => mode?.startsWith('foot-')
    const driving = (mode: Mode | null) => mode === 'vehicle' || mode === 'vehicle-planet' ||
      mode === 'flight' || mode === 'landed' || mode === 'space'
    if ((onFoot(from.card.mode) && driving(to.card.mode)) ||
        (driving(from.card.mode) && onFoot(to.card.mode))) return 'boarding'
  }
  if (Boolean(from.card.trip?.wormhole) !== Boolean(to.card.trip?.wormhole) ||
      Boolean(from.card.trip?.travelling) !== Boolean(to.card.trip?.travelling) ||
      Boolean(from.card.space) !== Boolean(to.card.space) ||
      from.station?.name !== to.station?.name || from.card.body?.id !== to.card.body?.id) return 'disc'
  return undefined
}

function useCardScene(next: CardData, showStation: boolean, enabled: boolean) {
  const station = showStation ? next.station : null
  const scene = cardSceneKey(next, station)
  const [visible, setVisible] = useState(scene)
  const last = useRef({ card: next, station })
  // Telemetry can drop quantum before reporting the new location. Allow that gap,
  // then keep mode/readout updates from interrupting the arrival animation.
  const jumpUntil = useRef(0)
  const subject = next.space ? undefined : station?.name ?? next.body?.id
  const [arrival, setArrival] = useState<string>()
  const [link, setLink] = useState(false)
  const arriving = enabled && Boolean(arrival && subject === arrival && !next.trip?.travelling)
  const exiting = enabled && visible !== scene && !arriving
    ? cardTransition(last.current, { card: next, station }) : undefined
  useEffect(() => {
    if (!exiting) last.current = { card: next, station }
  }, [exiting, next, station])
  useEffect(() => {
    if (!arrival) return
    if (!arriving) return setArrival(undefined)
    const timer = window.setTimeout(() => setArrival(undefined), 1600)
    return () => window.clearTimeout(timer)
  }, [arrival, arriving])
  useEffect(() => {
    if (visible === scene) return
    if (!exiting) {
      if (!enabled || arriving) jumpUntil.current = 0
      setVisible(scene)
      return
    }
    const timer = window.setTimeout(() => {
      const tunnel = visible === 'quantum' || visible === 'wormhole'
      if (tunnel) {
        jumpUntil.current = performance.now() + 3000
        setLink(visible === 'wormhole')
      }
      if (scene !== 'quantum' && scene !== 'wormhole' && subject && performance.now() < jumpUntil.current) {
        setArrival(subject)
        jumpUntil.current = 0
      }
      setVisible(scene)
    }, 240)
    return () => window.clearTimeout(timer)
  }, [scene, visible, enabled, subject, arriving, exiting])
  return { ...(exiting ? last.current : { card: next, station }), exiting, arriving, link: arriving && link }
}

/** A supplied fold state runs the renderer in preview mode, independent of live navigation. */
export function FlightCard({ card: incoming, hotkey = '', placing = false, demo, piece = false }: {
  card: CardData
  /** Only the map, as one of the separate pieces. */
  piece?: boolean
  hotkey?: string
  placing?: boolean
  demo?: { folded: boolean; replay?: number }
}) {
  const preview = demo !== undefined
  const fill = useOverlayStore((s) => s.gameCardOpacity)
  const mode = useOverlayStore((s) => s.followHeading)
  const showTrail = useOverlayStore((s) => s.showTrail) && !preview
  const showFixMarkers = useOverlayStore((s) => s.showFixMarkers) && !preview
  const trailColor = useOverlayStore((s) => s.trailColor)
  const showSun = useOverlayStore((s) => s.showSun)
  const showStation = useOverlayStore((s) => s.showStation)
  const line = useTrail((s) => s.line)
  const fixes = useTrail((s) => s.fixes)
  const strip = useOverlayStore(stripSide)
  const side = piece ? 'off' : strip
  const dress = useDress()
  const ring = !piece && dress.style === 'ring'
  const theme = dress.theme
  const motion = useOverlayStore((s) => s.cardMotion) || preview
  const hub = useHub((s) => s.folded)
  const compact = useOverlayStore((s) => s.compactAtHubs)
  // A warning needs the open card, and so does an approach.
  const landing = useApproaches((s) => Boolean(s.guidance?.near && s.guidance.phase !== 'landed'))
  const danger = useDangerAlert()
  // The passengers' mood stays in sight for the whole flight.
  const aboard = useAboard()
  const inCard = usePassengers((s) => Boolean(s.inCard)) && !preview && !piece
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const fold = useFold(demo?.folded ?? (!piece && hub && compact && !placing && !danger && !landing && !aboard), motion, ring ? 1.6 : 1)
  const { card, station, exiting, arriving, link } = useCardScene(incoming, preview || showStation, motion && !reduced.matches && fold === 0)
  const space = card.trip?.travelling ? null : card.space
  const sun = showSun && !station && !space && !card.trip?.travelling ? card.sun : null
  const edge = preview ? 'bottom' : nearEdge(window)
  const along = useWindowStore((s) => s.cardAt)
  const ringed = ring ? ringPose(fold, preview ? 0.5 : placing ? 0 : along, edge) : null
  // The round card keeps the globe's place in the rectangle's own units, and bends its readouts itself.
  const pose = ringed
    ? { ...cardMove(0, 'off', edge), disc: ringed.video && lerp(0.55, 1, ringed.video), marks: ringed.marks }
    : cardMove(fold, side, edge)
  const column = inCard && !ring
  const frame: Frame = column ? `${side}+pax` : side
  const plate = piece ? { ...pose.panel, width: MAP.width } : column ? withPassengers(pose.panel) : pose.panel
  const whole = column ? withPassengers(pose.whole) : pose.whole
  const icon = useMarkerIcon()
  const zone = useZone(preview)
  const mood = !preview && aboard ? moodOf(aboard) : null
  const guidance = useApproaches((s) => s.guidance)
  const approach = !preview && guidance?.near && !card.trip?.travelling ? guidance : null
  const markerColor = useOverlayStore((s) => s.markerColor)
  const root = useRef<HTMLDivElement>(null)
  const replay = demo?.replay
  useEffect(() => {
    if (!replay || reduced.matches) return
    const animation = root.current?.animate([
      { opacity: 0, scale: '0.78' }, { opacity: 1, scale: '1' },
    ], { duration: 720, easing: 'cubic-bezier(.2,.75,.25,1)' })
    return () => animation?.cancel()
  }, [replay, reduced])
  const layout = ringed
    ? { width: placing ? RING.size : RING.line, height: RING.size, card: { x: ringed.centre.x - DISC.x, y: ringed.centre.y - DISC.y } }
    : piece ? { ...MAP, card: { x: 0, y: 0 } } : cardLayout(frame)
  const box = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({
    left: `${(x / layout.width) * 100}%`, top: `${(y / layout.height) * 100}%`,
    width: `${(width / layout.width) * 100}%`, height: `${(height / layout.height) * 100}%`,
  })
  const [showHint, setShowHint] = useState(true)
  useEffect(() => {
    if (!hotkey) return
    setShowHint(true)
    const timer = window.setTimeout(() => setShowHint(false), 7000)
    return () => window.clearTimeout(timer)
  }, [hotkey])

  const bodyId = card.body?.id
  const visual = useFlightPose(bodyId,card.player,card.heading,card.body?.radiusKm ?? 1000,
    motion && !station && fold < 1 && !card.trip?.travelling)
  const risk = useTelemetry(s => preview ? null : s.drift)
  const course = useTelemetry(s => preview ? null : s.course)
  const heat = useOreHeat(bodyId ?? '')
  // Zoomed in on a trail, the whole disc can lie inside one ore zone, so the ore map keeps the globe in view.
  const zoomToTrail = useOverlayStore((s) => s.zoomToTrail) && !heat?.zones
  const recent = useMemo(() => {
    if (!zoomToTrail) return []
    const since = Date.now() - ZOOM_TRAIL_MS
    return [...(showTrail ? line : []), ...(showFixMarkers ? fixes : [])]
      .flatMap((p) => (p.at >= since && p.localKm && p.containerId === bodyId ? [toGlobe(p.localKm)] : []))
  }, [line, fixes, bodyId, showTrail, showFixMarkers, zoomToTrail])

  const zoomByHeight = useOverlayStore(s => s.zoomByHeight)
  const radiusKm = card.body?.radiusKm ?? 1000
  const normal = useMemo(() => {
    const spot = card.beyond ? null : card.target
    const frame = frameFor(visual.player, spot, radiusKm)
    if (visual.player && !spot) frame.scale = trailScale(visual.player, recent, radiusKm)
    return frame
  }, [visual.player, card.target, card.beyond, radiusKm, recent])
  const canZoom = Boolean(!preview && !placing && !station && !space && !card.trip?.travelling &&
    fold === 0 && visual.player && bodyId && card.body?.radiusKm)
  const { scale, mode: zoomMode } = useMiniZoom(bodyId, radiusKm, normal.scale,
    zoomByHeight ? card.radar : null, canZoom, motion && !reduced.matches && fold === 0)
  const { view, turn } = useMemo(() => {
    const centre = normal.centre.clone()
    if (visual.player) {
      if (zoomMode) centre.copy(visual.player)
      else {
        // Zoom back out before moving the player towards the edge of a route view.
        const distance = centre.distanceTo(visual.player) * scale
        if (distance > DISC.r * 0.65) centre.lerp(visual.player, 1 - DISC.r * 0.65 / distance).normalize()
      }
    }
    const turn = cardTurn(mode, visual.heading, globeView(centre, scale), visual.player, card.target)
    return { view: globeView(centre, scale, turn), turn }
  }, [normal, scale, zoomMode, mode, visual, card.target])

  // The approach is drawn with the ship's heading at the top.
  const ringTurn = approach ? card.heading ?? 0 : turn
  const at = visual.player && toCard(view, visual.player)
  const goal = card.target && toCard(view, card.target)
  const path = useMemo(() => (visual.player && card.target ? arcPath(view, [visual.player, card.target]) : ''), [card, view, visual])

  // Only the part of the trail on the world being shown.
  const stretches = useMemo(() => {
    const runs: THREE.Vector3[][] = []
    if (!showTrail) return runs
    let open = false
    for (const p of line) {
      const here = p.localKm && p.containerId === bodyId
      if (here && (p.start || !open)) runs.push([])
      if (here) runs.at(-1)!.push(toGlobe(p.localKm!))
      open = Boolean(here)
    }
    return runs
  }, [line, bodyId, showTrail])
  const spots = useMemo(
    () => (showFixMarkers ? fixes.flatMap((p) => (p.localKm && p.containerId === bodyId ? [toGlobe(p.localKm)] : [])) : []),
    [fixes, bodyId, showFixMarkers],
  )
  const finds = useOreSpots(bodyId ?? '')
  const found = useMemo(() => finds.map((f) => ({ ...toCard(view, toGlobe(f.localKm)), mine: f.mine })).filter((p) => p.front), [finds, view])
  const trail = useMemo(() => stretches.map((run) => arcPath(view, run)).join(''), [stretches, view])
  const dots = useMemo(() => spots.map((p) => toCard(view, p)).filter((p) => p.front), [spots, view])

  const label = card.name && card.name.length > 20 ? card.name.slice(0, 19) + '…' : card.name
  const pinned = discGoal(goal, card.beyond)
  const labelText = label && !pinned ? `◇ ${label}` : label
  const labelWidth = (labelText?.length ?? 0) * 8.6 + 20
  const labelX = THREE.MathUtils.clamp(pinned ? pinned.x + 10 : DISC.x, DISC.x - 150 + labelWidth / 2, DISC.x + 156 - labelWidth / 2)
  const labelY = pinned ? (pinned.y > DISC.y - 105 ? pinned.y - 44 : pinned.y + 18) : DISC.y + 118
  const others = placeNames(card.others.flatMap((o) => { const at = discGoal(toCard(view, o.point)); return at ? { ...o, at } : [] }),
    pinned ? [{ x: labelX, y: labelY + 14, half: labelWidth / 2, high: 16 }, { x: pinned.x, y: pinned.y, half: 10, high: 10 }] : [])
  const dot = card.position.color
  const travelling = card.trip?.travelling
  const message = travelling || space ? null : card.signal === 'none'
    ? ['NO POSITION YET', 'Connect telemetry or use /showlocation']
    : !card.body && !station && !card.trip && !card.name ? card.wrongMap ?? ['OPEN SPACE', 'No route set'] : null
  const showDisc = Boolean(!travelling && !space && (card.body || station) && pose.disc)
  // The game's own destination first, then the one set on our map.
  const heading = travelling || (!message && !space && !card.body && !station)

  // The round card has no corners to hold these, so they sit outside the ring where its box has room.
  const corner = (x: number, y: number) => (ring ? `translate(${x} ${y})` : undefined)
  const video = ringed?.video ?? 1

  return (
    <div ref={root} data-folding={fold > 0 || undefined} data-exiting={exiting} data-arriving={arriving || undefined} className={`game-card ${ring ? 'round' : ''} ${motion ? '' : 'still'}`} role="status" aria-label="Flight card" style={{ aspectRatio: `${layout.width} / ${layout.height}`, transform: pose.slide ? `translateY(${pose.slide * 100}%)` : undefined }}>
      {ringed && <Band pose={ringed} rows={card.rows} about={card.about} fill={fill} width={layout.width} preview={preview} zone={zone} mood={mood} theme={theme} passengers={inCard} />}
      <div className="game-card-part" style={box({ ...layout.card, ...CARD })}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="game-card-back" aria-hidden>
        {ringed
          ? video > 0 && <circle className="card-plate" cx={DISC.x} cy={DISC.y} r={207.5} fill={theme.plate} fillOpacity={fill * video} />
          : <path className="card-panel" d={themedPath(theme.shape, plate)} fill={theme.plate} fillOpacity={fill * (1 - pose.merged)} stroke={theme.edge} strokeOpacity={0.55 * (1 - pose.merged)} strokeWidth={1.4} />}
        {pose.merged > 0 && <path className="card-whole" d={themedPath(theme.shape, whole)} fill={theme.plate} fillOpacity={fill * pose.merged} stroke={theme.edge} strokeOpacity={0.55 * pose.merged} strokeWidth={1.4} />}
        {!ringed && <PanelTrim theme={theme} {...(pose.merged > 0.5 ? whole : plate)} opacity={pose.merged > 0.5 ? pose.merged : 1 - pose.merged} />}
        {pose.disc > 0 && <circle cx={DISC.x} cy={DISC.y} r={DISC.r * pose.disc} fill="#04080d" fillOpacity={Math.min(1, video * 5)} />}
      </svg>
      {/* Keep the renderer warm during quantum travel for the return to a world. */}
      {(card.body || station || travelling) && (
        <div className="game-card-disc" style={{ visibility: showDisc ? 'visible' : 'hidden', opacity: fold ? Math.min(1, ring ? video * 3 : pose.disc * 2) : undefined, transform: `scale(${pose.disc})`, filter: video > 0 && video < 1 ? `blur(${((1 - video) * 7).toFixed(1)}px) saturate(${(0.2 + video * 0.8).toFixed(2)}) brightness(${(1.7 - video * 0.7).toFixed(2)})` : undefined }}>
          <DiscCanvas body={card.body} station={station} view={view} hidden={!showDisc} />
        </div>
      )}
      {travelling && pose.disc > 0 && (card.trip?.wormhole ? <WormholeTunnel motion={motion} /> : <QuantumWarp motion={motion} />)}
      {/* Out of a wormhole, the far side comes in like a video call connecting. */}
      {link && <VideoLink />}
      {video > 0 && video < 1 && <VideoStatic clear={video} scale={pose.disc} />}
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="game-card-front">
        <defs>
          <clipPath id="disc"><circle cx={DISC.x} cy={DISC.y} r={DISC.r} /></clipPath>
          <radialGradient id="limb">
            <stop offset="0.72" stopColor="#02060b" stopOpacity={0} />
            <stop offset="0.94" stopColor="#02060b" stopOpacity={0.28} />
            <stop offset="1" stopColor={card.body?.atmosphere ?? '#8fa4b8'} stopOpacity={0.6} />
          </radialGradient>
          <linearGradient id="wake" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={trailColor} /><stop offset="1" stopColor={trailColor} stopOpacity={0} />
          </linearGradient>
        </defs>
        {pose.disc > 0 && <g className="card-face card-disc-overlay" opacity={fold ? (ring ? pose.marks : pose.disc) : undefined} transform={fold ? `translate(${DISC.x} ${DISC.y}) scale(${pose.disc}) translate(${-DISC.x} ${-DISC.y})` : undefined}>
        {approach ? <ApproachView g={approach} speed={card.speed} /> : space && <SpaceView nav={space} now={card.now} motion={motion} />}
        {/* A bearing means nothing away from a world. */}
        {!card.body || station || travelling || (space && !approach) ? (
          <circle cx={DISC.x} cy={DISC.y} r={169} fill="none" stroke="#c9d2da" strokeOpacity={0.75} strokeWidth={1.2} />
        ) : (
          <>
            {!approach && <circle cx={DISC.x} cy={DISC.y} r={DISC.r} fill="url(#limb)" />}
            <Ring turn={ringTurn} text={!ring && !(showHint && hotkey) ? card.position.text.length * 8.2 : 0} />
          </>
        )}
        </g>}
        {pose.marks > 0 && <g className={`card-disc-overlay ${ring ? 'card-corners' : ''}`} opacity={fold ? pose.marks : undefined}>
        {zoomMode && <text x={ring ? 489 : 116} textAnchor={ring ? 'end' : undefined} y={ring ? 20 : 49.5} fontSize={12} fontWeight={600} letterSpacing={0.6} fill="#90ddff">
          {zoomMode} {(DISC.r * radiusKm / scale).toFixed(scale > DISC.r * radiusKm / 10 ? 1 : 0)} km
        </text>}
        {/* The passengers take its corner. */}
        {!station && !travelling && !space && (!aboard || inCard) && <OreMark bodyId={card.body?.id} corner={ring} />}
        {(!card.mode || card.mode === 'flight' || card.mode === 'space') && !preview && <g transform={corner(75, 82)}><ClimbMark /></g>}
        {sun && <SunMark bearing={sun.bearingDeg - ringTurn} up={sun.up} />}
        {sun && (
          <g className="card-sun">
            {ring ? (
              <g textAnchor="end" fontWeight={600}>
                <text x={489} y={-10} fontSize={18} fill="#fff"><tspan fontSize={12} fill="#a3adb6">LOCAL </tspan>{formatClock(sun)}</text>
                <text x={489} y={6} fontSize={13} fill={sun.up ? '#ffd35a' : '#9db8ff'}><tspan fontSize={11} fill="#a3adb6">{sun.up ? 'DARK ' : 'LIGHT '}</tspan>{formatWait(card.change)}</text>
              </g>
            ) : (
              <>
                <text x={20} y={340} fontSize={12} fontWeight={500} letterSpacing={0.6} fill="#a3adb6">LOCAL</text>
                <text x={20} y={359} fontSize={17} fontWeight={600} fill="#fff">{formatClock(sun)}</text>
                <text x={20} y={380} fontSize={12} fontWeight={500} letterSpacing={0.6} fill="#a3adb6">{sun.up ? 'DARK IN' : 'LIGHT IN'}</text>
                <text x={20} y={399} fontSize={17} fontWeight={600} fill={sun.up ? '#ffd35a' : '#9db8ff'}>{formatWait(card.change)}</text>
              </>
            )}
          </g>
        )}
        {!preview && aboard && !inCard && <g transform={ring ? 'translate(-46 400)' : 'translate(20 42)'}><CabinMark trip={aboard} /></g>}
        {/* Opposite the mode. */}
        <g transform={ring ? 'translate(490 -44)' : 'translate(416 26)'}><ZoneIcons zone={zone} mood={mood} /></g>
        <circle className="card-confidence" cx={ring ? -39 : 27} cy={ring ? -50 : 23} r={6.5} fill={dot} />
        {ring ? card.position.text.split(' · ').map((part, i) => (
          <text key={i} className="card-confidence" x={-46} y={-26 + i * 14} fontSize={11.5} fontWeight={600} letterSpacing={0.5} fill={dot}>{part}</text>
        )) : (!showHint || !hotkey) && <text className="card-confidence" x={DISC.x} y={405}
          textAnchor="middle" fontSize={12} fontWeight={600} letterSpacing={0.7} fill={dot}>
          {card.position.text}
        </text>}
        <text key={card.mode ?? ''} className="card-swap card-mode" x={ring ? -26 : 42} y={ring ? -43 : 30} fontSize={card.mode ? 18 : 20} fontWeight={600} letterSpacing={0.8} fill={theme.value}>{card.mode ? MODE_LABELS[card.mode] : 'SC NAV'}</text>

        </g>}
        {pose.disc > 0 && <g className="card-disc-overlay" opacity={fold ? pose.marks : undefined}>
        {!travelling && !station && !space && !approach && <g clipPath="url(#disc)">
          {trail && <path className="card-trail" d={trail} fill="none" stroke={trailColor} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />}
          {dots.map((p, i) => (
            <circle key={i} className="card-fix" cx={p.x} cy={p.y} r={5} fill={trailColor} stroke="#04141a" strokeWidth={1.5} />
          ))}
          {found.map((p, i) => <circle key={i} className="card-find" cx={p.x} cy={p.y} r={3} fill={p.mine ? '#fff' : OTHERS} stroke="#04141a" strokeWidth={1.2} />)}
          {path && (
            <>
              <path d={path} fill="none" stroke="#00141a" strokeOpacity={0.55} strokeWidth={8} strokeLinecap="round" strokeDasharray="0.1 10.5" />
              <path d={path} fill="none" stroke="#2ff3f0" strokeWidth={5} strokeLinecap="round" strokeDasharray="0.1 10.5" />
            </>
          )}
          {others.map((o) => <OtherMark key={o.id} {...o} />)}
          {pinned?.edge ? (
            <path d="M0 -11L9 8L0 4L-9 8Z" fill="#2ff3f0" stroke="#06222b" strokeWidth={2}
              transform={`translate(${pinned.x} ${pinned.y}) rotate(${Math.atan2(pinned.y - DISC.y, pinned.x - DISC.x) * 180 / Math.PI + 90})`} />
          ) : pinned && (
            <rect x={pinned.x - 8} y={pinned.y - 8} width={16} height={16} transform={`rotate(45 ${pinned.x} ${pinned.y})`} fill="#06222b" fillOpacity={0.75} stroke="#2ff3f0" strokeWidth={3} />
          )}
          {at?.front && risk != null && risk > 0 && card.body?.radiusKm && (
            <circle cx={at.x} cy={at.y} r={Math.min(DISC.r,risk*view.scale/(1000*card.body.radiusKm))}
              stroke={dot} strokeOpacity={0.55} fill={dot} fillOpacity={0.08} strokeDasharray="4 4" />
          )}
          {at?.front && course != null && (
            <path transform={`translate(${at.x} ${at.y}) rotate(${course-turn})`}
              d="M0 -29V-55M-5 -49L0 -55L5 -49" stroke="#ffbf60" strokeWidth={2.5} fill="none" />
          )}
          {at?.front && (
            <g transform={`translate(${at.x} ${at.y}) rotate(${(visual.heading ?? 0) - turn})`}>
              {card.heading == null ? (
                <circle r={8} fill="#fff" stroke="#04141a" strokeWidth={2} />
              ) : (
                <>
                  {!showTrail && <rect x={-3} y={icon ? 24 : 10} width={6} height={40} fill="url(#wake)" />}
                  {icon
                    ? <g key={icon} className="card-ship" transform="scale(1.3)"><ShipMark id={icon} colour={markerColor} /></g>
                    : <path d="M0 -19L13 14L0 7L-13 14Z" fill={markerColor} stroke="#04141a" strokeWidth={1.6} strokeLinejoin="round" />}
                </>
              )}
            </g>
          )}
        </g>}
        {!travelling && station && !approach && (
          <g key={station.name} className="card-station card-swap" textAnchor="middle">
            <rect x={DISC.x - 100} y={DISC.y + (station.code ? 88 : 104)} width={200} height={station.code ? 44 : 28} rx={5} fill="#04080d" fillOpacity={0.8} />
            {station.code && <text x={DISC.x} y={DISC.y + 104} fontSize={14} fontWeight={600} letterSpacing={1} fill="#7fd3f5">{station.code}</text>}
            <text x={DISC.x} y={DISC.y + 124} fontSize={station.name.length > 22 ? 14 : 17} fontWeight={600} fill="#fff">{station.name}</text>
          </g>
        )}
        {heading && !approach && <TripPanel trip={card.trip} dropIn={card.dropIn} name={card.trip?.name ?? card.name ?? null /* A jump never borrows the name of an older route. */} />}
        {label && !station && !space && !approach && !heading && (
          <g key={label} className="card-swap">
            <rect x={labelX - labelWidth / 2} y={labelY} width={labelWidth} height={28} rx={5} fill="#0a0f15" fillOpacity={0.9} />
            <text x={labelX} y={labelY + 19.5} textAnchor="middle" fontSize={15.5} fontWeight={500} fill={pinned ? '#fff' : '#2ff3f0'} textLength={labelWidth - 18} lengthAdjust="spacingAndGlyphs">{labelText}</text>
          </g>
        )}
        {card.blind && !travelling && !station && !space && !approach && (
          <text className="card-blind" x={DISC.x} y={DISC.y + 106} textAnchor="middle" fontSize={11.5} fontWeight={600} fill="#ffc469" stroke="#04080d" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">Send /showlocation twice for direction</text>
        )}
        {card.within != null && !travelling && !station && !space && !approach && (
          <text className="card-blind" x={DISC.x} y={DISC.y + 106} textAnchor="middle" fontSize={11.5} fontWeight={600} fill="#ffc469" stroke="#04080d" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">Within {Math.ceil(card.within / 1000)} km, send /showlocation</text>
        )}
        {card.unplaced && !travelling && !station && !space && (
          <g textAnchor="middle" transform={pinned ? 'translate(0 72)' : undefined /* Clear of the next stop, which is in the middle then. */}>
            <rect x={DISC.x - 122} y={DISC.y - 27} width={244} height={56} rx={6} fill="#0a0f15" fillOpacity={0.82} />
            <text x={DISC.x} y={DISC.y - 4} fontSize={18} fontWeight={600} letterSpacing={1} fill="#fff">{card.unplaced.toUpperCase()}</text>
            <text x={DISC.x} y={DISC.y + 18} fontSize={14} fill="#c3ced8">Use /showlocation to place you</text>
          </g>
        )}
        {message && (
          <g textAnchor="middle">
            <text x={DISC.x} y={DISC.y - 2} fontSize={18} fontWeight={600} letterSpacing={1} fill="#dbe4ec">{message[0]}</text>
            <text x={DISC.x} y={DISC.y + 22} fontSize={14} fill="#93a1ad">{message[1]}</text>
          </g>
        )}

        </g>}
        {!ring && !piece && pose.marks > 0 && <line x1={425} x2={425} y1={23} y2={391} stroke={theme.line} strokeOpacity={0.4 * pose.marks} />}
        {column && <PassengerColumn x={plate.x} y={plate.y} height={plate.height} joined={side === 'left' ? pose.merged : 0} theme={theme} fill={fill} />}
        {!ring && !piece && <FoldLines pose={pose} side={side} theme={theme} />}
        {!ring && !piece && card.rows.map(({ title, value, unit = '', colour }, i) => {
          const cell = pose.cells[i]
          const goalRow = title === 'DISTANCE'
          const length = value.length + unit.length + (goalRow && card.about ? 2 : 0)
          const large = length > 9 ? 24 : length > 7 ? 29 : 33
          const size = lerp(large, Math.min(20, 122 / (length * 0.6)), pose.small)
          const left = lerp(-74, 14 - cell.width / 2, pose.small)
          return (
            <g key={i} transform={`translate(${cell.x} ${cell.y})`}>
              <g className="card-swap" style={{ animationDelay: `${i * 70}ms` }}>
                {i > 0 && pose.marks > 0 && <line x1={-74} x2={74} y1={-53.5} y2={-53.5} stroke={theme.line} strokeOpacity={0.45 * pose.marks} />}
                <text x={left} y={lerp(-20, -7, pose.small)} fontSize={lerp(19, 11.5, pose.small)} fontWeight={500} letterSpacing={0.6} fill={theme.label}>{title}</text>
                <text x={left} y={lerp(16, 15, pose.small)} fontSize={size} fontWeight={600} fill={colour ?? (goalRow ? '#2ff3f0' : theme.value)}>
                  {goalRow && card.about ? '≈ ' : ''}{value}
                  {unit && <tspan dx={lerp(7, 4, pose.small)} fontSize={goalRow ? size : size * 0.76} fontWeight={goalRow ? 600 : 500}>{unit}</tspan>}
                </text>
              </g>
            </g>
          )
        })}
        {/* Beside the last readout once the card has folded. */}
        {!ring && fold > 0.8 && <g transform={`translate(${pose.cells[3].x + pose.cells[3].width / 2 - 10} ${pose.cells[3].y})`} opacity={fold * 5 - 4}><ZoneIcons zone={zone} mood={mood} size={1.2} /></g>}
        {!preview && pose.marks > 0 && (!danger || approach) && <BrakeCue id={card.ahead?.id} metres={card.ahead?.metres ?? null} now={card.now} small={!!approach} />}
        {!preview && pose.marks > 0 && <OreNote small={!!approach} />}
        {!preview && pose.marks > 0 && <CardDanger small={!!approach} />}
        {showHint && hotkey && (
          <g className="game-card-hint" opacity={fold ? pose.marks : undefined}>
            <rect x={DISC.x - 128} y={DISC.y + 148} width={256} height={30} rx={6} fill="#0a0f15" fillOpacity={0.95} stroke="#2ff3f0" strokeOpacity={0.6} />
            <text x={DISC.x} y={DISC.y + 168} textAnchor="middle" fontSize={15} fontWeight={500} fill="#e8fbff">{hotkey} returns to the map</text>
          </g>
        )}
      </svg>
      </div>
      {!ring && side !== 'off' && <div className="game-card-part" style={box(cardLayout(frame).strip)}><InfoStrip frame={frame} preview={preview} side={side} fill={fill} merged={pose.merged} theme={theme} /></div>}
    </div>
  )
}
