import { create } from 'zustand'
import { TripMeter, type Trip } from '@/nav/jump'
import { WormholeWatch } from '@/nav/wormhole'
import { useTelemetry } from './useTelemetry'

/** The quantum destination and jump progress. Runs from startup, so opening the card mid-jump still knows how far you have come. */
export const useTrip = create<{ trip: Trip | null }>(() => ({ trip: null }))

const meter = new TripMeter()
const watch = new WormholeWatch()
useTelemetry.subscribe((s, prev) => {
  if (s.frame === prev.frame && s.active === prev.active) return
  const trip = meter.update(s.frame)
  const wormhole = watch.update(s.frame, s.active)
  useTrip.setState({ trip: wormhole ? { name: wormhole.to, travelling: true, progress: 0, speed: null, wormhole } : trip })
})
