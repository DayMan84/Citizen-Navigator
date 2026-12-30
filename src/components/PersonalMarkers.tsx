import { useEffect, useRef, useState } from 'react'
import { PanelSection } from './PanelSection'
import { Tip } from './Tip'
import { clearFadedWeather, deletePin, editMarker, freshness, isWeather, kinds, markHere, savePin, setDeath, useMarkers, weatherAge, weatherKinds, WEATHER_MINUTES, type Kind, type Pin } from '@/store/markerStore'
import { useSystemStore } from '@/store/systemStore'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { systemName } from '@/data/systems'
import { latLonOf } from '@/nav/frames'
import { formatDistance } from '@/data/stanton'
import './markers.css'

const shapes: Record<Kind,string> = {
  Ship:'M12 2 22 20 12 16 2 20Z M12 7V16',
  Fighter:'M12 2 15 12 21 7 22 19 15 17 12 22 9 17 2 19 3 7 9 12Z',
  Freighter:'M9 3H15L17 7V20H7V7Z M7 9H3V18H7 M17 9H21V18H17 M10 8H14 M10 16H14',
  Corpse:'M8 21V17C0 13 3 3 12 3S24 13 16 17V21Z M8 10L10 12M10 10L8 12 M14 10L16 12M16 10L14 12 M12 18V21',
  Gear:'M3 7 12 2 21 7V17L12 22 3 17Z M3 7 12 12 21 7 M12 12V22 M8 5 17 10',
  Landmark:'M2 20 10 4 15 14 18 9 23 20Z M7 10 10 12 13 10',
  Camp:'M2 20 14 3 M22 20 10 3 M2 20H22 M8 20 12 13 16 20',
  Discovery:'M12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9Z',
  Hazard:'M12 3 22 21H2Z M12 9V14 M12 17V18',
  Pin:'M12 22C10 19 4 14 4 10A8 8 0 1 1 20 10C20 14 14 19 12 22Z M15 10A3 3 0 1 1 9 10A3 3 0 1 1 15 10',
  Rain:'M7 14A4 4 0 0 1 7 6A6 6 0 0 1 18 7A3.5 3.5 0 0 1 18 14Z M8 17 7 21 M12 17 11 21 M16 17 15 21',
  Storm:'M7 13A4 4 0 0 1 7 5A6 6 0 0 1 18 6A3.5 3.5 0 0 1 18 13 M13 10 9 16H14L11 22',
  Snow:'M12 2V22 M3.5 7 20.5 17 M20.5 7 3.5 17 M9 3 12 6 15 3 M9 21 12 18 15 21',
  Sandstorm:'M3 7H15A3 3 0 1 0 12 4 M2 12H19A3 3 0 1 1 16 15 M5 17H11A2 2 0 1 1 9 20',
  Fog:'M4 6H20 M2 10H16 M7 14H22 M3 18H18',
}
export function PinIcon({ icon }: { icon: Kind }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round"><path d={shapes[icon]}/></svg>
}

function where(p: Pin) {
  if (!p.localKm) return 'XYZ · ' + p.position.map(v => Math.round(v)).join(' / ') + ' m'
  const {lat,lon} = latLonOf(p.localKm)
  return p.containerName + ' · ' + lat.toFixed(5) + '° / ' + lon.toFixed(5) + '°'
}
/** Where the position came from, and how precise a map pick was. */
function origin(p: Pin) {
  return p.accuracyM ? p.source + ' · within ' + formatDistance(p.accuracyM) : p.source
}
function route(p: Pin) {
  useNavStore.getState().setDestinationFromPlace(p)
  useNavStore.getState().setHint('Route set · ' + p.name)
}
function focus(p: Pin) {
  const overlay = useOverlayStore.getState()
  if (overlay.followPlayer) overlay.set({ followPlayer:false })
  const nav = useNavStore.getState()
  nav.requestFocus(p.id, {mode:'site'})
  nav.setInfoOpen(false)
}

