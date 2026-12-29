import { CardSlot } from '@/components/CardSlot'
import { useEffect, useMemo, useState } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { formatDistance } from '@/data/stanton'
import { useTelemetry } from '@/hooks/useTelemetry'
import { DANGER } from '@/nav/danger'
import { DISC } from '@/nav/globeView'
import { formatEta } from '@/nav/liveNav'
import { MODES, MODE_HINTS, MODE_LABELS, planRoutes, riskLevel, type Mix, type PlanInput, type Route, type RouteMode } from '@/nav/routePlan'
import { formatWait } from '@/nav/sun'
import { useDanger } from '@/store/dangerStore'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { answerOffer, currentDrive, follow, loadFigures, planInput, useRoutes, type Reroute } from '@/store/routeStore'

const RISK = {
  none: { label: 'None', color: '#66efaa' },
  low: { label: 'Low', color: '#c5e86c' },
  moderate: { label: 'Moderate', color: DANGER.yellow },
  high: { label: 'High', color: DANGER.red },
}
const SLIDERS: [Exclude<keyof Mix, 'daylight'>, string][] = [['time', 'Speed'], ['fuel', 'Saving fuel'], ['safety', 'Avoiding danger'], ['quiet', 'Avoiding people'], ['sights', 'Sights'], ['ore', 'Mining']]
const REROUTES: [Reroute, string][] = [['ask', 'Ask me'], ['auto', 'Change route'], ['off', 'Do nothing']]
/** Worlds turn and ships move, so a comparison left open is made again after this. */
const FRESH_MS = 30_000

function usePlans() {
  const { destination, waypoints, interactive } = useNavStore()
  const placed = useNavStore((s) => Boolean(s.player))
  const { prefer, mix } = useRoutes()
  const areas = useDanger((s) => s.areas)
  const ship = useTelemetry((s) => s.frame?.ship)
  const ore = useOverlayStore((s) => (s.oreMap ? s.ore : ''))
  const [ready, setReady] = useState(false)
  const [tick, setTick] = useState(0)
  useEffect(() => { void loadFigures().then(() => setReady(true)) }, [])
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), FRESH_MS)
    return () => clearInterval(timer)
  }, [])
  // In game mode the panel stays behind the flight card, where nobody sees it.
  return useMemo((): { input: PlanInput; routes: Route[] } | null => {
    const input = interactive && ready ? planInput() : null
    return input && { input, routes: planRoutes(input, prefer, mix) }
  }, [destination, waypoints, interactive, placed, prefer, mix, areas, ship, ore, ready, tick])
}

/** What a route passes and how it ends, in words. */
function about(route: Route, input: PlanInput) {
  const stops = route.hops.slice(0, -1).map((h) => (h.stop === 'fuel' ? `refuel at ${h.name}` : h.note ? `${h.name} (${h.note})` : h.name))
  const last = route.hops.at(-1)
  const flown = route.hops.reduce((s, h) => s + (h.drop || h.kind === 'fly' ? h.flyM : 0), 0)
  return [
    stops.length ? `Via ${stops.join(', ')}` : last?.kind === 'fly' ? 'Fly straight there' : 'Straight there',
    last?.drop && `drop out ${formatDistance(last.drop.beforeM)} before ${last.drop.name}`,
    flown > 1000 && `${formatDistance(flown)} by hand`,
    route.waitS > 0 && `leave in ${formatWait(route.waitS)}`,
    route.sun && `arrive ${route.sun.unsure ? 'about ' : ''}${route.sun.up ? `in daylight${route.sun.changeS != null ? `, dark ${formatWait(route.sun.changeS)} later` : ''}` : `in the dark${route.sun.changeS != null ? `, light ${formatWait(route.sun.changeS)} later` : ''}`}`,
    route.dry && (input.drive.fullM ? 'not enough quantum fuel' : ''),
  ].filter(Boolean).join(' · ')
}

