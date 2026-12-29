import { hasClouds } from '@/map/lushWorld'
import { OresHere } from '@/components/OreFinder'
import { useLiveConditions } from '@/hooks/useTelemetry'
import { useEffect, useMemo, useState } from 'react'
import { toSurfaceM } from '@/nav/liveNav'
import { getBody, getBodyPois, formatDistance, distanceMeters, getRenderableBodies, type MapPlace } from '@/data/stanton'
import { fetchWikiInfo, type WikiInfo } from '@/wiki/starcitizenWiki'
import { useNavStore } from '@/store/navStore'
import { useNotesStore, usePlaceNote } from '@/store/notesStore'
import { useSystemStore } from '@/store/systemStore'
import { isSystemId, systemName, type SystemId } from '@/data/systems'
import { currentGlobalPosition, isSurfaceOffset, latLonOf } from '@/nav/frames'
import { formatClock, formatWait, sunAt } from '@/nav/sun'
import { useDiscovered, useShown } from '@/map/known'
import { markDiscovered } from '@/store/journalStore'
import { openGuide, useGuide, writeAbout } from '@/store/guideStore'
import { POI_FILTER_LABELS, poiFilterKey, type PoiFilterKey } from '@/map/poiFilters'

function placeBlurb(place: MapPlace, wiki: WikiInfo | null): string {
  const wikiDesc = wiki?.rawFound ? wiki.description?.trim() : ''
  if (wikiDesc) return wikiDesc
  const meta = place.meta?.description?.trim()
  if (meta) return meta
  const own = place.description?.trim()
  if (own) return own
  const kind = String(place.poiType ?? place.kind).replace(/-/g, ' ')
  if (place.containerName) return `${kind} on ${place.containerName}.`
  if (place.shape === 'asteroid') return `Large asteroid in the mapped system.`
  if (place.kind === 'planet') return `Planet in the mapped system.`
  if (place.kind === 'moon') return `Moon in the mapped system.`
  if (place.kind === 'star') return `System primary star.`
  if (place.kind === 'lagrange') return `Lagrange point.`
  if (place.kind === 'jumppoint') return `Jump point${place.linkSystem ? ` toward ${systemName(place.linkSystem)}` : ''}.`
  return `${kind} navigation marker.`
}

const AU_M = 149_597_870_700

function Fact({ k, v }: { k: string; v: string | number | undefined | null }) {
  if (v === undefined || v === null || v === '') return null
  return (
    <div className="fact">
      <span>{k}</span>
      <strong>{v}</strong>
    </div>
  )
}

/** Local time at a place on the ground, and how long its light lasts. */
function DaylightFacts({ place, host }: { place: MapPlace; host: MapPlace }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000)
    return () => window.clearInterval(timer)
  }, [])
  const sun = sunAt(place.localKm!, host, now)
  if (!sun) return null
  return (
    <>
      <Fact k="Local time" v={`${formatClock(sun)} · ${sun.phase}`} />
      <Fact k={sun.up ? 'Sunset in' : 'Sunrise in'} v={sun.changeS == null ? 'Never here' : formatWait(sun.changeS)} />
    </>
  )
}

function fmtKm(km: number) {
  return km >= 10_000 ? `${(km / 1000).toFixed(1)} Mm` : `${km.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`
}

