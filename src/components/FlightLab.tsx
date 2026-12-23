import { useState } from 'react'
import { useSystemStore } from '@/store/systemStore'
import { getBody } from '@/data/stanton'
import { discardRecording, exportRecording, replay, startRecording, stopRecording, useLab } from '@/nav/flightLab'
import { parseGrid } from '@/nav/terrainMatch'

export function FlightLab({ live }: { live: boolean }) {
  const lab = useLab()
  const system = useSystemStore(s=>s.systemId)
  const [report,setReport] = useState('')
  const [notice,setNotice] = useState('')
  const grid = lab.grid
  const check = () => {
    const r = replay(undefined,grid?.system === system ? grid : undefined)
    const accuracy = r.mean == null ? 'No comparable fixes yet.' :
      'Mean ' + Math.round(r.mean) + ' m · P95 ' + Math.round(r.p95) + ' m · worst ' + Math.round(r.worst!) + ' m.'
    setReport(r.measured+' fixes · '+r.checked+' checked · '+r.missing+' unavailable. '+accuracy+' Terrain matches on '+r.terrain+' frames.')
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([exportRecording()],{type:'application/json'}))
    const a = document.createElement('a')
    a.href = url
    a.download = 'sc-flight-'+Date.now()+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  return <details open={lab.recording || undefined}>
    <summary>Flight recorder {lab.recording && ' · REC'} {lab.count || ''}</summary>
    <div className="sc-feed">
      <small>Local memory only, up to 36,000 frames. Includes locations, fixes, ship and flight instruments. Export before quitting.</small>
      {lab.recording ? <button onClick={stopRecording}>Stop recording</button> :
        lab.count ? <>
          <button onClick={check} disabled={lab.system !== system}>Replay · withhold alternate fixes</button>
          {lab.system !== system && <small>Return to {lab.system} for replay.</small>}
          <small>{report}</small>
          <button onClick={download}>Export flight JSON</button>
          <button onClick={()=>{discardRecording();setReport('')}}>Discard recording</button>
        </> : <button disabled={!live} onClick={()=>startRecording(system)}>Record flight</button>}
      <strong>Experimental terrain matching</strong>
      <small>Load a measured grid for the current system, verify its build, then take a fresh fix. A match estimates course during short decoupled flights.</small>
      <input type="file" aria-label="Elevation grid JSON" accept=".json" onChange={async e=>{
        const file=e.target.files?.[0]
        e.target.value=''
        if (!file) return
        try {
          if (file.size>32*1024*1024) throw Error('Use a regional grid under 32 MB')
          const g=parseGrid(JSON.parse(await file.text()))
          const body=getBody(g.body)
          if (g.system!==useSystemStore.getState().systemId || !body || !['moon','planet'].includes(body.kind))
            throw Error('Grid must identify a world in the active system')
          useLab.setState({grid:g})
          setNotice('')
          setReport('')
        } catch(err){ setNotice(String(err)) }
      }}/>
      {grid && <button onClick={()=>{useLab.setState({grid:undefined});setReport('')}}>Unload {grid.body} · {grid.build}</button>}
      {notice && <small role="alert">{notice}</small>}
    </div>
  </details>
}
