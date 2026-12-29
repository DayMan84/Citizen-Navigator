import { useEffect, useMemo, useRef, useState } from 'react'
import { playerSpot } from '@/components/SurveyView'
import { getBody, getBodyPois, type MapPlace } from '@/data/stanton'
import { systemName } from '@/data/systems'
import { useShown } from '@/map/known'
import { isSurfaceOffset, latLonOf, localKmToGlobal, surfaceBearingDeg, surfaceDistanceM } from '@/nav/frames'
import { again, alignments, dayAround, DAY_DEG, gapsOf, hiddenM, lightFrom, lightOf, risers, stands, sunHeight, sunSight, topDeg, turning, turnMs, type Alignment, type Day, type Light, type Style, type Vec3 } from '@/nav/photo'
import { formatClock, sunAt, sunDirection } from '@/nav/sun'
import { groundKm } from '@/nav/survey'
import { makePin, savePin } from '@/store/markerStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import type { Place } from './plans'
import { closePhoto, MOST_PLANS, savePlan, usePhoto } from './photoStore'
import { lookAtPlace, PhotoGlobe, type GlobeLook } from './PhotoGlobe'
import { compassOf, drawSky } from './sky'
import './photo.css'

const LIGHT: Record<Light, { name: string; colour: string }> = { night: { name: 'Night', colour: '#14202f' }, blue: { name: 'Blue hour', colour: '#3f74dd' }, golden: { name: 'Golden hour', colour: '#f2a93b' }, day: { name: 'Day', colour: '#a9cfe2' } }
const STYLES: [Style, string, string][] = [['back', 'Backlit', 'The sun behind the subject, for silhouettes and rims of light'], ['side', 'Side light', 'The sun from one side, which brings out ridges and rocks'], ['front', 'Front light', 'The sun behind you, for full color']]
const LENSES: [number, string][] = [[100, 'Very wide, 100°'], [60, 'Normal, 60°'], [35, 'Close, 35°'], [15, 'Tele, 15°']]
const WAYS = [0.5, 1, 2, 5, 10, 20]
/** One turn passes in this long while it plays. */
const PLAY_MS = 40_000