/** Locally known facts: physical data for bodies, coordinates + starmap.space details for POIs. */
function PlaceFacts({ place }: { place: MapPlace }) {
  const isBody = place.kind === 'planet' || place.kind === 'moon' || place.kind === 'star'
  const live = useLiveConditions(place.id)
  const container = place.containerId ? getBody(place.containerId) : undefined
  const pos = currentGlobalPosition(place)
  const star = getRenderableBodies().find((b) => b.kind === 'star')
  const fromStar = star ? distanceMeters(pos, star.position) : null
  const meta = place.meta

  const geo = useMemo(() => {
    if (!place.localKm || !container?.radiusKm) return null
    const { lat, lon, radiusKm } = latLonOf(place.localKm)
    return { lat, lon, alt: radiusKm - container.radiusKm }
  }, [place.localKm, container?.radiusKm])

  const services = meta
    ? [
        meta.landingPads ? `${meta.landingPads} landing pad${meta.landingPads > 1 ? 's' : ''}` : null,
        meta.vehiclePads ? `${meta.vehiclePads} vehicle pad${meta.vehiclePads > 1 ? 's' : ''}` : null,
        meta.terminals ? `${meta.terminals} terminal${meta.terminals > 1 ? 's' : ''}` : null,
        meta.medBay ? 'Med bay' : null,
        meta.armistice ? 'Armistice zone' : null,
        meta.noFly ? 'No-fly zone' : null,
        meta.trespass ? 'Trespass zone' : null,
        meta.atmosphere ? 'Breathable interior' : null,
      ].filter(Boolean)
    : []

  return (
    <>
      <div className="info-section facts">
        <div className="section-title">{isBody ? 'Body data' : 'Location'}</div>
        <div className="fact-grid">
          {isBody && place.radiusKm && <Fact k="Radius" v={fmtKm(place.radiusKm)} />}
          {isBody && place.radiusKm && <Fact k="Diameter" v={fmtKm(place.radiusKm * 2)} />}
          {isBody && place.rotationSpeedHours ? (
            <Fact k="Day length" v={`${place.rotationSpeedHours.toFixed(2)} h`} />
          ) : null}
          {isBody && place.omRadiusKm && <Fact k="OM radius" v={fmtKm(place.omRadiusKm)} />}
          {live && (
            <div className="fact" style={{ gridColumn: '1 / -1' }}>
              <span>Live conditions where you are</span>
              <strong style={{ whiteSpace: 'normal' }}>{live}</strong>
            </div>
          )}
          {hasClouds(place.id) && <Fact k="Clouds shown" v="Illustrative, not live" />}
          {meta?.type && <Fact k="Type" v={meta.subtype ? `${meta.type} · ${meta.subtype}` : meta.type} />}
          {container && <Fact k="Host" v={container.name} />}
          {meta?.faction && <Fact k="Faction" v={meta.faction} />}
          {geo && <Fact k="Lat / Lon" v={`${geo.lat.toFixed(3)}° / ${geo.lon.toFixed(3)}°`} />}
          {place.localKm && container && isSurfaceOffset(place.localKm, container) && <DaylightFacts place={place} host={container} />}
          {geo && <Fact k="Altitude" v={fmtKm(Math.max(geo.alt, 0))} />}
          {meta && (meta.tempMin !== undefined || meta.tempMax !== undefined) && (
            <Fact k="Temperature" v={`${meta.tempMin ?? '?'} … ${meta.tempMax ?? '?'} °C`} />
          )}
          {fromStar !== null && fromStar > 0 && <Fact k="From star" v={`${(fromStar / AU_M).toFixed(3)} AU`} />}
          <Fact
            k="Global XYZ"
            v={`${(pos[0] / 1e9).toFixed(3)}, ${(pos[1] / 1e9).toFixed(3)}, ${(pos[2] / 1e9).toFixed(3)} Gm`}
          />
          {meta?.nextQt && <Fact k="Nearest QT" v={meta.nextQt} />}
        </div>
        {place.fromPlayers && <div className="muted fact-source">Sent in by a player</div>}
        {services.length > 0 && (
          <div className="info-pills">
            {services.map((s) => (
              <span key={s!} className="info-pill">
                {s}
              </span>
            ))}
          </div>
        )}
        {(meta?.missions || meta?.defenses || meta?.npcs || meta?.loot || meta?.entries) && (
          <div className="fact-notes">
            {meta.entries && <div><span>Entries</span> {meta.entries}</div>}
            {meta.defenses && <div><span>Defenses</span> {meta.defenses}</div>}
            {meta.npcs && <div><span>NPCs</span> {meta.npcs}</div>}
            {meta.missions && <div><span>Missions</span> {meta.missions}</div>}
            {meta.loot && <div><span>Loot</span> {meta.loot}</div>}
          </div>
        )}
        {meta && <div className="muted fact-source">Community data · {place.containerId === 'nyx-i' ? 'Quantum' : 'starmap.space'}</div>}
      </div>
      {isBody && place.kind !== 'star' && <BodySummary body={place} />}
    </>
  )
}