export function PersonalMarkers({onLocate}: {onLocate?: () => void}) {
  const { pins, death } = useMarkers()
  const system = useSystemStore(s => s.systemId)
  const hasFix = useNavStore(s => s.ready && !!s.player)
  const [query, setQuery] = useState('')
  const list = pins.filter(p => p.system === system)
  const shown = list.filter(p => [p.name,p.note,p.icon,p.containerName].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
  return <PanelSection title="Personal markers" hint={systemName(system) + ' · Saved on this device'} actions={<span className="panel-count">{list.length}</span>}>
    <div className="pins">
      <Tip about="marking a position" tip={hasFix ? 'You can also right-click a surface or location.' : 'Run /showlocation or right-click a surface or location on the map.'}><button className="ghost-btn" onClick={markHere} disabled={!hasFix}>+ Mark my position</button></Tip>
      <Tip about="saving your position on death" tip="Requires live telemetry and a fix within 15 seconds. Estimated positions can drift."><label><input type="checkbox" checked={death} onChange={e=>setDeath(e.target.checked)}/> Save last known position on death</label></Tip>
      {list.length > 0 && <input type="search" placeholder="Search name, icon, body or notes" aria-label="Search personal markers" value={query} onChange={e=>setQuery(e.target.value)}/>}
      {list.some(p=>!freshness(p)) && <button className="ghost-btn" onClick={()=>clearFadedWeather()}>Remove faded weather</button>}
      {list.length > 0 && !shown.length && <small>No matching markers.</small>}
      {shown.map(p => <article key={p.id}>
        <button type="button" className="pin-name" style={{color:p.color}} onClick={()=>editMarker(p)}>
          <PinIcon icon={p.icon}/>{p.name}
        </button>
        <small>{p.icon} · {where(p)}</small>
        <small>{origin(p)} · {new Date(p.at).toLocaleString()}</small>
        {isWeather(p.icon) && <small className={freshness(p) ? '' : 'faded'}>{weatherAge(p)}</small>}
        {p.note && <p>{p.note}</p>}
        <div className="pin-actions">
          {isWeather(p.icon) && <button title="Still there. Restart its timer." onClick={()=>savePin({...p,seenAt:Date.now()})}>Seen again</button>}
          <button onClick={()=>{ route(p); onLocate?.() }}>Route to</button>
          <button onClick={()=>useNavStore.getState().appendPlaceAsWaypoint(p)}>+ Stop</button>
          <button title="Stops Follow and flies to the marker" onClick={()=>{ focus(p); onLocate?.() }}>Locate</button>
          <button onClick={()=>editMarker(p)}>Edit</button>
          <button onClick={()=>savePin({...p,visible:!p.visible})}>{p.visible?'Hide':'Show'}</button>
        </div>
      </article>)}
    </div>
  </PanelSection>
}

export function MarkerEditor() {
  const draft = useMarkers(s=>s.draft)
  const system = useSystemStore(s=>s.systemId)
  useEffect(()=>{ if (draft && draft.system !== system) editMarker(null) },[draft,system])
  return draft && draft.system === system ? <Editor key={draft.id} pin={draft}/> : null
}

function Editor({pin}:{pin:Pin}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const existing = useMarkers(s=>s.pins.some(p=>p.id===pin.id))
  const [p,set] = useState(pin)
  const [confirm,setConfirm] = useState(false)
  const [error,setError] = useState('')
  const close = () => editMarker(null)
  useEffect(()=>{
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  },[])
  function submit(navigate=false) {
    const saved = {...p, name:p.name.trim(), note:p.note.trim()}
    if (!saved.name) return setError('Enter a marker name.')
    if (!savePin(saved)) return setError('Unable to save. Check local storage.')
    if (navigate) route(saved)
    else useNavStore.getState().setHint('Saved · ' + saved.name)
    close()
  }
  return <dialog ref={dialog} className="pin-editor" onCancel={close} aria-label="Personal marker">
    <form className="pins" onSubmit={e=>{e.preventDefault();submit()}}>
      <header><strong>{existing?'Edit marker':'New marker'} · {systemName(p.system)}</strong><button type="button" onClick={close}>Cancel</button></header>
      <small>{where(p)}<br/>{origin(p)} · {new Date(p.at).toLocaleString()}</small>
      {!existing && (p.accuracyM ?? 0) > 5000 && <b>Picked from far out. Zoom in and right-click again for a closer position.</b>}
      {!existing && !p.accuracyM && Date.now()-p.at>15000 && <b>Last known position · refresh /showlocation for a current fix.</b>}
      <input type="text" autoFocus maxLength={80} placeholder="Marker name" aria-label="Marker name" value={p.name} onChange={e=>set({...p,name:e.target.value})}/>
      <div className="pin-icons">{kinds.filter(icon=>!isWeather(icon)).map(icon=><button key={icon} type="button" aria-pressed={p.icon===icon} onClick={()=>set({...p,icon})} style={{color:p.icon===icon?p.color:undefined}}><PinIcon icon={icon}/>{icon}</button>)}</div>
      <small>Weather you saw · fades from the map over time</small>
      <div className="pin-icons">{weatherKinds.map(icon=><button key={icon} type="button" aria-pressed={p.icon===icon} onClick={()=>set({...p,icon,
        // Rename only while the name is still the automatic one.
        name: isWeather(p.name as Kind) ? icon : p.name, seenAt:p.seenAt ?? p.at, lastsMin:p.lastsMin ?? WEATHER_MINUTES})} style={{color:p.icon===icon?p.color:undefined}}><PinIcon icon={icon}/>{icon}</button>)}</div>
      {isWeather(p.icon) && <label>Fades after <select value={p.lastsMin ?? WEATHER_MINUTES} onChange={e=>set({...p,lastsMin:Number(e.target.value)})}>
        {[[15,'15 minutes'],[30,'30 minutes'],[60,'1 hour'],[180,'3 hours'],[720,'12 hours'],[0,'Never']].map(([v,label])=><option key={v} value={v}>{label}</option>)}
      </select></label>}
      <div className="pin-actions">
        {['#6ee7ff','#ff837b','#ffce72','#83f2ad','#d5a1ff','#f5f8ff'].map(color=><button type="button" className="pin-color" key={color} style={{background:color}} aria-label={'Color '+color} aria-pressed={p.color===color} onClick={()=>set({...p,color})}/>)}
        <label><input type="checkbox" checked={p.visible} onChange={e=>set({...p,visible:e.target.checked})}/> Show on map</label>
      </div>
      <textarea placeholder="Ship model, nearby terrain, gear, shard or other notes…" aria-label="Marker notes" rows={4} maxLength={2000} value={p.note} onChange={e=>set({...p,note:e.target.value})}/>
      {error && <b role="alert">{error}</b>}
      <div className="pin-actions">
        {existing && <button type="button" className="pin-delete" onClick={()=>{
          if (!confirm) return setConfirm(true)
          if (deletePin(p.id)) close()
          else setError('Unable to delete marker.')
        }}>{confirm?'Confirm delete':'Delete'}</button>}
        <button type="submit">Save</button>
        <button type="button" className="pin-primary" onClick={()=>submit(true)}>Save &amp; route</button>
      </div>
    </form>
  </dialog>
}
