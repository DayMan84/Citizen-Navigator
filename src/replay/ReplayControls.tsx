import { useEffect, useMemo, useRef, useState } from 'react'
import { CAMERAS } from './cameras'
import type { Export } from './exportFilm'
import { near, SURE } from './picture'
import { sceneMs, statusAt, type Film } from './recap'
import { clock, closeReplay, RATES, seek, setCamera, setMode, step, togglePlay, useReplay } from './replayStore'
import { lastAt, legAt, lengthOf, pauseAt, spanAt, type Certainty, type Mark, type Series, type Track } from './track'

export const time = (ms: number) => {
  const s = Math.floor(ms / 1000), two = (n: number) => String(n).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`
}
const SIZES: [string, Pick<Export, 'width' | 'height' | 'fps'>][] = [
  ['1080p, 30 pictures a second', { width: 1920, height: 1080, fps: 30 }], ['1080p, 60 pictures a second', { width: 1920, height: 1080, fps: 60 }],
  ['1440p, 30 pictures a second', { width: 2560, height: 1440, fps: 30 }], ['720p, 30 pictures a second', { width: 1280, height: 720, fps: 30 }],
]
const WINDOWS: [string, number][] = [['Whole flight', Infinity], ['10 min', 600_000], ['2 min', 120_000], ['30 s', 30_000]]
const SYMBOL: Partial<Record<Mark['type'], string>> = { takeoff: '▲', landing: '▼', damage: '✕', 'jump-start': '»', 'jump-end': '«', place: '●', ship: '◆', gap: '…' }

type Props = {
  track: Track; film: Film; busy: boolean; notice: string; onNotice: (text: string) => void
  onExport: (what: 'recap' | number, size: Pick<Export, 'width' | 'height' | 'fps'>) => void
  sizeOf: (e: Export) => number
}

export function ReplayControls({ track, film, busy, notice, onNotice, onExport, sizeOf }: Props) {
  const { mode, playing, rate, camera, readouts } = useReplay()
  const [graphs, setGraphs] = useState(() => window.innerHeight > 720)
  const [asking, setAsking] = useState(false)
  const [wide, setWide] = useState(Infinity)
  const [now, setNow] = useState({ t: clock.t, film: clock.film })

  // The clock runs outside React. The numbers follow it ten times a second.
  useEffect(() => {
    const id = setInterval(() => setNow((n) => (n.t === clock.t && n.film === clock.film ? n : { t: clock.t, film: clock.film })), 100)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (busy) return
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return
      const at = Number(e.key) - 1
      if (e.key === ' ' && el.tagName !== 'BUTTON') togglePlay()
      else if (e.key === 'ArrowLeft') seek((mode === 'recap' ? clock.film : clock.t) - (e.shiftKey ? 1000 : 5000))
      else if (e.key === 'ArrowRight') seek((mode === 'recap' ? clock.film : clock.t) + (e.shiftKey ? 1000 : 5000))
      else if (e.key === 'Escape') { if (asking) setAsking(false); else closeReplay() }
      else if (mode === 'flight' && CAMERAS[at]) setCamera(CAMERAS[at][0])
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [mode, asking, busy])

  const { flight, duration } = track
  const total = mode === 'recap' ? film.length : duration
  const at = mode === 'recap' ? now.film : now.t
  // A closer look moves along with the moment on screen.
  const from = mode === 'recap' || wide >= duration ? 0 : Math.min(duration - wide, Math.max(0, now.t - wide / 2))
  const to = mode === 'recap' ? film.length : wide >= duration ? duration : from + wide

  return (
    <div className="replay-panel" {...(busy ? { inert: '' } : {})}>
      <header>
        <div className="replay-name">
          <strong>{flight.name ?? new Date(flight.startedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</strong>
          {flight.id === 'demonstration' && <span>Made up, to try the replay</span>}
        </div>
        <div className="replay-group" role="group" aria-label="What to watch">
          <button type="button" aria-pressed={mode === 'flight'} onClick={() => setMode('flight')}>Flight</button>
          <button type="button" aria-pressed={mode === 'recap'} onClick={() => setMode('recap')}>Recap</button>
        </div>
        {mode === 'flight' && (
          <div className="replay-group" role="group" aria-label="Camera">
            {CAMERAS.map(([id, name, tip], i) => <button key={id} type="button" title={`${tip} (${i + 1})`} aria-pressed={camera === id} onClick={() => setCamera(id)}>{name}</button>)}
          </div>
        )}
        <span className="replay-gap" />
        <button type="button" aria-pressed={readouts} title="Speed, altitude and hull on the picture" onClick={() => useReplay.setState({ readouts: !readouts })}>Readouts</button>
        {mode === 'flight' && <button type="button" aria-pressed={graphs} title="Speed and altitude under the timeline" onClick={() => setGraphs(!graphs)}>Graphs</button>}
        <button type="button" aria-expanded={asking} onClick={() => { setAsking(!asking); onNotice('') }}>Save movie</button>
        <button type="button" onClick={closeReplay}>Close</button>
      </header>
      {asking && <Ask film={film} track={track} sizeOf={sizeOf} onExport={(what, size) => { setAsking(false); onExport(what, size) }} />}
      {notice && <p className="replay-notice" role="status">{notice}</p>}

      <Strip track={track} film={mode === 'recap' ? film : null} from={from} to={to} at={at} />
      {mode === 'flight' && graphs && (
        <div className="replay-graphs">
          <Graph name="Speed" series={track.speed} track={track} from={from} to={to} at={now.t} show={(v) => `${Math.round(v)} m/s`} />
          <Graph name="Altitude" series={track.altitude} track={track} from={from} to={to} at={now.t} show={near} />
        </div>
      )}

      <footer>
        <button type="button" title="Event before this" aria-label="Event before this" onClick={() => step(-1)}>❘‹</button>
        <button type="button" className="replay-play" aria-label={playing ? 'Pause' : 'Play'} title="Space" onClick={togglePlay}>{playing ? '❚❚' : '►'}</button>
        <button type="button" title="Next event" aria-label="Next event" onClick={() => step(1)}>›❘</button>
        <span className="replay-time">{time(at)} <small>/ {time(total)}</small></span>
        {mode === 'flight' && (
          <>
            <label>Speed <select value={rate} onChange={(e) => useReplay.setState({ rate: Number(e.target.value) })}>{RATES.map((r) => <option key={r} value={r}>{r}×</option>)}</select></label>
            <label>Timeline <select value={String(wide)} onChange={(e) => setWide(Number(e.target.value))}>{WINDOWS.map(([name, ms]) => <option key={name} value={String(ms)}>{name}</option>)}</select></label>
          </>
        )}
        <Key track={track} />
      </footer>
    </div>
  )
}

const KEY: [Certainty, string][] = [['measured', 'Measured'], ['tracking', 'Estimated'], ['estimated', 'Estimated, less sure'], ['quantum', 'Estimated in quantum'], ['pieced', 'Worked out afterwards'], ['unknown', 'Position unknown']]
function Key({ track }: { track: Track }) {
  const kinds = useMemo(() => new Set<Certainty>([...track.spans.map((s) => s.kind), ...(track.flight.fixes.length ? ['measured' as const] : [])]), [track])
  // Inside a pause the hatching already says it.
  const lost = useMemo(() => track.spans.some((s) => s.kind === 'unknown' && !within(track, s)), [track])
  return (
    <span className="replay-key" title="Only a position from /showlocation is measured. Everything between is worked out from the instruments. “Worked out afterwards” is a likely path from the places, jumps, speed and heading in the recording. The game sends no pitch or roll, so the ship’s tilt comes from its path.">
      {KEY.filter(([k]) => (k === 'unknown' ? lost : kinds.has(k))).map(([k, name]) => <span key={k}><i className={`k-${k}`} style={{ color: SURE[k].colour }} />{name}</span>)}
      {track.pauses.length > 0 && <span><i className="k-pause" />Recording paused</span>}
    </span>
  )
}

/** Whether a stretch without a position is a pause, give or take the time between two readings. */
const within = (track: Track, s: { from: number; to: number }) => track.pauses.some((p) => p.from < s.to && p.to > s.from && s.to - s.from < p.to - p.from + 12_000)

/** Shows where a line is empty, and why: hatched where nothing was recorded, purple in quantum travel. */
function Bands({ track, from, to, quantum }: { track: Track; from: number; to: number; quantum?: boolean }) {
  const place = (b: { from: number; to: number }) => {
    const a = Math.max(from, b.from), z = Math.min(to, b.to)
    return { left: `${((a - from) / (to - from)) * 100}%`, width: `${((z - a) / (to - from)) * 100}%` }
  }
  const seen = (b: { from: number; to: number }) => b.to > from && b.from < to
  return (
    <>
      {quantum && track.legs.filter(seen).map((l) => <span key={`q${l.from}`} className="replay-band quantum" style={place(l)}><em>Quantum<span> travel</span></em></span>)}
      {track.pauses.filter(seen).slice(0, 200).map((p) => <span key={p.from} className="replay-band paused" style={place(p)}><em><span>Recording paused for </span>{lengthOf(p.to - p.from)}</em></span>)}
    </>
  )
}

/** Turns a pointer on `el` into a moment. */
function useScrub(from: number, to: number) {
  const ref = useRef<SVGSVGElement>(null)
  const held = useRef<{ from: number; to: number } | null>(null)
  const go = (x: number) => {
    const r = ref.current!.getBoundingClientRect(), w = held.current ?? { from, to }
    seek(w.from + Math.min(1, Math.max(0, (x - r.left) / r.width)) * (w.to - w.from))
  }
  return {
    ref,
    onPointerDown: (e: React.PointerEvent) => {
      // The window must not slide along while it is dragged in.
      held.current = { from, to }
      e.currentTarget.setPointerCapture(e.pointerId)
      const { playing } = useReplay.getState()
      if (playing) { useReplay.setState({ playing: false }); wasPlaying.current = true }
      go(e.clientX)
    },
    onPointerMove: (e: React.PointerEvent) => { if (held.current) go(e.clientX) },
    onPointerUp: () => { held.current = null; if (wasPlaying.current) { wasPlaying.current = false; useReplay.setState({ playing: true }) } },
    onPointerCancel: () => { held.current = null; wasPlaying.current = false },
  }
}
const wasPlaying = { current: false }

/** The whole flight as a line: solid where measured, dashed where estimated, dotted where unknown, hatched where nothing was recorded, with its events. */
function Strip({ track, film, from, to, at }: { track: Track; film: Film | null; from: number; to: number; at: number }) {
  const scrub = useScrub(from, to)
  const x = (t: number) => ((t - from) / (to - from)) * 1000
  const seen = (t: number) => t >= from && t <= to
  const marks = track.marks.filter((m) => seen(m.t) && m.type !== 'gap')
  const span = film ? null : spanAt(track, at)
  const pause = film ? null : pauseAt(track, at)
  return (
    <div className="replay-strip">
      {!film && <Bands track={track} from={from} to={to} />}
      <svg {...scrub} viewBox="0 0 1000 34" preserveAspectRatio="none" role="slider" tabIndex={0} aria-label="Time" aria-valuemin={0} aria-valuemax={Math.round((film?.length ?? track.duration) / 1000)} aria-valuenow={Math.round(at / 1000)}
        aria-valuetext={`${time(at)}${pause ? `, recording paused for ${lengthOf(pause.to - pause.from)}` : span ? `, ${KEY.find(([k]) => k === span.kind)?.[1].toLowerCase()}` : ''}`}>
        <rect width="1000" height="34" fill="transparent" />
        {film ? film.scenes.map((s, i) => <rect key={i} x={x(film.starts[i]) + 1} width={Math.max(1, x(film.starts[i] + sceneMs(s)) - x(film.starts[i]) - 2)} y="17" height="8" fill={s.title ? '#3dd6ff' : '#4d7f99'} />)
          : track.spans.filter((s) => s.to > from && s.from < to && !(s.kind === 'unknown' && within(track, s))).map((s) => (
            <line key={s.from} x1={x(Math.max(from, s.from))} x2={x(Math.min(to, s.to))} y1="21" y2="21" stroke={SURE[s.kind].colour} strokeWidth={s.kind === 'unknown' ? 1 : 6} strokeDasharray={s.kind === 'unknown' ? '1 5' : s.kind === 'estimated' ? '4 4' : s.kind === 'pieced' ? '2 3' : '9 3'} vectorEffect="non-scaling-stroke" />
          ))}
      </svg>
      {!film && track.flight.fixes.filter((f) => seen(f.t)).slice(0, 400).map((f) => <i key={f.t} className="replay-fix" style={{ left: `${x(f.t) / 10}%` }} title={`Measured at ${time(f.t)}`} />)}
      {!film && marks.slice(0, 200).map((m, i) => (
        <button key={i} type="button" tabIndex={-1} className={`replay-mark m-${m.type}`} style={{ left: `${x(m.t) / 10}%` }} title={`${time(m.t)}  ${m.label}${m.detail ? `, ${m.detail}` : ''}`} onClick={() => seek(m.t)}>{SYMBOL[m.type]}</button>
      ))}
      {!film && track.pauses.filter((p) => seen(p.from)).slice(0, 200).map((p) => (
        <button key={p.from} type="button" tabIndex={-1} className="replay-mark m-pause" style={{ left: `${x(p.from) / 10}%` }} title={`${time(p.from)}  Recording paused for ${lengthOf(p.to - p.from)}`} onClick={() => seek(p.from)}>❚❚</button>
      ))}
      <b className="replay-now" style={{ left: `${Math.min(100, Math.max(0, x(at) / 10))}%` }} />
    </div>
  )
}

const TALL = 46
/** One line of the instruments. It stops where nothing was recorded. */
function Graph({ name, series, track, from, to, at, show }: { name: string; series: Series; track: Track; from: number; to: number; at: number; show: (v: number) => string }) {
  const scrub = useScrub(from, to)
  const [over, setOver] = useState<number | null>(null)
  const { path, low, high } = useMemo(() => {
    const a = Math.max(0, lastAt(series, from)), b = Math.min(series.length, lastAt(series, to) + 2)
    // More points than the screen has room for would only cost time.
    const skip = Math.max(1, Math.floor((b - a) / 2500))
    const list = series.slice(a, b).filter((p, i) => i % skip === 0 || p.v == null)
    const values = list.flatMap((p) => (p.v == null ? [] : [p.v]))
    if (!values.length) return { path: '', low: 0, high: 0 }
    const low = Math.min(0, ...values), high = Math.max(low + 1, ...values)
    let pen = false
    const path = list.map((p) => {
      if (p.v == null) { pen = false; return '' }
      const d = `${pen ? 'L' : 'M'}${(((p.t - from) / (to - from)) * 1000).toFixed(1)} ${(TALL - 3 - ((p.v - low) / (high - low)) * (TALL - 7)).toFixed(1)}`
      pen = true
      return d
    }).join('')
    return { path, low, high }
  }, [series, from, to])
  const valueAt = (t: number) => { if (pauseAt(track, t)) return null; const s = statusAt(track, t); return name === 'Speed' ? s.speed : s.altitude }
  const pointed = over ?? at
  const value = valueAt(pointed)
  const x = ((pointed - from) / (to - from)) * 100
  return (
    <div className="replay-graph">
      <span className="replay-graph-name">{name} <b>{value == null ? (pauseAt(track, pointed) ? 'paused' : legAt(track, pointed) ? 'quantum' : 'no reading') : name === 'Speed' ? `${Math.round(value)} m/s` : near(Math.max(1, value))}</b>{over != null && <small> at {time(over)}</small>}</span>
      <div className="replay-plot">
        <Bands track={track} from={from} to={to} quantum />
        <svg {...scrub} viewBox={`0 0 1000 ${TALL}`} preserveAspectRatio="none" aria-hidden
          onPointerMove={(e) => { scrub.onPointerMove(e); const r = e.currentTarget.getBoundingClientRect(); setOver(from + ((e.clientX - r.left) / r.width) * (to - from)) }} onPointerLeave={() => setOver(null)}>
          <rect width="1000" height={TALL} fill="transparent" />
          {low < 0 && <line x1="0" x2="1000" y1={TALL - 3 - ((0 - low) / (high - low)) * (TALL - 7)} y2={TALL - 3 - ((0 - low) / (high - low)) * (TALL - 7)} className="replay-zero" vectorEffect="non-scaling-stroke" />}
          {path ? <path d={path} vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        {path && <span className="replay-high">{show(high)}</span>}
        {!path && !pauseAt(track, (from + to) / 2) && !legAt(track, (from + to) / 2) && <span className="replay-none">No readings here</span>}
        {x >= 0 && x <= 100 && <b className={over != null ? 'over' : ''} style={{ left: `${x}%` }} />}
      </div>
    </div>
  )
}

const LENGTHS = [15, 30, 60, 120, 300]
function Ask({ film, track, sizeOf, onExport }: Pick<Props, 'film' | 'track' | 'sizeOf' | 'onExport'>) {
  const { mode, rate } = useReplay()
  const [what, setWhat] = useState<'recap' | number>(mode === 'recap' ? 'recap' : 30)
  const [size, setSize] = useState(0)
  const left = (track.duration - clock.t) / rate / 1000
  const length = what === 'recap' ? film.length : Math.min(what, left) * 1000
  return (
    <form className="replay-ask" onSubmit={(e) => { e.preventDefault(); onExport(what === 'recap' ? what : what * 1000, SIZES[size][1]) }}>
      <label>Movie <select value={String(what)} onChange={(e) => setWhat(e.target.value === 'recap' ? 'recap' : Number(e.target.value))}>
        <option value="recap">The recap ({time(film.length)})</option>
        {LENGTHS.map((s) => <option key={s} value={s}>This view from here, {s < 60 ? `${s} seconds` : `${s / 60} min`}</option>)}
      </select></label>
      <label>Size <select value={size} onChange={(e) => setSize(Number(e.target.value))}>{SIZES.map(([name], i) => <option key={name} value={i}>{name}</option>)}</select></label>
      <button type="submit">Make movie</button>
      <small>A WebM file of about {Math.max(1, Math.round(sizeOf({ ...SIZES[size][1], length })))} MB goes to your downloads. It is made on this computer and sent nowhere. The movie shows your flight and says what is estimated. Turn Readouts off to leave the instruments out.</small>
    </form>
  )
}
