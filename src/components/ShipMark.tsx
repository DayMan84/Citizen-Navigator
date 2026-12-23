import { useTelemetry } from '@/hooks/useTelemetry'
import { ICON_DARK, SHIP_ICONS, markerIcon, type ShipIconId } from '@/map/shipIcons'
import { useOverlayStore } from '@/store/overlayStore'

/** The icon marking the player now, or null for the plain arrow. */
export function useMarkerIcon(): ShipIconId | null {
  const choice = useOverlayStore((s) => s.marker)
  return useTelemetry((s) => markerIcon(choice, s.frame))
}

/** A top-down icon for use inside an svg, nose up, centred on 0,0 and 40 units long. */
export function ShipMark({ id, colour }: { id: ShipIconId; colour: string }) {
  const { parts, details } = SHIP_ICONS[id]
  return (
    <>
      <path d={parts.join('')} fill="none" stroke={ICON_DARK} strokeWidth={2.4} strokeLinejoin="round" />
      {parts.map((p) => <path key={p} d={p} fill={colour} stroke={ICON_DARK} strokeWidth={0.8} />)}
      {details.map((p) => <path key={p} d={p} fill={ICON_DARK} />)}
    </>
  )
}