export const span = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.round(m / 1440)} days` }
/** A clock time on the player's computer, with the day when it is not today. */
export function when(t: number, now = Date.now()) {
  const time = new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), days = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)
  return days === 0 ? time : days === 1 ? `tomorrow ${time}` : `${new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`
}
const coords = (km: Vec3) => { const { lat, lon } = latLonOf(km); return `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}` }
const placeName = (p: Place, fallback: string) => p.name || `${fallback} at ${coords(p.km)}`

export function PhotoView({ paused }: { paused: boolean }) {
  const open = usePhoto((s) => s.open), system = useSystemStore((s) => s.systemId), ready = useNavStore((s) => s.ready)
  // Someone who opens another system, or jumps there in the game, leaves the planner.
  useEffect(() => { if (open && open.system !== system) closePhoto() }, [open, system])
  if (!open) return null
  const body = ready ? getBody(open.bodyId) : undefined
  if (!body) return <div className="photo photo-wait"><p role="status">Loading the map of {systemName(open.system)}…</p><button type="button" className="ghost-btn" onClick={closePhoto}>Close</button></div>
  return <Planner key={body.id} body={body} paused={paused} />
}

function Planner({ body, paused }: { body: MapPlace; paused: boolean }) {
  const s = usePhoto(), { subject, spot, at, playing, picking } = s
  const known = useMemo(() => turning(body), [body]), turned = known?.body ?? null, timed = !!known?.timed
  const [look, setLook] = useState<GlobeLook>(() => {
    const p = spot ?? subject
    if (p) return lookAtPlace(p.km, body, subject && spot ? surfaceDistanceM(subject.km, spot.km, body.radiusKm!) / 1000 : 8)
    const sun = turned && sunDirection(turned, at), to = sun ? latLonOf(sun) : { lat: 0, lon: 0 }
    // From the side, so that day and night both show.
    return { lat: 15, lon: to.lon + 60, high: 1.9 }
  })
  const middle = useRef<Vec3>(groundKm(look, body.radiusKm!))
  const here = spot?.km ?? subject?.km ?? middle.current
  // One day is worked out once, and used until the time leaves it.
  const kept = useRef<{ km: Vec3; day: Day } | null>(null)
  if (turned && (!kept.current || kept.current.km !== here || at < kept.current.day.from || at >= kept.current.day.to)) kept.current = { km: here, day: dayAround(here, turned, at) }
  const day = turned ? kept.current!.day : null

  useEffect(() => {
    if (!playing || paused || !turned) return
    let last = performance.now(), frame = requestAnimationFrame(function loop(now) {
      frame = requestAnimationFrame(loop)
      if (now - last < 30) return
      usePhoto.setState((x) => ({ at: x.at + (Math.min(200, now - last) / PLAY_MS) * turnMs(turned) }))
      last = now
    })
    return () => cancelAnimationFrame(frame)
  }, [playing, paused, turned])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) { e.stopPropagation(); closePhoto() } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])

  const pick = (p: Place) => {
    if (picking === 'subject') usePhoto.setState({ subject: p, ...(spot ? { bearing: surfaceBearingDeg(spot.km, p.km) } : {}) })
    else usePhoto.setState({ spot: p, ...(subject ? { bearing: surfaceBearingDeg(p.km, subject.km) } : {}) })
  }
  const clock = turned ? formatClock(sunAt(here, turned, at)!) : ''
  const height = turned ? sunHeight(here, turned, at) : 0

  return (
    <div className="photo">
      <aside className="photo-panel" aria-label="Photo planner">
        <header><strong>Photo planner · {body.name}</strong><button type="button" onClick={closePhoto}>Close</button></header>
        <Choose body={body} onPick={pick} onLook={setLook} />
        {turned && day && <Stands body={turned} timed={timed} onLook={setLook} />}
        {turned && day && <View body={turned} />}
        {turned && day && <LightHere body={turned} km={here} day={day} timed={timed} named={spot ? 'the camera' : subject ? 'the subject' : 'the middle of the globe'} />}
        {turned && day && <SkyList body={turned} km={here} day={day} timed={timed} />}
        {turned && spot && <Save body={turned} timed={timed} />}
        <Gaps body={body} day={day} />
      </aside>
      <div className="photo-stage">
        <PhotoGlobe body={body} lit={turned} look={look} onLook={setLook} onPick={pick} paused={paused} />
        {turned && <div className="photo-keys" aria-hidden><span><i style={{ background: LIGHT.golden.colour }} />Golden hour</span><span><i style={{ background: LIGHT.blue.colour }} />Blue hour</span>{spot && <span><i style={{ background: '#ffcf5a' }} />To the sun</span>}</div>}
        {turned && !timed && <p className="photo-note" role="note">Only local time holds here: the angle of {body.name} is not known.</p>}
      </div>
      {turned && spot && <SkyView body={turned} km={spot.km} />}
      {turned && day && (
        <footer>
          <div className="photo-times">
            <button type="button" className="photo-play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => usePhoto.setState({ playing: !playing })}>{playing ? '❚❚' : '►'}</button>
            <strong>{timed ? when(at) : `${clock} local`}</strong>
            <span>{timed && <>{clock} local time · </>}{LIGHT[lightOf(height)].name} · sun {height < 0 ? `${Math.abs(height).toFixed(0)}° below` : `${height.toFixed(0)}° above`} the horizon</span>
            <span className="photo-fill" />
            <button type="button" title="One turn of this world earlier" onClick={() => usePhoto.setState({ at: at - turnMs(turned) })}>‹ Turn</button>
            {timed && <button type="button" onClick={() => usePhoto.setState({ at: Date.now(), playing: false })}>Now</button>}
            <button type="button" title="One turn of this world later" onClick={() => usePhoto.setState({ at: at + turnMs(turned) })}>Turn ›</button>
            {timed && <label>Date <input type="datetime-local" value={new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)} onChange={(e) => { const t = new Date(e.target.value).getTime(); if (Number.isFinite(t)) usePhoto.setState({ at: t, playing: false }) }} /></label>}
          </div>
          <DayStrip day={day} at={at} timed={timed} />
        </footer>
      )}
    </div>
  )
}

/** One turn of the world from midnight to midnight, coloured by its light. */
function DayStrip({ day, at, timed }: { day: Day; at: number; timed: boolean }) {
  const ref = useRef<HTMLDivElement>(null), held = useRef<Day | null>(null)
  const share = (t: number, d = day) => ((t - d.from) / (d.to - d.from)) * 100
  const go = (x: number) => { const r = ref.current!.getBoundingClientRect(), d = held.current!; usePhoto.setState({ at: d.from + Math.min(0.9999, Math.max(0, (x - r.left) / r.width)) * (d.to - d.from) }) }
  const step = (ms: number) => usePhoto.setState({ at: at + ms, playing: false })
  const now = Date.now(), solar = (at - day.from) / (day.to - day.from) * 24
  const ends: [number | null, string][] = [[day.sunrise, 'Sunrise'], [day.sunset, 'Sunset']]
  return (
    <div className="photo-day">
      <div ref={ref} className="photo-strip" role="slider" tabIndex={0} aria-label="Time of day" aria-valuemin={0} aria-valuemax={24} aria-valuenow={Math.round(solar * 10) / 10}
        aria-valuetext={`${timed ? when(at) + ', ' : ''}${Math.floor(solar)}:${String(Math.floor((solar % 1) * 60)).padStart(2, '0')} local time`}
        onPointerDown={(e) => { held.current = day; e.currentTarget.setPointerCapture(e.pointerId); usePhoto.setState({ playing: false }); go(e.clientX) }}
        onPointerMove={(e) => { if (held.current) go(e.clientX) }} onPointerUp={() => { held.current = null }} onPointerCancel={() => { held.current = null }}
        onKeyDown={(e) => { const ms = e.shiftKey ? 600_000 : 60_000; if (e.key === 'ArrowLeft') step(-ms); else if (e.key === 'ArrowRight') step(ms); else if (e.key === ' ') usePhoto.setState((x) => ({ playing: !x.playing })); else return; e.preventDefault() }}>
        {day.stretches.map((x) => <i key={x.from} title={`${LIGHT[x.light].name}, ${span(x.to - x.from)}`} style={{ left: `${share(x.from)}%`, width: `${share(x.to) - share(x.from)}%`, background: LIGHT[x.light].colour }} />)}
        {timed && now >= day.from && now < day.to && <em style={{ left: `${share(now)}%` }} title="Now" />}
        <b style={{ left: `${share(at)}%` }} />
      </div>
      <div className="photo-marks">
        {ends.map(([t, name]) => t != null && <button key={name} type="button" style={{ left: `${share(t)}%` }} onClick={() => usePhoto.setState({ at: t, playing: false })}>{name}{timed && ` ${new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}</button>)}
      </div>
    </div>
  )
}

