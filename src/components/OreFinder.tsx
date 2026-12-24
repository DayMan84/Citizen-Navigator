import { useEffect, useState } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { getBody } from '@/data/stanton'
import { HEAT_GRADIENT, METHOD_LABELS, clusterReadings, findOres, hasOreZones, heatColor, oresAt, topShare, useOres, type MiningMethod, type Ore, type OrePlace } from '@/data/ores'
import { systemName } from '@/data/systems'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { clearFinds, logOre, undoFind, useFindsAt, useOreFinds } from '@/store/oreFindStore'
import { HOT } from '@/nav/findHeat'
import { useSystemStore } from '@/store/systemStore'

function useChosenOre() {
  const data = useOres()
  const on = useOverlayStore((s) => s.oreMap)
  const name = useOverlayStore((s) => s.ore)
  return { data, on, ore: data?.ores.find((o) => o.name === name) }
}

/** Colour for one world on the ore map. Undefined while the map is off, null where the ore is absent. */
export function useOreHeat(bodyId: string) {
  const { on, ore } = useChosenOre()
  const system = useSystemStore((s) => s.systemId)
  if (!on || !ore) return undefined
  const here = ore.places.find((p) => p.id === bodyId && p.system === system)
  return here ? { share: here.share, color: heatColor(here.share / topShare(ore)), zones: hasOreZones(bodyId, ore.name) } : null
}

/** The ore on the map, or undefined while the map is off. */
export function useMappedOre() {
  const { on, ore } = useChosenOre()
  return on ? ore : undefined
}

/** The player's finds of the mapped ore on one world. Empty while the map is off. */
export function useMyFinds(bodyId: string) {
  return useFindsAt(useMappedOre()?.name, bodyId)
}

function Scale({ top }: { top: number }) {
  return (
    <div className="ore-scale">
      <i style={{ background: HEAT_GRADIENT }} />
      <span>0%</span>
      <span>{top}%</span>
    </div>
  )
}

/** What to look for on the scanner. */
function Signature({ ore }: { ore: Ore }) {
  if (!ore.signature) return null
  const { method } = ore.places[0]
  return (
    <div className="ore-signature">
      <span>Signature <strong>{ore.signature}</strong></span>
      {clusterReadings(ore).map((r) => <span key={r.rocks}>×{r.rocks} <strong>{r.reading}</strong></span>)}
      {method !== 'ship' && <small>Same for every {method === 'hand' ? 'hand-mined' : 'ground vehicle'} gem</small>}
    </div>
  )
}

/** Log the chosen ore, and take back mistakes. */
function MyFinds({ ore }: { ore: string }) {
  const finds = useOreFinds((s) => s.finds)
  const note = useOreFinds((s) => s.note)
  const [asking, setAsking] = useState(false)
  useEffect(() => setAsking(false), [ore])
  const mine = finds.filter((f) => f.ore === ore).length
  const last = finds.at(-1)
  return (
    <div className="ore-finds">
      <span>Your finds <strong>{mine}</strong></span>
      <div className="ovl-chips">
        <button type="button" className="ovl-chip" onClick={() => void logOre()}>Log {ore} here</button>
        {last && <button type="button" className="ovl-chip" onClick={undoFind}>Undo last ({last.ore})</button>}
        {mine > 0 && !asking && <button type="button" className="ovl-chip" onClick={() => setAsking(true)}>Clear {ore}</button>}
        {mine > 0 && asking && (
          <>
            <button type="button" className="ovl-chip" onClick={() => { clearFinds(ore); setAsking(false) }}>Delete all {mine}</button>
            <button type="button" className="ovl-chip" onClick={() => setAsking(false)}>Keep</button>
          </>
        )}
      </div>
      {note && <small role="status">{note.text}</small>}
    </div>
  )
}

