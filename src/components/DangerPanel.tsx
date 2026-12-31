import { PanelSection } from '@/components/PanelSection'
import { getBody } from '@/data/stanton'
import { DANGER, record } from '@/nav/danger'
import { SERVICE, useDanger } from '@/store/dangerStore'
import { ShardPicker } from '@/components/ShardPicker'
import { useShard } from '@/store/shardStore'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'
import { GONE, RADIUS_KM, levelOf } from '../../server/rules'

/** Reports of PvP and griefing: what is out there. The buttons to add one are with the map controls. */
export function DangerPanel({ onSettings }: { onSettings: () => void }) {
  const s = useOverlayStore()
  const { areas, killers, note } = useDanger()
  const separate = useShard((v) => v.separate)
  const system = useSystemStore((v) => v.systemId)
  const here = areas.filter((a) => a.system === system)
  const go = (body: string | null) => {
    if (!body) return
    const nav = useNavStore.getState()
    nav.setSelectedBodyId(body)
    nav.requestFocus(body)
  }
  return (
    <PanelSection title="PvP and griefing" tip={<>
      <p>Areas within {RADIUS_KM} km of a reported attack.</p>
      <p>An area is red until a player finds it quiet, then yellow. It goes when {GONE} players have found it quiet, or after 24 hours without news.{!SERVICE && ' Reports stay on this computer.'}</p>
      <p>Reports never hold a player’s name. Who killed you is only listed here, on your computer, when your game log names them.</p>
      <p>To report an attack or take a report back, use the mouse icon at the top left of the map.</p>
    </>}>
      <label className="ovl-toggle">
        <input type="checkbox" className="ovl-switch-input" checked={s.showDanger} onChange={(e) => s.set({ showDanger: e.target.checked })} />
        <span className="ovl-switch" aria-hidden />
        <span className="ovl-toggle-label">Show heatmap</span>
      </label>
      <div className="ovl-row">
        <span>Warnings are {s.dangerAlerts ? 'on' : 'off'}</span>
        <button type="button" className="ovl-chip" onClick={onSettings}>Change in settings</button>
      </div>
      {SERVICE && separate && <ShardPicker what="reports" />}
      {note && <small role="status">{note.text}</small>}
      {here.length > 0 && (
        <ul className="ore-places">
          {here.map((a) => (
            <li key={a.id}>
              <button type="button" disabled={!a.body} onClick={() => go(a.body)}>
                <i style={{ background: DANGER[levelOf(a)] }} />
                <span>{a.kind === 'pvp' ? 'PvP' : 'Griefing'}, {a.body ? getBody(a.body)?.name ?? a.body : 'in space'}</span>
                <span>{new Date(a.lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {killers.length > 0 && (
        <div className="danger-players">
          <span>Players who killed you</span>
          {killers.slice(0, 10).map((o) => <div key={o.handle}><strong>{o.handle}</strong> {record(o)}</div>)}
        </div>
      )}
    </PanelSection>
  )
}
