import { useEffect, useState } from 'react'
import { CardReroute } from '@/components/RoutePlanner'
import { CardSlot } from '@/components/CardSlot'
import { DANGER, record } from '@/nav/danger'
import { DISC } from '@/nav/globeView'
import { answer, nameAttacker, skipName, undoReport, useDanger } from '@/store/dangerStore'
import { cancelHold, cancellable, useHolds, type Hold } from '@/store/holdStore'
import { useNavStore } from '@/store/navStore'
import { useRoutes } from '@/store/routeStore'

type Shown = { key: string; colour: string; title: string; lines: string[]; ask: boolean }

/** What to show now. Someone dangerous close by goes before the area, which comes back after. */
export function useDangerAlert(): Shown | null {
  const alert = useDanger((s) => s.alert)
  const sighting = useDanger((s) => s.sighting)
  if (sighting) return { key: `player-${sighting.at}`, colour: sighting.reports ? DANGER.red : DANGER.yellow, title: sighting.reports ? 'Reported player nearby' : 'Named player nearby', lines: [`${sighting.handle}, ${record(sighting)}`], ask: false }
  return alert && { key: `area-${alert.at}`, colour: DANGER[alert.level], title: alert.title, lines: [alert.detail, ...(alert.who ? [alert.who] : [])], ask: alert.ask }
}

const pretty = (keys?: string) => keys?.replace('CommandOrControl', 'Ctrl')

function useAnswerKeys() {
  const [keys, setKeys] = useState<{ yes?: string; no?: string }>({})
  const interactive = useNavStore((s) => s.interactive)
  useEffect(() => {
    void window.scNav?.getSettings?.().then((s) => setKeys({ yes: pretty(s.hotkeys.areaActive), no: pretty(s.hotkeys.areaQuiet) }))
  }, [interactive])
  return keys
}

const isAsking = (shown: Shown | null) => Boolean(shown?.ask)

/** The report the shortcut would cancel now. */
export function useCancellable() {
  const items = useHolds((s) => s.items)
  return cancellable(items, isAsking(useDangerAlert()))
}

/** When a held report goes out, counting down. */
function useLeft(item: Hold | undefined) {
  const [now, setNow] = useState(Date.now)
  const id = item && !item.waiting ? item.id : undefined
  useEffect(() => {
    if (!id) return
    setNow(Date.now())
    const tick = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(tick)
  }, [id])
  if (!item || item.waiting) return ''
  return `${item.shared ? 'sends' : 'saves'} in ${Math.max(1, Math.min(10, Math.ceil((item.until - now) / 1000)))} s`
}

/** A report that can still be cancelled, on the flight card. Clicks go to the game there, so it names the shortcut. */
function CardHold({ item, cancelKey }: { item: Hold; cancelKey?: string }) {
  const left = useLeft(item)
  const lines = [[item.text, left].filter(Boolean).join(' · '), ...(cancelKey ? [`${cancelKey} cancels`] : [])]
  const height = 12 + lines.length * 19
  return (
    <g className="card-danger-note">
      <rect x={DISC.x - 146} y={DISC.y - 86 - height} width={292} height={height} rx={6} fill="#0a0f15" fillOpacity={0.95} stroke="#8aeaff" strokeOpacity={0.8} />
      {lines.map((line, i) => <text key={i} x={DISC.x} y={DISC.y - 86 - height + 20 + i * 19} textAnchor="middle" fontSize={14} fontWeight={600} fill={i ? '#8aeaff' : '#fff'} {...fit(line)}>{line}</text>)}
    </g>
  )
}

/** Every report that can still be cancelled, over the full map. */
export function MapHolds() {
  const items = useHolds((s) => s.items)
  return items.length > 0 && <div className="map-holds">{items.map((item) => <MapHold key={item.id} item={item} />)}</div>
}
function MapHold({ item }: { item: Hold }) {
  const left = useLeft(item)
  return (
    <div className="map-hold">
      <span role="status">{item.text}</span>
      {left && <span>{left}</span>}
      <button type="button" className="ovl-chip" onClick={() => cancelHold(item.id)}>Cancel</button>
    </div>
  )
}

/** Moves a short note from the top of the card to just over the approach's side needle. */
export const LOW = 'translate(0 170)'

