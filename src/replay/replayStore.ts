import { create } from 'zustand'
import { getDumpMeta } from '@/data/stanton'
import type { SavedFlight } from '@/nav/flight'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { NO_AIM, type Aim, type CameraKind } from './cameras'
import { DEMO_ID, demoFlight } from './demo'
import { filmAt, recapOf, type Film } from './recap'
import { legAt, spanAt, trackOf, waitAt, type Track } from './track'

export const RATES = [0.25, 0.5, 1, 2, 4, 8, 16, 60]
/** A silence longer than this is skipped while playing. */
const SKIP_MS = 4000
/** What was last known stays up this long first. */
const LINGER_MS = 1800
/** Waits on a pad are cut short: this much is shown at the start and at the end. */
const WAIT_SHOWN_MS = 4000

type Shown = { track: Track; film: Film }
type State = {
  /** What to show: a flight, or the made-up one, which can only be made once its map is there. */
  wanted: SavedFlight | typeof DEMO_ID | null
  /** Null while the map of its system loads. */
  shown: Shown | null
  problem: string
  mode: 'flight' | 'recap'
  playing: boolean
  rate: number
  camera: CameraKind
  readouts: boolean
  /** Raised when the time was moved by hand, so that a still picture is drawn again. */
  moved: number
}
export const useReplay = create<State>(() => ({ wanted: null, shown: null, problem: '', mode: 'flight', playing: true, rate: 1, camera: 'chase', readouts: true, moved: 0 }))

/** The moment on screen. It changes with every frame, so it is kept outside React. */
export const clock = { t: 0, /** Where the player last moved to by hand. */ set: 0, film: 0, aim: { ...NO_AIM } as Aim, /** Time on screen, for turns that go on while the flight stands still. */ ms: 0 }

type NavBefore = Pick<ReturnType<typeof useNavStore.getState>, 'selectedBodyId' | 'destination' | 'waypoints' | 'qtPlan' | 'chosen'>
let before: { system: ReturnType<typeof useSystemStore.getState>['systemId']; nav: NavBefore } | null = null

/** Opens a flight in the replay, and the map of its system with it. */
export function openReplay(flight: SavedFlight | typeof DEMO_ID, mode: 'flight' | 'recap' = 'flight') {
  const { systemId, setSystem } = useSystemStore.getState()
  const system = flight === DEMO_ID ? 'stanton' : flight.system
  if (system !== systemId) {
    // Another system clears the route, so it is put back on closing.
    const { selectedBodyId, destination, waypoints, qtPlan, chosen } = useNavStore.getState()
    before ??= { system: systemId, nav: { selectedBodyId, destination, waypoints, qtPlan, chosen } }
    setSystem(system)
  }
  Object.assign(clock, { t: 0, set: 0, film: 0, ms: 0, aim: { ...NO_AIM } })
  useReplay.setState({ wanted: flight, shown: null, problem: '', mode, playing: true, rate: 1, camera: 'chase' })
  prepare()
}

/** Makes the flight ready once the right map is loaded. */
export function prepare() {
  const { wanted, shown } = useReplay.getState()
  if (!wanted || shown || !useNavStore.getState().ready) return
  const system = wanted === DEMO_ID ? 'stanton' : wanted.system
  if (getDumpMeta()?.systemId !== system) return
  try {
    const track = trackOf(wanted === DEMO_ID ? demoFlight() : wanted)
    clock.t = track.route[0]?.t ?? 0
    useReplay.setState({ shown: { track, film: recapOf(track) }, problem: track.route.length ? '' : 'This flight holds no positions, so there is nothing to show.' })
  } catch { useReplay.setState({ problem: 'This flight can’t be shown.' }) }
}

export function closeReplay() {
  useReplay.setState({ wanted: null, shown: null, playing: false })
  const back = before
  before = null
  if (!back || useSystemStore.getState().systemId === back.system) return
  useSystemStore.getState().setSystem(back.system)
  const stop = useNavStore.subscribe((s) => {
    if (!s.ready) return
    stop()
    if (useSystemStore.getState().systemId === back.system) useNavStore.setState(back.nav)
  })
}

/** Moves to a moment by hand: flight time, or film time in the recap. */
export function seek(ms: number) {
  const { shown, mode, moved } = useReplay.getState()
  if (!shown) return
  if (mode === 'recap') { clock.film = Math.min(shown.film.length, Math.max(0, ms)); clock.t = filmAt(shown.film, clock.film).t }
  else clock.t = clock.set = Math.min(shown.track.duration, Math.max(0, ms))
  useReplay.setState({ moved: moved + 1 })
}

export function setMode(mode: 'flight' | 'recap') {
  clock.film = 0
  const { shown } = useReplay.getState()
  if (mode === 'recap' && shown) clock.t = filmAt(shown.film, 0).t
  clock.aim = { ...NO_AIM }
  useReplay.setState({ mode, playing: true })
}

export function setCamera(camera: CameraKind) {
  clock.aim = { ...NO_AIM }
  useReplay.setState({ camera, moved: useReplay.getState().moved + 1 })
}

export function togglePlay() {
  const { playing, shown, mode } = useReplay.getState()
  if (!shown) return
  // From the end it starts over.
  if (!playing && (mode === 'recap' ? clock.film >= shown.film.length : clock.t >= shown.track.duration)) seek(0)
  useReplay.setState({ playing: !playing })
}

/** Lets `dt` milliseconds pass. */
export function tick(dt: number) {
  const { shown, mode, playing, rate } = useReplay.getState()
  if (!shown || !playing) return
  clock.ms += dt
  if (mode === 'recap') {
    clock.film = Math.min(shown.film.length, clock.film + dt)
    clock.t = filmAt(shown.film, clock.film).t
    if (clock.film >= shown.film.length) useReplay.setState({ playing: false })
    return
  }
  const { track } = shown
  clock.t = Math.min(track.duration, clock.t + dt * rate)
  const span = spanAt(track, clock.t)
  if (span?.kind === 'unknown' && span.to - span.from > SKIP_MS && clock.t - span.from > LINGER_MS * Math.min(rate, 1) && !legAt(track, clock.t)) clock.t = span.to
  const wait = waitAt(track, clock.t)
  // Someone who moved into a wait by hand sees it from there.
  if (wait && clock.t - Math.max(wait.from, clock.set) > WAIT_SHOWN_MS && clock.t < wait.to - WAIT_SHOWN_MS) clock.t = wait.to - (wait.to >= track.duration ? 0 : WAIT_SHOWN_MS)
  if (clock.t >= track.duration) useReplay.setState({ playing: false })
}

/** Goes to the event before or after this moment. */
export function step(way: 1 | -1) {
  const { shown, mode } = useReplay.getState()
  if (!shown) return
  const now = mode === 'recap' ? clock.film : clock.t
  const stops = mode === 'recap' ? shown.film.starts : shown.track.marks.map((m) => Math.max(0, m.t - 1500))
  // Going back has to get past the event that was just reached.
  const next = way > 0 ? stops.find((t) => t > now + 50) : [...stops].reverse().find((t) => t < now - 1500)
  seek(next ?? (way > 0 ? Infinity : 0))
}