/** The subject and the camera, by a click, a name or the player's own position. */
function Choose({ body, onPick, onLook }: { body: MapPlace; onPick: (p: Place) => void; onLook: (l: GlobeLook) => void }) {
  const { subject, spot, picking, heightM } = usePhoto()
  const shown = useShown(), [asked, setAsked] = useState(''), [note, setNote] = useState('')
  const places = useMemo(() => getBodyPois(body.id).filter((p) => p.localKm && isSurfaceOffset(p.localKm, body) && shown(p)).sort((a, b) => a.name.localeCompare(b.name)), [body, shown])
  const find = () => {
    const words = asked.trim().toLowerCase(), hit = words && (places.find((p) => p.name.toLowerCase() === words) ?? places.find((p) => p.name.toLowerCase().includes(words)))
    if (!hit) return setNote(words ? 'No place on this world has that name. Undiscovered places are left out.' : '')
    setNote(''); setAsked('')
    onPick({ km: hit.localKm as Vec3, name: hit.name })
    onLook(lookAtPlace(hit.localKm as Vec3, body, 8))
  }
  const mine = () => { const p = playerSpot(body); if (typeof p === 'string') return setNote(p); setNote(''); const km = groundKm(p, body.radiusKm!); onPick({ km, name: 'My position' }); onLook(lookAtPlace(km, body, 8)) }
  const row = (which: 'subject' | 'spot', name: string, p: Place | null, empty: string) => (
    <div className="photo-target">
      <button type="button" aria-pressed={picking === which} title={`Clicks on the globe set the ${name.toLowerCase()}`} onClick={() => usePhoto.setState({ picking: which })}><i className={which} />{name}</button>
      <span>{p ? <button type="button" className="photo-link" title="Show it" onClick={() => onLook(lookAtPlace(p.km, body, 8))}>{p.name || coords(p.km)}</button> : <small>{empty}</small>}</span>
      {p && <button type="button" className="photo-x" aria-label={`Clear the ${name.toLowerCase()}`} onClick={() => usePhoto.setState({ [which]: null })}>✕</button>}
    </div>
  )
  return (
    <section>
      {row('subject', 'Subject', subject, 'Click a mountain or place')}
      {row('spot', 'Camera', spot, 'Click where to stand, or pick below')}
      <form className="photo-row" onSubmit={(e) => { e.preventDefault(); find() }}>
        <input list="photo-places" value={asked} placeholder="Or find a place" aria-label="Find a place" onChange={(e) => setAsked(e.target.value)} />
        <datalist id="photo-places">{places.slice(0, 400).map((p) => <option key={p.id} value={p.name} />)}</datalist>
        <button type="submit">Set</button><button type="button" title="Use my last /showlocation position" onClick={mine}>Me</button>
      </form>
      {subject && <label className="photo-row">How tall is it, in metres? <input type="number" min={0} max={20000} step={10} value={heightM ?? ''} placeholder="unknown" onChange={(e) => { const v = Number(e.target.value); usePhoto.setState({ heightM: e.target.value && v > 0 ? Math.min(20000, v) : null }) }} /></label>}
      {note && <small role="status">{note}</small>}
    </section>
  )
}

