import { recordSample, stopRecording, useLab } from '@/nav/flightLab'
import { useEffect } from 'react'
import { create } from 'zustand'
import type { Feed, Frame } from '../../electron/services/telemetry'
import { SystemFollower, Tracker, currentSystem, liveConditions, resolve, type Confidence, type SpaceWay } from '@/nav/telemetry'
import { currentGlobalPosition } from '@/nav/frames'
import { JumpTarget, routeJump } from '@/nav/gameRoute'
import { FIX_LIFE_S } from '@/nav/liveNav'
import { recordDeath } from '@/store/markerStore'
import { onDied } from '@/store/dangerStore'
import { recordFeedback } from '@/nav/feedbackTest'
import { logFrame } from '@/store/flightLog'
import { passengerFrame, usePassengers } from '@/store/passengerStore'
import { learnFrame, stopLearning } from '@/store/shipStore'
import { isOver, useNavStore, type PlayerFix } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { useOverlayStore } from '@/store/overlayStore'
import { isSystemId } from '@/data/systems'

type Entry = PlayerFix & { system: string }
const historyKey = 'sc-nav-fixes-v1'
function load(): Entry[] {
  try {
    const list = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
    if (Array.isArray(list)) return list.filter(e => e && isSystemId(e.system) &&
      [e.x,e.y,e.z,e.at].every(Number.isFinite)).slice(-100)
  } catch {}
  return []
}
function save(history: Entry[]) {
  try { localStorage.setItem(historyKey, JSON.stringify(history)) } catch {}
  useTelemetry.setState({ history })
}
export const useTelemetry = create<Feed & {
  measuredAt?: number; correction?: number; course?: number; /** Direction flown in open space. */ way?: SpaceWay; confidence: Confidence; drift?: number; progress?: number; history: Entry[]
  clear: () => void; range?: number; hud: boolean
}>(() => ({
  active: false, status: 'Disconnected', confidence: 'LOST', history: load(),
  clear: () => save([]), hud: true,
}))

/** How long the game's log may take to tell of a route after its quantum target has changed. */
const GAME_LOG_MS = 2000

const currentFrameSystem = () => {
  const { frame } = useTelemetry.getState()
  return frame && currentSystem(frame)
}

/** Real readings for the world the player is at. Null elsewhere, where the map is illustrative. */
export const useLiveConditions = (bodyId: string) => useTelemetry(s => liveConditions(s.frame,bodyId))

