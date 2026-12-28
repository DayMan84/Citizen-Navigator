import { useEffect, useState } from 'react'
import { DANGER, record } from '@/nav/danger'
import { DISC } from '@/nav/globeView'
import { answer, nameAttacker, skipName, useDanger } from '@/store/dangerStore'
import { useNavStore } from '@/store/navStore'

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

/** Warning on the flight card, in the card's own units. It flashes briefly, then stays still while it asks. */
export function CardDanger() {
  const shown = useDangerAlert()
  const note = useDanger((s) => s.note)
  const keys = useAnswerKeys()
  if (!shown) return note && <CardNote {...note} />
  const { key, colour, title, lines, ask } = shown
  const rows = [...lines, ...(ask ? ['Still there?'] : [])]
  const answers = [keys.yes && `${keys.yes} yes`, keys.no && `${keys.no} no`].filter(Boolean).join(' · ')
  const height = 44 + rows.length * 19 + (ask && answers ? 19 : 0)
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

function CardNote({ text, good }: { text: string; good: boolean }) {
  return (
    <g className="card-danger-note">
      <rect x={DISC.x - 146} y={DISC.y - 114} width={292} height={28} rx={6} fill="#0a0f15" fillOpacity={0.95} stroke={good ? '#27e03a' : '#ffb02e'} strokeOpacity={0.8} />
      <text x={DISC.x} y={DISC.y - 95} textAnchor="middle" fontSize={14} fontWeight={600} fill="#fff" {...fit(text)}>{text}</text>
    </g>
  )
}

/** The same warning over the full map, where it can be clicked. */
export function MapDanger() {
  const shown = useDangerAlert()
  const note = useDanger((s) => s.note)
  const naming = useDanger((s) => s.naming)
  if (!shown && naming) return <NameAttacker key={naming.id} kind={naming.kind} />
  if (!shown) return note && <div className="map-danger-note" data-good={note.good} role="status">{note.text}</div>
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
function NameAttacker({ kind }: { kind: 'pvp' | 'griefing' }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const note = useDanger((s) => s.note)
  const offenders = useDanger((s) => s.offenders)
  const submit = async () => {
    setBusy(true)
    if (!(await nameAttacker(name))) setBusy(false)
  }
  return (
    <form className="map-danger map-danger-name" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <strong>{kind === 'pvp' ? 'PvP reported' : 'Griefing reported'}</strong>
      <label htmlFor="attacker">Who did it? Leave it out if you are not sure.</label>
      <div>
        <input id="attacker" value={name} onChange={(e) => setName(e.target.value)} placeholder="Player name" maxLength={60} list="attackers" autoComplete="off" spellCheck={false} />
        <datalist id="attackers">{offenders.slice(0, 200).map((o) => <option key={o.handle} value={o.handle} />)}</datalist>
        <button type="submit" className="ovl-chip" disabled={busy || !name.trim()}>Add</button>
        <button type="button" className="ovl-chip" onClick={skipName}>Skip</button>
      </div>
      {note && !note.good && <span role="status">{note.text}</span>}
    </form>
  )
}