/** Suggested places to stand for the light that is wanted. */
function Stands({ body, timed, onLook }: { body: MapPlace; timed: boolean; onLook: (l: GlobeLook) => void }) {
  const { subject, style, wayKm, heightM, at, playing } = usePhoto()
  const shown = useShown()
  // For the turn that begins now or, when planning ahead, at the chosen time.
  const turn = turnMs(body), base = Math.floor(Math.max(at, 0) / turn)
  const start = useRef(at)
  if (Math.abs(at - start.current) > turn && !playing) start.current = at
  const list = useMemo(() => (subject ? stands(subject.km, body, start.current, style, wayKm, heightM) : []), [subject, body, style, wayKm, heightM, base])
  const near = useMemo(() => {
    const all = getBodyPois(body.id).filter((p) => p.localKm && isSurfaceOffset(p.localKm, body) && shown(p))
    return list.map((x) => all.map((p) => ({ p, far: surfaceDistanceM(x.km, p.localKm as Vec3, body.radiusKm!) })).sort((a, b) => a.far - b.far)[0])
  }, [list, body, shown])
  if (!subject) return <section><h3>Where to stand</h3><small>Choose a subject first. Then the app finds places with the light you want.</small></section>
  const hidden = hiddenM(wayKm, body.radiusKm!), top = topDeg(heightM, wayKm, body.radiusKm!)
  return (
    <section>
      <h3>Where to stand</h3>
      <div className="photo-chips" role="group" aria-label="Light">{STYLES.map(([id, name, tip]) => <button key={id} type="button" title={tip} aria-pressed={style === id} onClick={() => usePhoto.setState({ style: id })}>{name}</button>)}</div>
      <label className="photo-row">Distance <select value={wayKm} onChange={(e) => usePhoto.setState({ wayKm: Number(e.target.value) })}>{WAYS.map((w) => <option key={w} value={w}>{w < 1 ? `${w * 1000} m` : `${w} km`}</option>)}</select></label>
      {list.map((x) => ({ ...x, t: timed ? again(x.t, body, Math.max(Date.now(), start.current)) : x.t })).map((x, i) => (
        <button key={i} type="button" className="photo-stand" onClick={() => { usePhoto.setState({ spot: { km: x.km, name: '' }, bearing: x.bearing, at: x.t, picking: 'spot', playing: false }); onLook(lookAtPlace(x.km, body, wayKm)) }}>
          <b>{x.rising ? 'Morning' : 'Evening'}{timed && ` · ${when(x.t)}`}</b>
          <span>Stand {compassOf(x.bearing + 180)} of it, look {compassOf(x.bearing)} ({Math.round(x.bearing)}°)</span>
          {near[i] && <small>{near[i].p.name}, {(near[i].far / 1000).toFixed(0)} km away</small>}
        </button>
      ))}
      {!list.length && <small>The sun never stands that low here. Try another light.</small>}
      {top === 0 ? <small className="photo-warn">From {wayKm} km, the curve of {body.name} hides the whole subject. Come closer.</small>
        : hidden > 20 && <small>From {wayKm} km, the curve of {body.name} hides the lowest {Math.round(hidden)} m.</small>}
      {style === 'back' && list[0]?.sunEl > DAY_DEG && <small>This close, the sun stands {Math.round(list[0].sunEl)}° high at the top, outside golden hour. From further away it is lower and warmer.</small>}
      <small>{heightM ? 'Backlit times are when the sun just clears the top.' : 'Give the height to time the sun at the top.'} Hills in between are not known.</small>
    </section>
  )
}