export function useTelemetryBridge() {
  useEffect(() => {
    const tracker = new Tracker()
    const follower = new SystemFollower(), jumpTarget = new JumpTarget()
    let jumping = false
    let activeGrid = useLab.getState().grid
    tracker.setGrid(activeGrid)
    let last = 0, published = 0, previousSystem = useSystemStore.getState().systemId
    let approximateId = '', focus = '', synced = '', lastSequence = -1
    // Set in the game's own star map. `old` was there before the app looked, so it is no choice made just now.
    let goal: { id: string; since: number; old: boolean } | undefined, looked = false, lastGoal = ''
    let sample: { id?: string; fuel: number; left: number } | undefined
    let fullRange: number | undefined, vessel: string | undefined
    const unsubscribe = useNavStore.subscribe((s, prev) => {
      const p = s.player
      if (p && p !== prev.player && p.source === 'clipboard' && p.label !== 'LAST KNOWN' && useTelemetry.getState().active) {
        save([...useTelemetry.getState().history, { ...p, system: currentFrameSystem() ?? useSystemStore.getState().systemId }].slice(-100))
      }
    })
    // Preserve one body-relative point. Old velocity must never drive a
    // last-known marker, ETA, or the follow camera after tracking drops.
    function freezePosition() {
      const {player,track} = useNavStore.getState()
      if (player && player.source !== 'log' && player.label !== 'APPROXIMATE' && player.label !== 'LAST KNOWN') {
        useNavStore.setState({player:{...player,label:'LAST KNOWN'},track:track.slice(-1)})
      }
    }
    function clearPosition() {
      useNavStore.setState({ player: null, track: [], qtPlan: null })
    }
    // An open connection may deliver duplicates or stop delivering altogether.
    // Check the last distinct frame without retaining any packet history.
    const watchdog = window.setInterval(() => {
      const ui = useTelemetry.getState()
      const player = useNavStore.getState().player
      const now = Date.now()
      if (ui.frame && now-ui.frame.at > 1500) {
        tracker.lose(ui.frame.at)
        if (player?.label === 'QUANTUM' || player?.label === 'APPROXIMATE') clearPosition()
        else if (player && (player.source === 'telemetry' || player.at <= ui.frame.at)) freezePosition()
        useTelemetry.setState({status:'Stale telemetry',frame:undefined,wallet:undefined,way:undefined,confidence:'LOST',
          course:undefined,drift:undefined,progress:undefined,range:undefined,correction:undefined})
      }
      if (player?.label === 'LAST KNOWN' && now-player.at > FIX_LIFE_S*1000) clearPosition()
    }, 500)
    const off = window.scNav?.onTelemetry?.(feed => {
      const f = feed.frame
      const ui = useTelemetry.getState()
      const nav = useNavStore.getState()
      if (!f) {
        stopLearning()
        if (useLab.getState().recording) stopRecording()
        if (ui.frame || !feed.active) tracker.reset(Date.now())
        if (nav.player?.label === 'QUANTUM' || nav.player?.label === 'APPROXIMATE') clearPosition()
        else if (ui.frame && nav.player && (nav.player.source === 'telemetry' || nav.player.at <= ui.frame.at)) freezePosition()
        focus = synced = ''
        goal = undefined
        looked = false
        sample = fullRange = undefined
        lastSequence = -1
        useTelemetry.setState({ ...feed, frame: undefined, wallet: undefined, way: undefined, confidence: 'LOST', measuredAt: useNavStore.getState().player?.label === 'LAST KNOWN' ? ui.measuredAt : undefined, correction: undefined, course: undefined, drift: undefined, progress: undefined, range: undefined })
        return
      }
      // Repeated SDK sequences contain no new motion, even if receipt time changes.
      if (f.sequence === lastSequence) return
      const named = Boolean(f.qt?.target), jumpTo = jumpTarget.update(f.qt, f.at)
      if (f.qt) f.qt.target = jumpTo
      // Leaving the place that was set in the game, its route is over, even if the app never saw the ship get there.
      if (f.qt?.state === 4 && !jumping && nav.gameDone) {
        const led = nav.lead === 'game'
        nav.endGameRoute()
        if (led && !usePassengers.getState().trip) nav.resumeAside()
      }
      jumping = f.qt?.state === 4
      const sys = useSystemStore.getState()
      const detected = currentSystem(f)
      const wanted = follower.update(detected, { map: sys.systemId, inGame: !nav.interactive,
        hasRoute: Boolean(nav.destination || nav.waypoints.length) })
      if (wanted && useOverlayStore.getState().autoSystem) sys.setSystem(wanted)
      const changed = previousSystem !== useSystemStore.getState().systemId
      previousSystem = useSystemStore.getState().systemId
      if (f.died && !changed && nav.ready && (!detected || detected === sys.systemId)) {
        recordDeath(nav.player, f.at)
        onDied(f.at)
      }
      if (changed || f.reset || f.sequence < lastSequence || (!f.actor && ui.frame?.actor)) {
        tracker.reset(f.at)
        clearPosition()
        focus = synced = ''
        goal = undefined
        looked = false
        sample = fullRange = undefined
      }
      lastSequence = f.sequence
      const mapped = !changed && nav.ready && (!f.locations.length || detected === sys.systemId)
      if (!mapped) tracker.reset(f.at)
      const target = mapped ? resolve(f.qt?.target) : undefined
      if (target && named && f.qt?.state === 4) routeJump(target)
      const grid = useLab.getState().grid
      const nextGrid = grid?.system === sys.systemId ? grid : undefined
      if (nextGrid !== activeGrid || changed) {
        activeGrid = nextGrid
        tracker.setGrid(activeGrid)
      }
      const player = mapped ? useNavStore.getState().player : null
      if (mapped) recordSample(sys.systemId, f, player)
      else if (useLab.getState().recording) stopRecording()
      const result = tracker.update(f, player, target)
      learnFrame(f)
      recordFeedback(f)
      passengerFrame(f, mapped ? sys.systemId : null, useNavStore.getState().player, result.confidence === 'FIXED' ? 0 : result.drift, tracker.spaceWay)
      if (mapped) logFrame(sys.systemId, f, result, player)
      const overlay = useOverlayStore.getState()
      if (mapped && overlay.followPlayer) {
        const body = [...f.locations].reverse().map(resolve).find(p => p?.kind === 'moon' || p?.kind === 'planet')
        if (body && body.id !== focus) nav.requestFocus(body.id)
        focus = body?.id ?? ''
      } else focus = ''
      if (target && overlay.syncGameRoute && target.id !== synced) {
        if (goal?.id !== target.id) goal = { id: target.id, since: f.at, old: !looked }
        // The game's log tells of all the stops, a moment later, which says more than the next jump does.
        if (goal.old || f.at - goal.since >= GAME_LOG_MS) {
          const nav = useNavStore.getState()
          nav.setGameRoute([target], !goal.old && target.id !== lastGoal && !nav.gameStops.includes(target.id))
          synced = lastGoal = target.id
        }
      }
      if (mapped) looked = true
      if (!target || !overlay.syncGameRoute) {
        if (useNavStore.getState().gameGoal && (synced || !overlay.syncGameRoute)) useNavStore.setState({ gameGoal: null })
        synced = ''
        goal = undefined
      }
      // Done with the detour set in the game, the player's own route goes on. A passenger flight takes over by itself.
      const after = useNavStore.getState()
      if (after.lead === 'game' && after.aside && !usePassengers.getState().trip && isOver(after)) after.resumeAside()
      const fuel = f.flight?.quantum, left = f.qt?.remaining
      if (vessel !== f.ship) { sample = fullRange = undefined; vessel = f.ship }
      if (f.qt?.state === 4 && fuel != null && left != null) {
        if (!sample || sample.id !== f.qt.target?.id || left > sample.left) sample = { id: f.qt.target?.id, fuel, left }
        const used = sample.fuel-fuel, travelled = sample.left-left
        if (used > 0.005 && travelled > 1000000) fullRange = travelled/used
      } else sample = undefined

      if (result.pos && f.at-last >= 200) {
        const [x,y,z] = result.pos
        nav.setPlayer({ x,y,z, at: f.at, source: 'telemetry', label: result.confidence })
        last = f.at
      } else if (!result.pos && result.confidence !== 'FIXED') {
        const lastFix = nav.player
        // Keep the last good position on the map for a while, unless a jump has made it wrong.
        // A jump leaves every earlier place behind, also one the game's log named.
        const expired = lastFix && f.qt?.state === 4 || lastFix && lastFix.source !== 'log' && lastFix.label !== 'APPROXIMATE' &&
          (f.at-lastFix.at > FIX_LIFE_S*1000 || lastFix.label === 'QUANTUM' || f.qt?.state === 4 || (detected && detected !== sys.systemId))
        if (expired) clearPosition()
        else freezePosition()
        const site = mapped && f.actor && !f.reset && f.qt?.state !== 4 ? resolve(f.locations.at(-1)) : undefined
        if (site && ['station','poi','qt'].includes(site.kind) && (expired || !nav.player || nav.player.source === 'log' ||
            nav.player.label === 'APPROXIMATE')) {
          if (nav.player?.label !== 'APPROXIMATE' || site.id !== approximateId) {
            approximateId = site.id
            const [x,y,z] = currentGlobalPosition(site, f.at)
            nav.setPlayer({ x,y,z, at: f.at, source: 'telemetry', label: 'APPROXIMATE' })
          }
        } else if (nav.player?.label === 'APPROXIMATE') clearPosition()
      }
      if (f.at-published >= 150 || f.reset || result.confidence !== ui.confidence) {
        published = f.at
        useTelemetry.setState({ ...feed, confidence: result.confidence,
          way: tracker.spaceWay,
          measuredAt: tracker.measuredAt ?? (useNavStore.getState().player?.label === 'LAST KNOWN' ? ui.measuredAt : undefined),
          correction: tracker.lastCorrection, course: result.course, progress: result.progress, drift: result.drift,
          range: fullRange != null && fuel != null ? fullRange*fuel : undefined })
      }
    })
    // Listening now, so pick up the saved passphrase from last time.
    window.scNav?.telemetryResume?.()
    return () => { window.clearInterval(watchdog); off?.(); unsubscribe() }
  }, [])
}