/** Compares ways to the destination before leaving. */
export function RoutePlanner() {
  const { prefer, mix, always, reroute, set } = useRoutes()
  const chosen = useNavStore((s) => s.chosen)
  const chooseRoute = useNavStore((s) => s.chooseRoute)
  const skipHop = useNavStore((s) => s.skipHop)
  const plans = usePlans()
  const drive = plans?.input.drive ?? currentDrive()
  const ore = useOverlayStore((s) => (s.oreMap && s.ore ? s.ore : ''))
  const best = plans && { seconds: Math.min(...plans.routes.map((r) => r.seconds)), jumpM: Math.min(...plans.routes.map((r) => r.jumpM)) }
  return (
    <PanelSection title="Route planner" hint="Pick what matters, compare, then follow a route.">
      <div className="ovl-chips route-modes" role="radiogroup" aria-label="Route preference">
        {MODES.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={prefer === m} className={`ovl-chip ${prefer === m ? 'active' : ''}`} onClick={() => set({ prefer: m })}>{MODE_LABELS[m]}</button>
        ))}
      </div>
      <p className="muted route-hint">{MODE_HINTS[prefer]}{prefer === 'mining' && (ore ? `. Looking for ${ore}, as picked under Filters.` : '. Pick one ore under Filters, Ore map.')}</p>
      {prefer === 'custom' && (
        <div className="route-mix">
          {SLIDERS.map(([key, label]) => (
            <label key={key}><span>{label}</span><input type="range" min={0} max={10} value={mix[key]} onChange={(e) => set({ mix: { ...mix, [key]: Number(e.target.value) } })} /><output>{mix[key]}</output></label>
          ))}
          <label className="inline-toggle"><input type="checkbox" checked={mix.daylight} onChange={(e) => set({ mix: { ...mix, daylight: e.target.checked } })} /> Arrive in daylight</label>
        </div>
      )}

      {!plans ? <p className="muted">Routes need your position. Use /showlocation or connect telemetry.</p> : (
        <table className="route-table">
          <thead><tr><th>Route</th><th>Time</th><th>{drive.fullM ? 'Fuel' : 'Jump'}</th><th>Reported risk</th><th aria-label="Follow" /></tr></thead>
          {plans.routes.map((r) => {
            const risk = RISK[riskLevel(r.risk)]
            return (
              <tbody key={r.modes[0]} data-preferred={r.modes.includes(prefer)}>
                <tr>
                  <th scope="row">{r.modes.map((m: RouteMode) => MODE_LABELS[m]).join(', ')}</th>
                  <td className={r.seconds === best!.seconds ? 'best' : ''}>{formatEta(r.seconds)}</td>
                  <td className={r.jumpM === best!.jumpM ? 'best' : ''} title={formatDistance(r.jumpM)}>{r.fuelPct == null ? formatDistance(r.jumpM) : `${r.fuelPct < 1 ? '< 1' : Math.round(r.fuelPct)}%`}</td>
                  <td style={{ color: risk.color }}>{risk.label}</td>
                  <td><button type="button" className="ovl-chip" onClick={() => follow(r, plans.input)}>Follow</button></td>
                </tr>
                <tr><td colSpan={5} className="route-about">{about(r, plans.input)}</td></tr>
              </tbody>
            )
          })}
        </table>
      )}
      <p className="muted route-hint">
        {drive.from === 'measured' ? `Times use the jump speed measured in your ${drive.name}.` : drive.from === 'ship' ? `Times use the stock quantum drive of the ${drive.name}.` : 'Your ship is not known, so times are for a typical small ship.'} All of them are estimates. {drive.fullM ? 'Fuel is a share of a full tank. ' : ''}Risk only counts what players reported.
      </p>

      {chosen && (
        <div className="ovl-row">
          <span>Following: {chosen.summary}</span>
          <span className="ovl-chips">
            {chosen.hops.length > 2 && <button type="button" className="ovl-chip" onClick={skipHop}>Skip {chosen.hops[1].name}</button>}
            <button type="button" className="ovl-chip" onClick={() => chooseRoute(null)}>Stop following</button>
          </span>
        </div>
      )}
      <label className="inline-toggle"><input type="checkbox" checked={always} onChange={(e) => set({ always: e.target.checked })} /> Use this preference for every new destination</label>
      <div className="ovl-row">
        <span id="reroute-label">New danger on the route</span>
        <span className="ovl-chips" role="radiogroup" aria-labelledby="reroute-label">
          {REROUTES.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={reroute === id} className={`ovl-chip ${reroute === id ? 'active' : ''}`} onClick={() => set({ reroute: id })}>{label}</button>)}
        </span>
      </div>
    </PanelSection>
  )
}

/** Danger on the route, over the full map. */
export function MapReroute() {
  const offer = useRoutes((s) => s.offer)
  if (!offer) return null
  return (
    <div className="map-danger map-reroute" role="alert" style={{ borderColor: DANGER.yellow }}>
      <strong style={{ color: DANGER.yellow }}>{offer.title}</strong>
      {offer.lines.map((line) => <span key={line}>{line}</span>)}
      <div>
        {offer.route && <button type="button" className="ovl-chip" onClick={() => answerOffer(true)}>Take the safer way</button>}
        <button type="button" className="ovl-chip" onClick={() => answerOffer(false)}>{offer.route ? 'Keep my route' : 'OK'}</button>
      </div>
    </div>
  )
}

const fit = (text: string) => (text.length > 36 ? { textLength: 266, lengthAdjust: 'spacingAndGlyphs' as const } : {})

/** The same on the flight card, where clicks go to the game, so it names the shortcuts. */
export function CardReroute({ yes, no, small }: { yes?: string; no?: string; /** While an approach is on the card. */ small?: boolean }) {
  const offer = useRoutes((s) => s.offer)
  if (!offer) return null
  const keys = (offer.route ? [yes && `${yes} takes it`, no && `${no} no`] : [no && `${no} closes this`]).filter(Boolean).join(' · ')
  if (small) return <CardSlot key={offer.at} className="card-danger" at="bottom" colour={DANGER.yellow} title={offer.title.toUpperCase()} lines={[...offer.lines.slice(0, 2), ...(keys ? [keys] : [])]} />
  const height = 40 + offer.lines.length * 19 + (keys ? 19 : 0)
  const top = DISC.y - 34 - height
  return (
    <g key={offer.at} textAnchor="middle" className="card-danger">
      <rect x={DISC.x - 142} y={top} width={284} height={height} rx={7} fill="#0a0f15" fillOpacity={0.94} stroke={DANGER.yellow} strokeWidth={2} />
      <text x={DISC.x} y={top + 26} fontSize={17} fontWeight={700} letterSpacing={0.8} fill={DANGER.yellow}>{offer.title.toUpperCase()}</text>
      {offer.lines.map((line, i) => <text key={i} x={DISC.x} y={top + 47 + i * 19} fontSize={14} fontWeight={600} fill="#fff" {...fit(line)}>{line}</text>)}
      {keys && <text x={DISC.x} y={top + 47 + offer.lines.length * 19} fontSize={13} fontWeight={600} fill="#8aeaff" {...fit(keys)}>{keys}</text>}
    </g>
  )
}