/** Search for an ore and mark the worlds where it is mined. */
export function OreFinder() {
  const { data, on, ore } = useChosenOre()
  const [query, setQuery] = useState('')
  const set = useOverlayStore((s) => s.set)
  const system = useSystemStore((s) => s.systemId)
  const matches = data ? findOres(data.ores, query) : []
  const pick = (name: string) => {
    set({ ore: name, oreMap: true })
    setQuery('')
  }
  const go = (p: OrePlace) => {
    if (p.system !== system) {
      useSystemStore.getState().setSystem(p.system)
      return
    }
    const nav = useNavStore.getState()
    nav.setSelectedBodyId(p.id)
    nav.requestFocus(p.id)
  }
  // The system on screen first.
  const places = ore ? [...ore.places].sort((a, b) => Number(b.system === system) - Number(a.system === system)) : []

  return (
    <PanelSection title="Ore map" hint="Marks the planets and moons that have an ore, coloured by how common it is among their rocks.">
      <label className="ovl-toggle">
        <input type="checkbox" className="ovl-switch-input" checked={on} onChange={(e) => set({ oreMap: e.target.checked, ...(ore ? {} : { ore: 'Quantainium' }) })} />
        <span className="ovl-switch" aria-hidden />
        <span className="ovl-toggle-label">Show on map</span>
      </label>
      <input
        className="search-input ore-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && matches[0] && pick(matches[0].name)}
        placeholder="SEARCH ORES…"
        aria-label="Search ores"
        spellCheck={false}
      />
      {(['ship', 'vehicle', 'hand'] as MiningMethod[]).map((method) => {
        const group = matches.filter((o) => o.places[0].method === method)
        return group.length > 0 && (
          <div key={method} className="ore-group">
            <span>{METHOD_LABELS[method]} mining</span>
            <div className="ovl-chips">
              {group.map((o) => (
                <button key={o.name} type="button" className={`ovl-chip ${on && o.name === ore?.name ? 'active' : ''}`} onClick={() => pick(o.name)}>{o.name}</button>
              ))}
            </div>
          </div>
        )
      })}
      {data && !matches.length && <p className="ovl-note">No ore called “{query}”.</p>}
      {on && ore && (
        <>
          <Signature ore={ore} />
          <MyFinds ore={ore.name} />
          <Scale top={topShare(ore)} />
          <ul className="ore-places">
            {places.map((p) => {
              const known = p.system !== system || Boolean(getBody(p.id))
              return (
                <li key={p.system + p.id}>
                  <button type="button" disabled={!known} onClick={() => go(p)} title={p.system === system ? 'Show on the map' : `Open ${systemName(p.system)}`}>
                    <i style={{ background: heatColor(p.share / topShare(ore)) }} />
                    <span>{p.name}{p.system !== system && <small> {systemName(p.system)}</small>}</span>
                    <span title="Ore quality">Q {p.quality[0]}–{p.quality[1]}</span>
                    <strong>{p.share}%</strong>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <p className="ovl-note">
        Shares count rocks of the same mining type. A ring means the ore is on that world, but not where. Log rocks as you find them and those areas are shaded, from blue for one find to red for {HOT} or more close together. They show where you have looked as much as where the ore is. Apart from that, only Arial and Hurston have known areas, and only for some ores: there the ground is coloured, and grey on acidic ground where the ore never spawns. Those edges are estimated from the surface colours. {data && `From the Star Citizen Wiki, game version ${data.version}.`}
      </p>
    </PanelSection>
  )
}

/** Key for the ore colours, over the map. */
export function OreLegend() {
  const finds = useOreFinds((s) => s.finds)
  const note = useOreFinds((s) => s.note)
  const { on, ore } = useChosenOre()
  const system = useSystemStore((s) => s.systemId)
  const set = useOverlayStore((s) => s.set)
  if (!on || !ore) return null
  const here = ore.places.some((p) => p.system === system)
  const mine = finds.filter((f) => f.ore === ore.name && f.system === system).length
  return (
    <div className="ore-legend">
      <div>
        <strong>{ore.name}</strong>
        <button type="button" onClick={() => set({ oreMap: false })} aria-label="Turn off the ore map" title="Turn off the ore map">×</button>
      </div>
      <Signature ore={ore} />
      {here ? <Scale top={topShare(ore)} /> : <small>Not found in {systemName(system)}</small>}
      {here && <small>Share of rocks · ring: place unknown</small>}
      {mine > 0 && <small className="ore-legend-finds">White dots: your {mine} {mine === 1 ? 'find' : 'finds'}. Shaded blue for one, red for {HOT}+ close together</small>}
      {note && <small className="ore-legend-finds" role="status">{note.text}</small>}
    </div>
  )
}

/** Every ore on one world, by mining method. */
export function OresHere({ bodyId }: { bodyId: string }) {
  const data = useOres()
  const system = useSystemStore((s) => s.systemId)
  const set = useOverlayStore((s) => s.set)
  const all = data ? oresAt(data.ores, system, bodyId) : []
  if (!all.length) return null
  return (
    <div className="info-section">
      <div className="section-title">Ores</div>
      {(['ship', 'vehicle', 'hand'] as MiningMethod[]).map((method) => {
        const group = all.filter((p) => p.method === method)
        return group.length > 0 && (
          <div key={method} className="ore-group">
            <span>{METHOD_LABELS[method]} mining</span>
            <div className="ovl-chips">
              {group.map((p) => (
                <button key={p.ore} type="button" className="ovl-chip" title={`Show ${p.ore} on the map`} onClick={() => set({ ore: p.ore, oreMap: true })}>{p.ore} {p.share}%</button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
