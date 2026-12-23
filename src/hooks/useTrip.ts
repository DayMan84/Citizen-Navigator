import { create } from 'zustand'
import { TripMeter, type Trip } from '@/nav/jump'
import { useTelemetry } from './useTelemetry'

/** The quantum destination and jump progress. Runs from startup, so opening the card mid-jump still knows how far you have come. */
export const useTrip = create<{ trip: Trip | null }>(() => ({ trip: null }))

const meter = new TripMeter()
useTelemetry.subscribe((s, prev) => {
  if (s.frame !== prev.frame) useTrip.setState({ trip: meter.update(s.frame) })
})