/** Warning on the flight card, in the card's own units. It flashes briefly, then stays still while it asks. */
export function CardDanger({ small }: { /** While an approach is on the card, whose advice has to stay in sight. */ small?: boolean }) {
  const shown = useDangerAlert()
  const note = useDanger((s) => s.note)
  const keys = useAnswerKeys()
  const held = useCancellable()
  const rerouting = useRoutes((s) => Boolean(s.offer))
  if (held && (!held.waiting || !shown)) return <g transform={small ? LOW : undefined}><CardHold item={held} cancelKey={keys.no} /></g>
  if (!shown && rerouting) return <CardReroute {...keys} small={small} />
  if (!shown) return note && <g transform={small ? LOW : undefined}><CardNote {...note} /></g>
  const { key, colour, title, lines, ask } = shown
  const rows = [...lines, ...(ask ? ['Still there?'] : [])]
  const answers = [keys.yes && `${keys.yes} yes`, keys.no && `${keys.no} no`].filter(Boolean).join(' · ')
  const height = 44 + rows.length * 19 + (ask && answers ? 19 : 0)
  if (small) {
    return (
      <g key={key}>
        <circle className="danger-flash" cx={DISC.x} cy={DISC.y} r={DISC.r} fill={colour} />
        <circle cx={DISC.x} cy={DISC.y} r={163} fill="none" stroke={colour} strokeWidth={7} />
        <CardSlot className="card-danger" at="bottom" colour={colour} title={title.toUpperCase()} lines={[...rows.slice(0, 1), ...(ask && answers ? [`Still there? ${answers}`] : [])]} />
      </g>
    )
  }
  // Clear of the middle, where the player is looking for the way out.
  const top = DISC.y - 34 - height
  return (
    <g key={key} className="card-danger" textAnchor="middle">
      <circle className="danger-flash" cx={DISC.x} cy={DISC.y} r={DISC.r} fill={colour} />
      <circle cx={DISC.x} cy={DISC.y} r={163} fill="none" stroke={colour} strokeWidth={7} />
      <rect x={DISC.x - 142} y={top} width={284} height={height} rx={7} fill="#0a0f15" fillOpacity={0.94} stroke={colour} strokeWidth={2} />
      <text x={DISC.x} y={top + 28} fontSize={18} fontWeight={700} letterSpacing={0.8} fill={colour}>{title.toUpperCase()}</text>
      {rows.map((row, i) => <text key={i} x={DISC.x} y={top + 50 + i * 19} fontSize={14} fontWeight={600} fill="#fff" {...fit(row)}>{row}</text>)}
      {ask && answers && <text x={DISC.x} y={top + 50 + rows.length * 19} fontSize={13} fontWeight={600} fill="#8aeaff" {...fit(answers)}>{answers}</text>}
    </g>
  )
}

/** Squeezes a line that would run out of the box, such as one with a long player name. */
const fit = (text: string) => (text.length > 36 ? { textLength: 266, lengthAdjust: 'spacingAndGlyphs' as const } : {})

/** Breaks a longer note into lines that fit the box. */
const wrap = (text: string) => text.split(' ').reduce<string[]>((lines, word) => {
  const last = lines.at(-1)
  return last !== undefined && last.length + word.length < 36 ? [...lines.slice(0, -1), `${last} ${word}`] : [...lines, word]
}, [])

function CardNote({ text, good }: { text: string; good: boolean }) {
  const lines = wrap(text), more = (lines.length - 1) * 19
  const top = DISC.y - 114 - more / 2
  return (
    <g className="card-danger-note">
      <rect x={DISC.x - 146} y={top} width={292} height={28 + more} rx={6} fill="#0a0f15" fillOpacity={0.95} stroke={good ? '#27e03a' : '#ffb02e'} strokeOpacity={0.8} />
      {lines.map((line, i) => <text key={i} x={DISC.x} y={top + 19 + i * 19} textAnchor="middle" fontSize={14} fontWeight={600} fill="#fff" {...fit(line)}>{line}</text>)}
    </g>
  )
}

/** The same warning over the full map, where it can be clicked. */
export function MapDanger() {
  const shown = useDangerAlert()
  const note = useDanger((s) => s.note)
  const naming = useDanger((s) => s.naming)
  const waiting = useDanger((s) => s.waiting)
  if (!shown && naming) return <NameAttacker key={naming.id} id={naming.id} kind={naming.kind} />
  // While a report waits for a position, its Cancel button says so.
  if (!shown) return note && !waiting && <div className="map-danger-note" data-good={note.good} role="status">{note.text}</div>
  return (
    <div key={shown.key} className="map-danger" role="alert" style={{ borderColor: shown.colour }}>
      <i className="danger-flash" style={{ background: shown.colour }} />
      <strong style={{ color: shown.colour }}>{shown.title}</strong>
      {shown.lines.map((line) => <span key={line}>{line}</span>)}
      {shown.ask && (
        <div>
          <span>Still there?</span>
          <button type="button" className="ovl-chip" onClick={() => void answer(true)}>Yes</button>
          <button type="button" className="ovl-chip" onClick={() => void answer(false)}>No</button>
        </div>
      )}
    </div>
  )
}

/** Asks who did it after a report by hand. Shown on the map, because the flight card can't be typed into. */
function NameAttacker({ id, kind }: { id: string; kind: 'pvp' | 'griefing' }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const note = useDanger((s) => s.note)
  const offenders = useDanger((s) => s.offenders)
  const submit = async () => {
    setBusy(true)
    if (!(await nameAttacker(name))) setBusy(false)
  }
  const drop = async () => {
    setBusy(true)
    await undoReport(id)
    setBusy(false)
  }
  return (
    <form className="map-danger map-danger-name" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <strong>{kind === 'pvp' ? 'PvP report' : 'Griefing report'}</strong>
      <label htmlFor="attacker">Who did it? Leave it out if you are not sure.</label>
      <div>
        <input id="attacker" value={name} onChange={(e) => setName(e.target.value)} placeholder="Player name" maxLength={60} list="attackers" autoComplete="off" spellCheck={false} />
        <datalist id="attackers">{offenders.slice(0, 200).map((o) => <option key={o.handle} value={o.handle} />)}</datalist>
        <button type="submit" className="ovl-chip" disabled={busy || !name.trim()}>Add</button>
        <button type="button" className="ovl-chip" onClick={skipName}>Skip name</button>
        <button type="button" className="ovl-chip" disabled={busy} onClick={() => void drop()}>Cancel report</button>
      </div>
      <small>Skip name keeps the report. Cancel report removes it for everyone.</small>
      {note && !note.good && <span role="status">{note.text}</span>}
    </form>
  )
}
