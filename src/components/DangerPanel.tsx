import { PanelSection } from '@/components/PanelSection'
import { getBody } from '@/data/stanton'
import { DANGER, record } from '@/nav/danger'
import { SERVICE, reportHere, undoReport, useDanger } from '@/store/dangerStore'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore, type OverlayDisplay } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'
import { GONE, RADIUS_KM, levelOf } from '../../server/rules'

const SWITCHES: [keyof OverlayDisplay & ('showDanger' | 'dangerAlerts' | 'reportDeaths' | 'shareReports'), string][] = [
  ['showDanger', 'Show on map'],
  ['dangerAlerts', 'Warn me near reported areas and players'],
  ['reportDeaths', 'Report when another player kills me'],
  ['shareReports', 'Share my reports with other players'],
]

/** Reports of PvP and griefing: what is out there, and a way to add to it. */
export function DangerPanel() {
  const s = useOverlayStore()
  const { areas, offenders, note, own } = useDanger()
  const system = useSystemStore((v) => v.systemId)
  const here = areas.filter((a) => a.system === system)
  const go = (body: string | null) => {
    if (!body) return
    const nav = useNavStore.getState()
    nav.setSelectedBodyId(body)
    nav.requestFocus(body)
  }
  return (
    <PanelSection title="PvP and griefing" hint={`Areas within ${RADIUS_KM} km of a reported attack.`}>
      {SWITCHES.filter(([k]) => SERVICE || k !== 'shareReports').map(([k, label]) => (
        <label key={k} className="ovl-toggle">
          <input type="checkbox" className="ovl-switch-input" checked={s[k]} onChange={(e) => s.set({ [k]: e.target.checked })} />
          <span className="ovl-switch" aria-hidden />
          <span className="ovl-toggle-label">{label}</span>
        </label>
      ))}
      <div className="ovl-chips danger-actions">
        <button type="button" className="ovl-chip" onClick={() => reportHere('pvp')}>Report PvP here</button>
        <button type="button" className="ovl-chip" onClick={() => reportHere('griefing')}>Report griefing here</button>
        {(own.length > 0 || SERVICE) && <button type="button" className="ovl-chip" onClick={() => void undoReport()}>Undo last</button>}
      </div>
      {note && <small role="status">{note.text}</small>}
      {here.length > 0 && (
        <ul className="ore-places">
          {here.map((a) => (
            <li key={a.id}>
              <button type="button" disabled={!a.body} onClick={() => go(a.body)}>
                <i style={{ background: DANGER[levelOf(a)] }} />
                <span>{a.kind === 'pvp' ? 'PvP' : 'Griefing'}, {a.body ? getBody(a.body)?.name ?? a.body : 'in space'}{a.killer && <small> by {a.killer}{a.typed && ', unconfirmed'}</small>}</span>
                <span>{new Date(a.lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {offenders.length > 0 && (
        <div className="danger-players">
          <span>Most reported players</span>
          {offenders.slice(0, 10).map((o) => <div key={o.handle}><strong>{o.handle}</strong> {record(o)}</div>)}
        </div>
      )}
      <p className="ovl-note">
        An area is red until a player finds it quiet, then yellow. It goes when {GONE} players have found it quiet, or after 24 hours without news. {SERVICE ? '' : 'Reports stay on this computer. '}
        Names from the game log count as reports, even for an agreed fight, so take those back. Names that players typed are marked unconfirmed, and only set off a warning when two players agree.
      </p>
    </PanelSection>
  )
}