/** Every mapped location on a body, grouped by category; click to fly the camera there. */
function BodySummary({ body }: { body: MapPlace }) {
  const [open, setOpen] = useState<PoiFilterKey | null>(null)
  const shown = useShown()
  const groups = useMemo(() => {
    const map = new Map<PoiFilterKey, MapPlace[]>()
    for (const p of getBodyPois(body.id)) {
      if (p.kind === 'orbital-marker' || !shown(p)) continue
      const k = poiFilterKey(p)
      if (!map.has(k)) map.set(k, [])
      map.get(k)!.push(p)
    }
    for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name))
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length)
  }, [body.id, shown])
  const total = groups.reduce((n, [, l]) => n + l.length, 0)
  if (!total) return null

  const fly = (id: string) => {
    const nav = useNavStore.getState()
    nav.setSelectedBodyId(id)
    nav.requestFocus(id)
  }

  return (
    <div className="info-section body-summary">
      <div className="section-title">Locations · {total}</div>
      {groups.map(([k, list]) => (
        <div key={k} className="bs-group">
          <button type="button" className="bs-head" onClick={() => setOpen(open === k ? null : k)}>
            <span>{POI_FILTER_LABELS[k]}</span>
            <span className="muted">{list.length}</span>
            <span className="bs-caret">{open === k ? '▾' : '▸'}</span>
          </button>
          {open === k && (
            <ul className="bs-list">
              {list.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => fly(p.id)}>
                    {p.name}
                    {p.qtMarker && <span className="bs-qt">QT</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  )
}

/** What the player's own field guide has on this world or place. */
function GuideLink({ place }: { place: MapPlace }) {
  const system = useSystemStore((s) => s.systemId)
  const entries = useGuide((s) => s.entries)
  if (place.kind === 'star') return null
  const key = `${system}/${place.id}`
  if (place.kind === 'planet' || place.kind === 'moon') {
    const n = entries.filter((e) => e.system === system && e.world?.id === place.id).length
    return <button type="button" className="ghost-btn" onClick={() => openGuide({ page: 'world', key })}>Field guide{n > 0 && ` · ${n} ${n === 1 ? 'entry' : 'entries'}`}</button>
  }
  const own = entries.filter((e) => e.place?.key === key)
  return (
    <>
      {own.map((e) => <button key={e.id} type="button" className="ghost-btn" onClick={() => openGuide({ page: 'entry', id: e.id })}>Field guide · {e.title}</button>)}
      <button type="button" className="ghost-btn" onClick={() => writeAbout(place)}>{own.length ? 'Describe something else here' : 'Describe in my field guide'}</button>
    </>
  )
}

export function InfoPanel() {
  const selectedBodyId = useNavStore((s) => s.selectedBodyId)
  const infoOpen = useNavStore((s) => s.infoOpen)
  const setInfoOpen = useNavStore((s) => s.setInfoOpen)
  const player = useNavStore((s) => s.player)
  const destination = useNavStore((s) => s.destination)
  const waypoints = useNavStore((s) => s.waypoints)
  const setDestinationFromPlace = useNavStore((s) => s.setDestinationFromPlace)
  const appendPlaceAsWaypoint = useNavStore((s) => s.appendPlaceAsWaypoint)
  const clearRoute = useNavStore((s) => s.clearRoute)
  const setHint = useNavStore((s) => s.setHint)
  const place = selectedBodyId ? getBody(selectedBodyId) : null
  const found = useDiscovered(place)
  const savedNote = usePlaceNote(place?.id ?? null)
  const setNote = useNotesStore((s) => s.setNote)
  const removeNote = useNotesStore((s) => s.removeNote)
  const [wiki, setWiki] = useState<WikiInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [cardTab, setCardTab] = useState<'details' | 'notes'>('details')
  const [editingNote, setEditingNote] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')

  useEffect(() => {
    if (!infoOpen || !place) {
      setWiki(null)
      setEditingNote(false)
      return
    }
    let cancelled = false
    setLoading(true)
    void fetchWikiInfo(place.name).then((info) => {
      if (!cancelled) {
        setWiki(info)
        setLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [infoOpen, place?.id, place?.name])

  useEffect(() => {
    setCardTab('details')
    setConfirmDelete(false)
  }, [place?.id])

  useEffect(() => {
    setNoteDraft(savedNote?.text ?? '')
    setEditingNote(false)
    setConfirmDelete(false)
  }, [place?.id, savedNote?.text])

  if (!place) return null

  const dist =
    player && place
      ? formatDistance(toSurfaceM(place, distanceMeters([player.x, player.y, player.z], currentGlobalPosition(place))))
      : null
  const description = placeBlurb(place, wiki)

  const saveNote = () => {
    setNote(place.id, place.name, noteDraft)
    setEditingNote(false)
    setHint(noteDraft.trim() ? `Note saved · ${place.name}` : `Note cleared · ${place.name}`)
  }

  return (
    <div className="info-chrome">
      <button
        type="button"
        className={`info-i-btn ${infoOpen ? 'active' : ''}`}
        title="Object information"
        onClick={() => setInfoOpen(!infoOpen)}
      >
        i
      </button>

      {infoOpen && (
        <aside className="info-panel ark-float-panel">
          <div className="info-panel-top">
            <div className="info-tags">
              <span className="info-tag">{place.shape ?? place.kind}</span>
              {place.containerName && <span className="info-tag dim">{place.containerName}</span>}
              {place.qtMarker && <span className="info-tag qt">Quantum travel</span>}
            </div>
            <button type="button" className="icon-btn" onClick={() => setInfoOpen(false)}>
              ×
            </button>
          </div>

          <h2 className="info-title">{wiki?.title ?? place.name}</h2>
          {wiki?.classification && <div className="info-class">{wiki.classification}</div>}

          {dist && (
            <div className="info-distance">
              <strong>{dist}</strong>
              <span>FROM YOUR FIX</span>
            </div>
          )}

          {found !== null && (
            <button type="button" className="ghost-btn" title="With explorer mode on, the map shows only places you have discovered." onClick={() => markDiscovered(place, !found)}>
              {found ? 'Hide until discovered' : 'Mark as discovered'}
            </button>
          )}

          <GuideLink place={place} />

          <div className="info-tabs" role="tablist" aria-label="Object card">
            <button
              type="button"
              role="tab"
              aria-selected={cardTab === 'details'}
              className={`info-tab${cardTab === 'details' ? ' active' : ''}`}
              onClick={() => setCardTab('details')}
            >
              Details
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={cardTab === 'notes'}
              className={`info-tab${cardTab === 'notes' ? ' active' : ''}${savedNote?.text ? ' has-note' : ''}`}
              onClick={() => setCardTab('notes')}
            >
              Notes
            </button>
          </div>

          {cardTab === 'notes' ? (
          <div className="info-section info-notes-block" role="tabpanel">
            <div className="info-notes-head">
              <div className="section-title">Your note</div>
              <button
                type="button"
                className={`icon-btn info-note-pencil ${editingNote ? 'active' : ''}`}
                title={editingNote ? 'Cancel editing' : 'Edit note'}
                onClick={() => {
                  if (editingNote) {
                    setNoteDraft(savedNote?.text ?? '')
                    setEditingNote(false)
                    setConfirmDelete(false)
                  } else {
                    setEditingNote(true)
                    setConfirmDelete(false)
                  }
                }}
              >
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
                  <path
                    d="M11.5 1.5l3 3L5 14H2v-3L11.5 1.5zM9.8 3.2l3 3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
            {editingNote ? (
              <div className="info-note-edit">
                <textarea
                  className="info-note-input"
                  value={noteDraft}
                  rows={4}
                  placeholder="Landing pads, cargo tips, mission context…"
                  autoFocus
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setNoteDraft(savedNote?.text ?? '')
                      setEditingNote(false)
                      setConfirmDelete(false)
                    }
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveNote()
                  }}
                />
                <div className="info-route-actions">
                  <button type="button" className="ghost-btn" onClick={saveNote}>
                    Save note
                  </button>
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => {
                      if (savedNote?.text) {
                        setConfirmDelete(true)
                        return
                      }
                      setNoteDraft('')
                      setEditingNote(false)
                    }}
                  >
                    {savedNote?.text ? 'Delete' : 'Clear'}
                  </button>
                </div>
                {confirmDelete && (
                  <div className="notes-confirm">
                    <span>Delete this note?</span>
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => {
                        removeNote(place.id)
                        setNoteDraft('')
                        setEditingNote(false)
                        setConfirmDelete(false)
                        setHint(`Note deleted · ${place.name}`)
                      }}
                    >
                      Delete
                    </button>
                    <button type="button" className="ghost-btn" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ) : savedNote?.text ? (
              <>
                <p className="info-note-text">{savedNote.text}</p>
                {confirmDelete ? (
                  <div className="notes-confirm">
                    <span>Delete this note?</span>
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => {
                        removeNote(place.id)
                        setNoteDraft('')
                        setConfirmDelete(false)
                        setHint(`Note deleted · ${place.name}`)
                      }}
                    >
                      Delete
                    </button>
                    <button type="button" className="ghost-btn" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="info-route-actions">
                    <button type="button" className="ghost-btn" onClick={() => setConfirmDelete(true)}>
                      Delete note
                    </button>
                  </div>
                )}
              </>
            ) : (
              <p className="muted">No note yet — tap the pencil to write one.</p>
            )}
          </div>
          ) : (
          <>
          <div className="info-section info-desc-block">
            <div className="section-title">Description</div>
            {loading && !wiki ? (
              <p className="muted">Loading description…</p>
            ) : (
              <p className="info-desc">{description}</p>
            )}
          </div>

          <PlaceFacts place={place} />
          {(place.kind === 'planet' || place.kind === 'moon') && <OresHere bodyId={place.id} />}

          {isSystemId(place.linkSystem) && (
            <button
              type="button"
              className="ghost-btn jump-btn"
              onClick={() => useSystemStore.getState().setSystem(place.linkSystem as SystemId, { viaJump: true })}
            >
              Jump to {systemName(place.linkSystem)} ›
            </button>
          )}

          <div className="info-section">
            <div className="section-title">Route</div>
            <p className="muted">
              {wiki?.travel.quantumMarker || place.qtMarker
                ? `${place.name} has a quantum beacon — you can QT straight there.`
                : 'Selecting an object does not set a route. Use Route to or add a stop deliberately.'}
            </p>
            <div className="info-route-actions">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  setDestinationFromPlace(place)
                  setHint(`Route to ${place.name}`)
                }}
              >
                Route to
              </button>
              <button
                type="button"
                className="ghost-btn"
                disabled={destination?.id === place.id}
                title={
                  destination
                    ? 'Add as a stop before the current destination'
                    : 'Start a route with this as the destination'
                }
                onClick={() => {
                  appendPlaceAsWaypoint(place)
                  setHint(
                    destination
                      ? `Added stop · ${place.name}`
                      : `Route to ${place.name}`,
                  )
                }}
              >
                {destination ? 'Add stop' : 'Start route'}
              </button>
              {(destination || waypoints.length > 0) && (
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    clearRoute()
                    setHint('Route cleared')
                  }}
                >
                  Clear route
                </button>
              )}
            </div>
            {destination && (
              <p className="muted info-route-status">
                Active · {waypoints.length ? `${waypoints.length} stop${waypoints.length === 1 ? '' : 's'} → ` : ''}
                {destination.name}
              </p>
            )}
          </div>

          {loading && <p className="muted">Loading wiki…</p>}

          {!loading && wiki && (
            <>
              {(wiki.services.length > 0 || wiki.shops.length > 0) && (
                <div className="info-section">
                  <div className="section-title">Services</div>
                  <div className="info-pills">
                    {[...wiki.services, ...wiki.shops].slice(0, 14).map((s) => (
                      <span key={s} className="info-pill">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="info-meta muted">
                {wiki.jurisdiction && <div>Jurisdiction · {wiki.jurisdiction}</div>}
                {wiki.operator && <div>Operator · {wiki.operator}</div>}
                <a className="info-link" href={wiki.pageUrl} target="_blank" rel="noreferrer">
                  Open on Star Citizen Wiki ↗
                </a>
              </div>
            </>
          )}
          </>
          )}
        </aside>
      )}
    </div>
  )
}
