import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { GuideIcon } from '@/components/GuideIcon'
import { PanelSection } from '@/components/PanelSection'
import { getBodies, getBody } from '@/data/stanton'
import { useOres } from '@/data/ores'
import { systemName } from '@/data/systems'
import { downloadBlob } from '@/nav/download'
import { CATEGORIES, CATEGORY_IDS, MOST, ORIGINS, contents, coordinates, discovery, groundKm, search, standing, unwritten, worldKey, type Category, type Entry, type Located, type Photo, type Sighting, type WorldPage } from '@/nav/guide'
import { MOST_RADIUS_KM, areaKm2 } from '@/nav/ground'
import { formatDistance } from '@/data/stanton'
import { formatClock, sunAt } from '@/nav/sun'
import { addPhotos, airHere, backup, change, changeFirst, discard, dropEntry, dropSighting, edit, flyToWorld, here, locate, newSighting, pictureOf, restore, routeTo, saveDraft, saveSighting, show, showPins, spotOfPlace, useGuide, write, writeVisited } from '@/store/guideStore'
import { useJournal } from '@/store/journalStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import './journal.css'
import './guide.css'

const day = (at: number) => new Date(at).toLocaleDateString([], { dateStyle: 'medium' })
const moment = (at: number) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`
const entriesOf = (n: number) => count(n, 'entry', 'entries')

/** What the player found on every world, in their own words and photos. */
export function FieldGuide() {
  const { state, view, draft } = useGuide()
  const top = useRef<HTMLDivElement>(null)
  // Every page starts at its top.
  useEffect(() => { top.current?.closest('.float-body')?.scrollTo(0, 0) }, [view])
  return (
    <div ref={top} className="jr fg">
      {state === 'failed' && <p className="jr-warn" role="alert">Your field guide can’t be read, so nothing can be added to it. Restart the app to try again.</p>}
      {draft && view.page !== 'edit' && <button type="button" className="ovl-chip active" onClick={() => show({ page: 'edit' })}>Continue writing: {draft.title || 'new entry'}</button>}
      {state === 'loading' ? <p className="muted">Opening your field guide…</p>
        : view.page === 'world' ? <World key={view.key} id={view.key} />
          : view.page === 'entry' ? <EntryPage key={view.id} id={view.id} />
            : view.page === 'edit' && draft ? <Editor key={draft.id} draft={draft} />
              : view.page === 'backup' ? <Backup /> : <Contents />}
    </div>
  )
}

/** The journal is changed in place, and `rev` tells when. */
function usePages() {
  const entries = useGuide((s) => s.entries)
  const { journal, rev } = useJournal()
  return useMemo(() => contents(entries, journal), [entries, journal, rev]) // eslint-disable-line react-hooks/exhaustive-deps
}

function Shot({ id, size = 'thumb', alt = '' }: { id: string; size?: 'full' | 'thumb'; alt?: string }) {
  const [url, setUrl] = useState<string | null>()
  useEffect(() => {
    let on = true, made: string | undefined
    pictureOf(id, size).then((blob) => { if (on) setUrl(blob ? (made = URL.createObjectURL(blob)) : null) }, () => on && setUrl(null))
    return () => { on = false; if (made) URL.revokeObjectURL(made) }
  }, [id, size])
  return url ? <img src={url} alt={alt} draggable={false} /> : <span className="fg-noshot">{url === null ? 'Photo can’t be read' : ''}</span>
}

const Trail = ({ children }: { children: ReactNode }) => <nav className="fg-trail" aria-label="Field guide"><button type="button" className="ovl-chip" onClick={() => show({ page: 'contents' })}>‹ All worlds</button>{children}</nav>

function EntryCard({ e, world }: { e: Entry; world?: boolean }) {
  return (
    <button type="button" className="fg-card" onClick={() => show({ page: 'entry', id: e.id })}>
      <span className="fg-shot" style={{ color: CATEGORIES[e.category].color }}>{e.photos.length ? <Shot id={e.photos[0].id} /> : <GuideIcon category={e.category} size={34} />}</span>
      <strong>{e.title}</strong>
      <small>{[e.kind || CATEGORIES[e.category].name, world && (e.world?.name ?? 'Open space')].filter(Boolean).join(' · ')}</small>
      <small>{day(discovery(e).at)}{e.sightings.length > 1 && ` · seen ${e.sightings.length} times`}</small>
    </button>
  )
}

// ---------------------------------------------------------------- contents

function Contents() {
  const { entries, pins } = useGuide()
  const pages = usePages()
  const [query, setQuery] = useState('')
  const [only, setOnly] = useState<Category | null>(null)
  const written = pages.filter((p) => p.entries.length), blank = pages.filter((p) => !p.entries.length)
  const found = query.trim() || only ? search(entries, query, only) : null
  const photos = written.reduce((n, p) => n + p.photos, 0)
  return (
    <>
      <p className="fg-lead">{entries.length ? `${entriesOf(entries.length)} on ${count(written.length, 'world')}, with ${count(photos, 'photo')}.` : 'Your journal records where you have been. Write down here what you found there: rocks, plants, creatures, weather, wrecks and views.'}</p>
      <div className="ovl-chips">
        <button type="button" className="ovl-chip active" onClick={() => write()}>+ New entry</button>
        <button type="button" className={`ovl-chip ${pins ? 'active' : ''}`} aria-pressed={pins} onClick={() => showPins(!pins)}>Show on the map</button>
        <button type="button" className="ovl-chip" onClick={() => show({ page: 'backup' })}>Backup</button>
      </div>
      {entries.length > 0 && (
        <>
          <input type="search" className="fg-search" placeholder="Search your field guide" aria-label="Search your field guide" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="ovl-chips" role="group" aria-label="Show one category">
            {CATEGORY_IDS.filter((c) => entries.some((e) => e.category === c)).map((c) => (
              <button key={c} type="button" className={`ovl-chip fg-cat ${only === c ? 'active' : ''}`} aria-pressed={only === c} onClick={() => setOnly(only === c ? null : c)}><GuideIcon category={c} size={14} />{CATEGORIES[c].name}</button>
            ))}
          </div>
        </>
      )}
      {found ? (
        <PanelSection title="Found" actions={<span className="panel-count">{found.length}</span>}>
          {found.length ? <div className="fg-cards">{found.map((e) => <EntryCard key={e.id} e={e} world />)}</div> : <p className="muted">No entry has all of these words.</p>}
        </PanelSection>
      ) : (
        <>
          {written.length > 0 && (
            <div className="fg-cards worlds">
              {written.map((p) => (
                <button key={p.key} type="button" className="fg-card" onClick={() => show({ page: 'world', key: p.key })}>
                  <span className="fg-shot" style={{ color: getBody(p.id ?? '')?.color ?? 'var(--accent)' }}>{p.cover ? <Shot id={p.cover} /> : <span className="fg-globe" />}</span>
                  <strong>{p.name}</strong>
                  <small>{systemName(p.system)} · {entriesOf(p.entries.length)}</small>
                  <span className="fg-meter" title={`${p.categories} of ${CATEGORY_IDS.length} categories`} aria-label={`${p.categories} of ${CATEGORY_IDS.length} categories`}>{CATEGORY_IDS.map((c) => <i key={c} style={p.entries.some((e) => e.category === c) ? { background: CATEGORIES[c].color } : undefined} />)}</span>
                </button>
              ))}
            </div>
          )}
          {blank.length > 0 && (
            <PanelSection title="Visited, not described yet" hint="Worlds in your journal that have no entry.">
              <ul className="jr-list">
                {blank.map((p) => <li key={p.key}><button type="button" className="jr-name" onClick={() => show({ page: 'world', key: p.key })}><strong>{p.name}</strong> <span className="muted">{systemName(p.system)}</span></button><small>{count(p.visits, 'visit')}, last on {day(p.lastAt)}</small></li>)}
              </ul>
            </PanelSection>
          )}
        </>
      )}
      <p className="muted">Your field guide stays on this computer. Nothing in it is sent anywhere.</p>
    </>
  )
}

// ---------------------------------------------------------------- one world

const PLACES = 6

function World({ id }: { id: string }) {
  const page = usePages().find((p) => p.key === id)
  const { entries } = useGuide()
  const { journal, rev } = useJournal()
  const system = useSystemStore((s) => s.systemId)
  const ready = useNavStore((s) => s.ready)
  const [all, setAll] = useState(false)
  const left = useMemo(() => (page ? unwritten(entries, journal, page) : []), [entries, journal, rev, page]) // eslint-disable-line react-hooks/exhaustive-deps
  const [other, bodyId] = [id.split('/')[0], id.slice(id.indexOf('/') + 1)]
  const body = other === system && ready && bodyId ? getBody(bodyId) : undefined
  // Opened from the map, for a world the player has not been to.
  const w: WorldPage | null = page ?? (body ? { key: id, system, id: body.id, name: body.name, entries: [], categories: 0, photos: 0, visits: 0, lastAt: 0 } : null)
  if (!w) return <Trail><span className="muted">This world has no entries.</span></Trail>
  const been = journal.worlds[id]
  const world = w.id ? { id: w.id, name: w.name } : null
  const start = (category: Category) => () => write({ category, world, system: w.system })
  const empty = CATEGORY_IDS.filter((c) => !w.entries.some((e) => e.category === c))
  const share = been && body?.radiusKm && body.radiusKm <= MOST_RADIUS_KM && !been.unturned ? been.km2 / areaKm2(1, body.radiusKm) : null
  return (
    <>
      <Trail>{w.id && <button type="button" className="ovl-chip" onClick={() => flyToWorld(w.system, w.id!)}>Show on the map</button>}</Trail>
      <header className="fg-title"><h3>{w.name}</h3><small>Field guide · {systemName(w.system)}</small></header>
      <dl className="jr-stats">
        <div><dt>Entries</dt><dd>{w.entries.length}<small>{w.categories} of {CATEGORY_IDS.length} categories</small></dd></div>
        {been && <div><dt>First visit</dt><dd>{day(been.firstAt)}<small>{count(been.visits, 'visit')}, {count(been.landings, 'landing')}</small></dd></div>}
        {share != null && share > 0 && <div><dt>Explored</dt><dd>{share < 0.001 ? '< 0.1' : (share * 100).toFixed(1)}%</dd></div>}
        {been?.high && been.low && <div><dt>Ground seen</dt><dd>{Math.round(been.low.m).toLocaleString()} to {Math.round(been.high.m).toLocaleString()} m</dd></div>}
        {body?.radiusKm && <div><dt>Radius</dt><dd>{Math.round(body.radiusKm).toLocaleString()} km</dd></div>}
        {body?.rotationSpeedHours ? <div><dt>Day length</dt><dd>{body.rotationSpeedHours.toFixed(2)} h</dd></div> : null}
      </dl>
      {CATEGORY_IDS.filter((c) => !empty.includes(c)).map((c) => {
        const list = w.entries.filter((e) => e.category === c).sort((a, b) => a.title.localeCompare(b.title))
        return (
          <section key={c} className="fg-chapter" style={{ '--cat': CATEGORIES[c].color } as React.CSSProperties}>
            <h4><GuideIcon category={c} /><span>{CATEGORIES[c].name}</span><span className="panel-count">{list.length}</span><button type="button" className="ovl-chip" aria-label={`Add to ${CATEGORIES[c].name}`} onClick={start(c)}>+ Add</button></h4>
            <div className="fg-cards">{list.map((e) => <EntryCard key={e.id} e={e} />)}</div>
          </section>
        )
      })}
      {empty.length > 0 && (
        <PanelSection title={w.entries.length ? 'Still empty' : 'Start with'}>
          <div className="ovl-chips">{empty.map((c) => <button key={c} type="button" className="ovl-chip fg-cat" onClick={start(c)}><GuideIcon category={c} size={14} />{CATEGORIES[c].name}</button>)}</div>
        </PanelSection>
      )}
      {left.length > 0 && (
        <PanelSection title="Been there, not described yet" hint="Places here from your journal." actions={<span className="panel-count">{left.length}</span>}>
          <ul className="jr-list">
            {left.slice(0, all ? undefined : PLACES).map((p) => <li key={p.key}><strong>{p.name}</strong><span className="jr-acts"><button type="button" className="ovl-chip" onClick={() => writeVisited(p, world)}>Describe</button></span><small>{day(p.lastAt)}{!p.id && ' · not on the map'}</small></li>)}
          </ul>
          {!all && left.length > PLACES && <button type="button" className="ghost-btn" onClick={() => setAll(true)}>Show all {left.length}</button>}
        </PanelSection>
      )}
    </>
  )
}

// ---------------------------------------------------------------- one entry

/** Local time where it was seen, if the map of its system is loaded and it is known how the world turns. */
function clockAt(system: string, s: Sighting) {
  const body = system === useSystemStore.getState().systemId && s.spot?.body ? getBody(s.spot.body) : undefined
  const km = s.spot && body && groundKm(s.spot)
  const sun = km && body ? sunAt(km, body, s.at) : null
  return sun ? `${formatClock(sun)}, ${sun.phase}` : null
}
const originOf = (spot: Located) => ORIGINS[spot.by] + (spot.within ? `, within ${formatDistance(spot.within)}` : '')

function EntryPage({ id }: { id: string }) {
  const e = useGuide((s) => s.entries.find((x) => x.id === id))
  const build = useGuide((s) => s.build)
  useNavStore((s) => s.ready)
  const [open, setOpen] = useState<number | null>(null)
  const [sure, setSure] = useState(false)
  const [form, setForm] = useState<Sighting | null>(null)
  if (!e) return <Trail><span className="muted">This entry is gone.</span></Trail>
  const first = discovery(e), cat = CATEGORIES[e.category], now = standing(e, build)
  const clock = clockAt(e.system, first)
  const placed = e.sightings.some((s) => s.spot)
  const again = (gone: boolean) => { const at = here(); const fits = at && at.body === (e.world?.id ?? null) ? at : null; setForm({ ...newSighting(fits, !!fits), ...(gone ? { gone: true as const } : {}) }) }
  return (
    <article className="fg-entry" style={{ '--cat': cat.color } as React.CSSProperties}>
      <Trail><button type="button" className="ovl-chip" onClick={() => show({ page: 'world', key: worldKey(e.system, e.world) })}>‹ {e.world?.name ?? 'Open space'}</button></Trail>
      <header className="fg-title"><span className="fg-tag"><GuideIcon category={e.category} size={15} />{cat.name}</span><h3>{e.title}</h3>{e.kind && <em>{e.kind}</em>}</header>
      {now && ('gone' in now ? <p className="jr-warn">No longer there when you looked on {day(now.gone.at)}.</p> : <p className="jr-warn">Last seen in version {now.unchecked}. You have not checked it in the current version.</p>)}
      {e.photos.length > 0 && (
        <div className="fg-plates">
          {e.photos.map((p, i) => <figure key={p.id} className={i ? '' : 'cover'}><button type="button" aria-label={`Enlarge photo ${i + 1}`} onClick={() => setOpen(i)}><Shot id={p.id} size={i ? 'thumb' : 'full'} alt={p.caption || e.title} /></button>{p.caption && <figcaption>{p.caption}</figcaption>}</figure>)}
        </div>
      )}
      <dl className="fg-facts">
        <dt>Observed</dt><dd>{moment(first.at)}</dd>
        <dt>Game build</dt><dd>{first.build || 'Not recorded'}</dd>
        <dt>World</dt><dd>{e.world?.name ?? 'Open space'}, {systemName(e.system)}</dd>
        {e.place && <><dt>Place</dt><dd>{e.place.name}</dd></>}
        <dt>Coordinates</dt><dd>{first.spot ? <>{coordinates(first.spot)}<small>{originOf(first.spot)}</small></> : 'Not recorded'}</dd>
        {clock && <><dt>Local time</dt><dd>{clock}</dd></>}
        {first.environment && <><dt>Environment</dt><dd className="fg-text">{first.environment}</dd></>}
      </dl>
      {e.text && <p className="fg-text">{e.text}</p>}
      <div className="ovl-chips">
        <button type="button" className="ovl-chip" onClick={() => edit(e.id)}>Edit</button>
        {(placed || e.world) && <button type="button" className="ovl-chip" onClick={() => locate(e)}>{placed ? 'Show on the map' : 'Show the world'}</button>}
        {placed && <button type="button" className="ovl-chip" onClick={() => routeTo(e)}>Route to</button>}
        <button type="button" className="ovl-chip" onClick={() => (sure ? void dropEntry(e.id) : setSure(true))}>{sure ? 'Confirm: delete entry and photos' : 'Delete'}</button>
      </div>
      <PanelSection title="Discovery history" hint="Go back later or after a patch, and note whether it is still there." actions={<><button type="button" className="ovl-chip" onClick={() => again(false)}>Seen again</button><button type="button" className="ovl-chip" onClick={() => again(true)}>No longer there</button></>}>
        {form && <SightingForm key={form.id} entry={e} start={form} onDone={() => setForm(null)} />}
        <ol className="fg-history">
          {[...e.sightings].reverse().map((s) => {
            const time = clockAt(e.system, s)
            return (
              <li key={s.id} className={s.gone ? 'gone' : ''}>
                <strong>{s === first ? 'Discovered' : s.gone ? 'No longer there' : 'Seen again'}</strong> <span>{moment(s.at)}</span>
                <small>{[s.build && `Build ${s.build}`, s.spot && coordinates(s.spot), time && `local time ${time}`].filter(Boolean).join(' · ')}</small>
                {s !== first && s.environment && <p>{s.environment}</p>}
                {s.note && <p>{s.note}</p>}
                {s !== first && !form && <span className="jr-acts"><button type="button" className="ovl-chip" onClick={() => setForm(s)}>Edit</button><Remove onSure={() => void dropSighting(e.id, s.id)} /></span>}
              </li>
            )
          })}
        </ol>
      </PanelSection>
      {open != null && <Viewer photos={e.photos} at={open} title={e.title} onClose={() => setOpen(null)} />}
    </article>
  )
}

function Remove({ onSure }: { onSure: () => void }) {
  const [sure, setSure] = useState(false)
  return <button type="button" className="ovl-chip" onClick={() => (sure ? onSure() : setSure(true))}>{sure ? 'Confirm: remove' : 'Remove'}</button>
}

function Viewer({ photos, at, title, onClose }: { photos: Photo[]; at: number; title: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [i, setI] = useState(at)
  useEffect(() => { const el = box.current!; el.showModal(); return () => el.close() }, [])
  const step = (by: number) => setI((n) => (n + by + photos.length) % photos.length)
  const p = photos[i]
  return (
    <dialog ref={box} className="fg-viewer" aria-label={`Photos of ${title}`} onCancel={(e) => { e.preventDefault(); onClose() }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1) }}>
      <Shot key={p.id} id={p.id} size="full" alt={p.caption || title} />
      <footer>
        {photos.length > 1 && <button type="button" className="ovl-chip" aria-label="Previous photo" onClick={() => step(-1)}>‹</button>}
        <span>{p.caption}{p.at && <small>Photo from {moment(p.at)}</small>}</span>
        {photos.length > 1 && <><span className="muted">{i + 1} / {photos.length}</span><button type="button" className="ovl-chip" aria-label="Next photo" onClick={() => step(1)}>›</button></>}
        <button type="button" className="ovl-chip active" autoFocus onClick={onClose}>Close</button>
      </footer>
    </dialog>
  )
}

// ---------------------------------------------------------------- writing

/** A time as the date field wants it, in the player's own time zone. */
const forField = (at: number) => { const d = new Date(at); return new Date(at - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) }

/** When, where and in what conditions. Used for the discovery and for every later sighting. */
function SightingFields({ s, photos = [], world, onChange }: { s: Sighting; photos?: Photo[]; world?: string; onChange: (patch: Partial<Sighting>) => void }) {
  const picking = useGuide((g) => g.picking)
  const selected = useNavStore((n) => n.selectedBodyId)
  useNavStore((n) => n.ready)
  const [note, setNote] = useState('')
  const [asked, setAsked] = useState(false)
  // Another form or page may wait for the map after this one.
  useEffect(() => () => useGuide.setState({ picking: null }), [])
  const place = selected && !selected.startsWith('pin:') ? getBody(selected) : undefined
  const spotted = place && spotOfPlace(place)
  const put = (spot: Located) => { setNote(''); onChange({ spot }) }
  const onHere = () => {
    const at = here()
    if (!at) return setNote('The app does not know where you are. Use /showlocation in the game, then try again.')
    put(at)
    if (!s.environment && at.body) { const air = airHere(at.body); if (air) onChange({ spot: at, environment: air }) }
  }
  const pick = () => {
    if (picking) return useGuide.setState({ picking: null })
    setAsked(true)
    useGuide.setState({ picking: put })
  }
  const taken = photos.map((p) => p.at).find((at) => at && Math.abs(at - s.at) > 10 * 60_000)
  const air = world ? airHere(world) : ''
  return (
    <div className="fg-fields">
      <label>Observed<input type="datetime-local" value={Number.isFinite(s.at) ? forField(s.at) : ''} max={forField(Date.now() + 60_000)} onChange={(e) => { const at = new Date(e.target.value).getTime(); if (Number.isFinite(at)) onChange({ at }) }} /></label>
      <label>Game build<input type="text" maxLength={MOST.build} placeholder="Such as 5.0.205.51942" value={s.build ?? ''} onChange={(e) => onChange({ build: e.target.value.trim() || undefined })} /></label>
      {taken && <button type="button" className="ovl-chip wide" onClick={() => onChange({ at: taken })}>Use the date of the photo: {moment(taken)}</button>}
      <div className="wide">
        <span>Coordinates</span>
        <p>{s.spot ? <>{getBody(s.spot.body ?? '')?.name} {coordinates(s.spot)} <small>{originOf(s.spot)}</small></> : <span className="muted">None yet</span>}</p>
        <div className="ovl-chips">
          <button type="button" className="ovl-chip" onClick={onHere}>Where I am</button>
          <button type="button" className={`ovl-chip ${picking ? 'active' : ''}`} aria-pressed={!!picking} onClick={pick}>Pick on the map</button>
          {place && spotted && <button type="button" className="ovl-chip" onClick={() => put(spotted)}>At {place.name}</button>}
          {s.spot && <button type="button" className="ovl-chip" onClick={() => onChange({ spot: undefined })}>Clear</button>}
        </div>
        {picking && asked && <p role="status">Right-click the ground on the map, then choose <b>Use this spot</b>. Zoom in first for a finer position.</p>}
        {note && <p className="jr-warn" role="alert">{note}</p>}
      </div>
      <label className="wide">Environmental notes<textarea rows={2} maxLength={MOST.environment} placeholder="Temperature, light, wind, ground, what is around it" value={s.environment} onChange={(e) => onChange({ environment: e.target.value })} /></label>
      {air && !s.environment.includes(air) && <button type="button" className="ovl-chip wide" onClick={() => onChange({ environment: [s.environment, air].filter(Boolean).join('\n').slice(0, MOST.environment) })}>Add the readings from here: {air}</button>}
    </div>
  )
}

function SightingForm({ entry, start, onDone }: { entry: Entry; start: Sighting; onDone: () => void }) {
  const [s, setS] = useState(start)
  const [error, setError] = useState('')
  return (
    <form className="fg-form" onSubmit={async (e) => { e.preventDefault(); const problem = await saveSighting(entry.id, s); if (problem) setError(problem); else onDone() }}>
      <strong>{s.gone ? 'No longer there' : 'Seen again'}</strong>
      <SightingFields s={s} world={entry.world?.id} onChange={(patch) => setS((old) => ({ ...old, ...patch }))} />
      <label className="fg-field">What was different?<textarea rows={2} maxLength={MOST.note} value={s.note} onChange={(e) => setS((old) => ({ ...old, note: e.target.value }))} /></label>
      {error && <p className="jr-warn" role="alert">{error}</p>}
      <div className="ovl-chips"><button type="submit" className="ovl-chip active">Save</button><button type="button" className="ovl-chip" onClick={onDone}>Cancel</button></div>
    </form>
  )
}

function Editor({ draft: d }: { draft: Entry }) {
  const saved = useGuide((s) => s.entries.some((e) => e.id === d.id))
  const entries = useGuide((s) => s.entries)
  const system = useSystemStore((s) => s.systemId)
  useNavStore((s) => s.ready)
  const ores = useOres()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [sure, setSure] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const first = discovery(d)
  const kinds = useMemo(() => [...new Set([...entries.filter((e) => e.category === d.category && e.kind).map((e) => e.kind), ...(d.category === 'minerals' ? ores?.ores.map((o) => o.name) ?? [] : CATEGORIES[d.category].kinds)])].sort(), [entries, d.category, ores])
  const worlds = system === d.system ? getBodies().filter((b) => b.kind === 'planet' || b.kind === 'moon') : []

  const take = async (list: Iterable<File>) => {
    const files = [...list]
    if (!files.length) return
    setBusy('Reading photos…')
    setError((await addPhotos(files)) ?? '')
    setBusy('')
  }
  const latest = useRef(take)
  latest.current = take
  // A picture dropped next to the panel would open in place of the app.
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    const drop = (e: DragEvent) => { if (!e.dataTransfer?.files.length) return; e.preventDefault(); void latest.current(e.dataTransfer.files) }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop) }
  }, [])
  const setPhoto = (id: string, caption: string) => change({ photos: d.photos.map((p) => (p.id === id ? { ...p, caption } : p)) })
  const save = async () => { setBusy('Saving…'); setError((await saveDraft()) ?? ''); setBusy('') }

  return (
    <form className="fg-form" onSubmit={(e) => { e.preventDefault(); void save() }}
      // Enter after a name or a caption does not save an entry that is half written.
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault() }} onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void take(e.clipboardData.files) } }}>
      <header className="fg-title"><h3>{saved ? 'Edit entry' : 'New entry'}</h3></header>
      <div className="fg-pick" role="group" aria-label="Category">
        {CATEGORY_IDS.map((c) => <button key={c} type="button" aria-pressed={d.category === c} style={{ '--cat': CATEGORIES[c].color } as React.CSSProperties} onClick={() => change({ category: c })}><GuideIcon category={c} />{CATEGORIES[c].name}</button>)}
      </div>
      <div className="fg-fields">
        <label>Name<input type="text" autoFocus maxLength={MOST.title} placeholder="What you call it" value={d.title} onChange={(e) => change({ title: e.target.value })} /></label>
        <label>Classification<input type="text" list="fg-kinds" maxLength={MOST.kind} placeholder="Pick one or write your own" value={d.kind} onChange={(e) => change({ kind: e.target.value })} /></label>
        <datalist id="fg-kinds">{kinds.map((k) => <option key={k} value={k} />)}</datalist>
        <label className="wide">World{first.spot?.body || !worlds.length ? <p>{d.world?.name ?? 'Open space'}</p> : (
          <select value={d.world?.id ?? ''} onChange={(e) => { const w = worlds.find((b) => b.id === e.target.value); change({ world: w ? { id: w.id, name: w.name } : null }) }}>
            <option value="">Open space</option>
            {worlds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}</label>
        <label className="wide">Description<textarea rows={5} maxLength={MOST.text} placeholder="Size, shape, colour, behaviour, how to find it" value={d.text} onChange={(e) => change({ text: e.target.value })} /></label>
      </div>
      <SightingFields s={first} photos={d.photos} world={first.spot?.body ?? d.world?.id} onChange={changeFirst} />
      <div className="fg-field">
        Photos
        {d.photos.length > 0 && (
          <ul className="fg-photos">
            {d.photos.map((p, i) => (
              <li key={p.id}>
                <span className="fg-shot"><Shot id={p.id} alt={`Photo ${i + 1}`} /></span>
                <input type="text" maxLength={MOST.caption} placeholder="Caption" aria-label={`Caption of photo ${i + 1}`} value={p.caption} onChange={(e) => setPhoto(p.id, e.target.value)} />
                <span className="ovl-chips">{i ? <button type="button" className="ovl-chip" onClick={() => change({ photos: [p, ...d.photos.filter((x) => x !== p)] })}>Make cover</button> : <small>Cover</small>}<button type="button" className="ovl-chip" aria-label={`Remove photo ${i + 1}`} onClick={() => change({ photos: d.photos.filter((x) => x !== p) })}>Remove</button></span>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="fg-drop" onClick={() => file.current?.click()}>Choose photos, or drop or paste them here<small>The app keeps its own copies. Your files are not changed.</small></button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void take(files) }} />
      </div>
      {error && <p className="jr-warn" role="alert">{error}</p>}
      <div className="ovl-chips fg-save">
        <button type="submit" className="ovl-chip active" disabled={!!busy}>{busy || 'Save entry'}</button>
        <button type="button" className="ovl-chip" onClick={() => (sure ? discard() : setSure(true))}>{sure ? 'Confirm: discard' : saved ? 'Discard changes' : 'Discard'}</button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------- backup

function Backup() {
  const { entries, state } = useGuide()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const act = async (work: () => Promise<string>) => {
    setBusy(true)
    setNote('Working…')
    try { setNote(await work()) } catch (err) { console.warn(err); setNote(err instanceof Error && /field guide/i.test(err.message) ? err.message + '.' : 'That did not work. Check the free space on this computer.') }
    setBusy(false)
  }
  return (
    <>
      <Trail>{null}</Trail>
      <PanelSection title="Backup">
        <p>One file with all entries and photos. It can hold positions and readings from the game’s telemetry, so keep it for yourself.</p>
        <p>Restoring adds what is in the file to your guide. If an entry is in both, the one you changed last stays.</p>
        <div className="ovl-chips">
          <button type="button" className="ghost-btn" disabled={busy || !entries.length} onClick={() => void act(async () => { downloadBlob(await backup(), `field-guide-${new Date().toISOString().slice(0, 10)}.cnguide`); return `Backup made, with ${entriesOf(entries.length)}.` })}>Save backup</button>
          <button type="button" className="ghost-btn" disabled={busy || state !== 'ready'} onClick={() => file.current?.click()}>Restore backup</button>
        </div>
        <input ref={file} type="file" accept=".cnguide" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void act(async () => { const { added, updated } = await restore(f); return added || updated ? `Restored: ${added} added, ${updated} updated.` : 'Your guide already has everything in this file.' }) }} />
        {note && <p role="status">{note}</p>}
      </PanelSection>
    </>
  )
}
