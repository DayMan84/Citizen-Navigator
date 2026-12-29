import { useRef, useState } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { getBody } from '@/data/stanton'
import { solve } from '@/nav/cave'
import { importCave, removeCave, showCave, startCave, useCaves, walk } from '@/store/caveStore'
import './markers.css'

/** The player's maps of caves and other interiors. */
export function CavesPanel() {
  const { maps, loaded, walkId } = useCaves()
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [sure, setSure] = useState('')
  return (
    <PanelSection title="Caves and interiors" hint="Draw maps of caves and buildings from your own measurements, sketches and photos. They stay on your computer.">
      <div className="pins">
        <div className="pin-actions">
          <button type="button" className="pin-primary" onClick={() => startCave()}>New map</button>
          <button type="button" onClick={() => file.current?.click()}>Open a file</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (e) => {
            const chosen = e.target.files?.[0]
            // The same file can be chosen again.
            e.target.value = ''
            if (chosen) setError(await importCave(await chosen.text()) ?? '')
          }} />
        </div>
        {error && <b role="alert">{error}</b>}
        {loaded && maps.length === 0 && <small>You can also right-click a cave or a building on the map and choose <b>Map the inside</b>. In the game, <b>Ctrl+Alt+B</b> drops a breadcrumb and starts a map by itself.</small>}
        {maps.map((m) => {
          const known = [...solve(m).sure.values()], count = (k: string) => known.filter((v) => v === k).length
          return (
            <article key={m.id}>
              <button type="button" className="pin-name" onClick={() => showCave(m.id)}>{m.name || 'Unnamed map'}</button>
              <small>{m.place && getBody(m.place) ? `${getBody(m.place)!.name} · ` : ''}{m.nodes.length} points ({count('confirmed')} confirmed, {count('measured')} measured) · {m.levels.length} {m.levels.length === 1 ? 'level' : 'levels'}{walkId === m.id && ' · breadcrumbs go here'}</small>
              <div className="pin-actions">
                <button type="button" onClick={() => showCave(m.id)}>Open</button>
                {walkId === m.id && <button type="button" onClick={() => walk(null)}>Stop walking</button>}
                <button type="button" className="op-delete" onClick={() => (sure === m.id ? removeCave(m.id) : setSure(m.id))}>{sure === m.id ? 'Confirm delete' : 'Delete'}</button>
              </div>
            </article>
          )
        })}
      </div>
    </PanelSection>
  )
}