function View({ body }: { body: MapPlace }) {
  const { spot, bearing, lens, at, subject } = usePhoto()
  if (!spot) return null
  const sun = sunSight(spot.km, body, at), kind = STYLES.find(([id]) => id === lightFrom(sun.az, bearing))![1]
  return (
    <section>
      <h3>View</h3>
      <label className="photo-row">Direction <input type="range" min={0} max={359} value={Math.round(bearing) % 360} onChange={(e) => usePhoto.setState({ bearing: Number(e.target.value) })} /><output>{compassOf(bearing)} {Math.round(bearing) % 360}°</output></label>
      <label className="photo-row">Lens <select value={lens} onChange={(e) => usePhoto.setState({ lens: Number(e.target.value) })}>{LENSES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
      <small>{sun.el > -6 ? `${kind}. The sun is at ${compassOf(sun.az)}, ${Math.round(sun.az)}°.` : 'The sun is far below the horizon.'}{subject ? ` The subject is ${(surfaceDistanceM(spot.km, subject.km, body.radiusKm!) / 1000).toFixed(1)} km away.` : ''}</small>
    </section>
  )
}

const Time = ({ t, timed, body }: { t: number; timed: boolean; body: MapPlace }) => {
  const next = timed ? again(t, body, Date.now()) : t
  return <button type="button" className="photo-link" title="Go to this moment" onClick={() => usePhoto.setState({ at: next, playing: false })}>{timed ? when(next) : 'show'}</button>
}

function LightHere({ body, km, day, timed, named }: { body: MapPlace; km: Vec3; day: Day; timed: boolean; named: string }) {
  const parts = day.stretches.filter((s) => s.light === 'golden' || s.light === 'blue')
  const noon = sunSight(km, body, day.noon)
  return (
    <section>
      <h3>Light at {named}</h3>
      <dl>
        {day.sunrise != null && <><dt>Sunrise</dt><dd><Time t={day.sunrise} timed={timed} body={body} /> {compassOf(sunSight(km, body, day.sunrise).az)}</dd></>}
        {day.sunset != null && <><dt>Sunset</dt><dd><Time t={day.sunset} timed={timed} body={body} /> {compassOf(sunSight(km, body, day.sunset).az)}</dd></>}
        {parts.map((s) => <Row key={s.from} name={`${LIGHT[s.light].name}, ${s.rising ? 'morning' : 'evening'}`}><Time t={s.from} timed={timed} body={body} /> {span(s.to - s.from)}</Row>)}
        <dt>Highest sun</dt><dd>{day.noonHeight > 0 ? `${Math.round(day.noonHeight)}° in the ${compassOf(noon.az)}` : 'stays below the horizon'}</dd>
        <dt>Daylight</dt><dd>{day.daylight === 0 ? 'none here' : day.sunset == null ? 'never ends here' : `${span(day.daylight)} of ${span(turnMs(body))}`}</dd>
      </dl>
      <small>{timed ? `Next times, on your clock. They return every ${span(turnMs(body))}.` : 'Lengths only, as the clock times are not known.'}</small>
    </section>
  )
}
const Row = ({ name, children }: { name: string; children: React.ReactNode }) => <><dt>{name}</dt><dd>{children}</dd></>

const said = (a: Alignment) => (a.kind === 'behind' ? `${a.what} in line with the view, ${Math.max(0, Math.round(a.el))}° up` : a.kind === 'eclipse' ? `${a.what} ${a.note}` : `${a.what} ${a.note}`)
function SkyList({ body, km, day, timed }: { body: MapPlace; km: Vec3; day: Day; timed: boolean }) {
  const { spot, bearing } = usePhoto()
  const worlds = useMemo(() => risers(km, body, day.from, day.to), [km, body, day])
  const list = useMemo(() => alignments(km, body, day.from, day.to, spot ? bearing : null, worlds), [km, body, day, spot, bearing, worlds])
  return (
    <section>
      <h3>In the sky</h3>
      {!worlds.length && <small>No other world is large enough to see as more than a point.</small>}
      {worlds.length > 0 && <dl>
        {worlds.map((w) => <Row key={w.id} name={w.name}>{w.rise != null && w.set != null ? <>rises <Time t={w.rise} timed={timed} body={body} />, sets <Time t={w.set} timed={timed} body={body} /></> : w.always ? 'always up' : 'never up'}<small>{(w.size * 2).toFixed(w.size < 0.5 ? 1 : 0)}° wide, {Math.round(w.lit * 100)}% lit</small></Row>)}
      </dl>}
      {list.length > 0 && <><h4>Alignments</h4><ul>{list.map((a, i) => <li key={i}><Time t={a.t} timed={timed} body={body} /> {said(a)}</li>)}</ul></>}
      {spot && !list.length && <small>Nothing lines up with this view in a whole turn.</small>}
    </section>
  )
}

function Save({ body, timed }: { body: MapPlace; timed: boolean }) {
  const { spot, subject, heightM, bearing, lens, at } = usePhoto()
  const [name, setName] = useState(''), [lead, setLead] = useState(10), [text, setText] = useState(''), [note, setNote] = useState('')
  const system = useSystemStore((s) => s.systemId)
  if (!spot) return null
  const title = name.trim() || `${subject?.name || body.name} looking ${compassOf(bearing)}`
  const save = () => setNote(savePlan({ name: title.slice(0, 80), system, bodyId: body.id, spot, subject, heightM, bearing, lens, at, leadMin: lead, note: text.trim().slice(0, 500) }) ? 'Saved. You find it in the Journal tab under Photo plans.' : `It could not be saved. ${MOST_PLANS} plans is the most, and the browser storage may be full.`)
  const route = () => {
    const pin = makePin(localKmToGlobal(spot.km, getBody(body.id)!), Date.now(), 'Photo plan', `Photo: ${title}`.slice(0, 60), getBody(body.id))
    Object.assign(pin, { containerId: body.id, containerName: body.name, localKm: spot.km, icon: 'Landmark', note: `Look ${compassOf(bearing)} (${Math.round(bearing)}°)` })
    savePin(pin)
    useNavStore.getState().setDestinationFromPlace(pin)
    setNote('Marked on the map and set as your destination.')
  }
  return (
    <section>
      <h3>Plan</h3>
      <label className="photo-row">Name <input value={name} maxLength={80} placeholder={title} onChange={(e) => setName(e.target.value)} /></label>
      <label className="photo-row">Note <input value={text} maxLength={500} onChange={(e) => setText(e.target.value)} /></label>
      {timed ? <label className="photo-row">Be there <select value={lead} onChange={(e) => setLead(Number(e.target.value))}>{[0, 5, 10, 20, 30].map((m) => <option key={m} value={m}>{m ? `${m} min before` : 'at the moment'}</option>)}</select></label> : null}
      <p>{timed ? <>Arrive by <b>{when(at - lead * 60_000)}</b> for the light at <b>{when(at)}</b>, looking <b>{compassOf(bearing)}, {Math.round(bearing) % 360}°</b>.</> : <>Looking <b>{compassOf(bearing)}, {Math.round(bearing) % 360}°</b>. No arrival time, as the rotation is not known.</>}</p>
      <div className="photo-row"><button type="button" className="photo-main" onClick={save}>Save plan</button><button type="button" onClick={route}>Route to the camera</button></div>
      {note && <small role="status">{note}</small>}
    </section>
  )
}

function Gaps({ body, day }: { body: MapPlace; day: Day | null }) {
  const list = useMemo(() => gapsOf(body, day), [body, day?.perDegree])
  return (
    <section className="photo-gaps">
      <h3>What is not certain</h3>
      <ul>{list.map((g) => <li key={g.title} className={g.stops ? 'stops' : /disagree/.test(g.title) ? 'warn' : ''}><b>{g.title}</b><span>{g.text}</span></li>)}</ul>
    </section>
  )
}

/** What the camera sees, drawn. Dragging it turns the view. */
function SkyView({ body, km }: { body: MapPlace; km: Vec3 }) {
  const ref = useRef<HTMLCanvasElement>(null), { at, bearing, lens, subject, heightM } = usePhoto()
  const [size, setSize] = useState({ w: 1, h: 1 }), from = useRef<{ x: number; bearing: number } | null>(null)
  useEffect(() => {
    const el = ref.current!, watch = new ResizeObserver(() => setSize({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) }))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    const el = ref.current!, ratio = Math.min(window.devicePixelRatio || 1, 2)
    el.width = Math.round(size.w * ratio); el.height = Math.round(size.h * ratio)
    const c = el.getContext('2d')!
    c.scale(ratio, ratio)
    drawSky(c, size.w, size.h, { km, body, at, bearing, lens, subject: subject?.km ?? null, heightM, subjectName: subject ? placeName(subject, 'Subject').replace(/ at .*/, '') : '' })
  }, [size, km, body, at, bearing, lens, subject, heightM])
  return (
    <figure className="photo-sky">
      <canvas ref={ref} role="img" aria-label={`Drawing of the view to ${compassOf(bearing)}`}
        onPointerDown={(e) => { from.current = { x: e.clientX, bearing }; e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={(e) => { if (from.current) usePhoto.setState({ bearing: (from.current.bearing - ((e.clientX - from.current.x) / size.w) * Math.min(200, Math.max(24, lens * 2)) + 720) % 360 }) }}
        onPointerUp={() => { from.current = null }} onPointerCancel={() => { from.current = null }} />
      <figcaption>Drawing. Directions and sizes are true. Colors and the level horizon are not.</figcaption>
    </figure>
  )
}
