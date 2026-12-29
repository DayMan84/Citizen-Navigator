import { useEffect, useState } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { getBody } from '@/data/stanton'
import { systemName } from '@/data/systems'
import { again, turning } from '@/nav/photo'
import { useSystemStore } from '@/store/systemStore'
import type { PhotoPlan } from './plans'
import { deletePlan, openPlan, planWorld, usePhoto } from './photoStore'
import { span, when } from './PhotoView'
import { compassOf } from './sky'
import './photo.css'

/** Saved photo plans, each with the next time its light comes back. */
export function PhotoLibrary() {
  const plans = usePhoto((s) => s.plans), [now, setNow] = useState(Date.now), [sure, setSure] = useState('')
  // Only the worlds of the open system are loaded.
  useSystemStore((s) => s.systemId)
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(id) }, [])
  return (
    <PanelSection title="Photo plans" hint="Plan pictures by the light: golden hour, sunsets behind a mountain, and worlds in the sky." actions={<button type="button" className="ghost-btn" onClick={planWorld}>New plan</button>}>
      {!plans.length && <p className="muted">No plans yet. Select a planet or a moon and press New plan, or right-click the ground and choose “Plan a photo here”.</p>}
      <ul className="photo-list">
        {plans.map((p) => (
          <li key={p.id}>
            <span><strong>{p.name}</strong><small>{next(p, now)}</small>{p.note && <small>{p.note}</small>}</span>
            <button type="button" className="ovl-chip" onClick={() => openPlan(p)}>Open</button>
            <button type="button" className="ovl-chip" onClick={() => (sure === p.id ? deletePlan(p.id) : setSure(p.id))}>{sure === p.id ? 'Confirm' : 'Delete'}</button>
          </li>
        ))}
      </ul>
    </PanelSection>
  )
}
function next(p: PhotoPlan, now: number) {
  const body = useSystemStore.getState().systemId === p.system ? getBody(p.bodyId) : undefined, turn = body && turning(body), look = `look ${compassOf(p.bearing)}`
  if (!body) return `${systemName(p.system)}, ${look}. Open it for its next time.`
  if (!turn?.timed) return `${body.name}, ${look}. Its times are not known.`
  // The next one that can still be reached in time.
  const t = again(p.at, body, now + p.leadMin * 60_000)
  return `${body.name}, ${look}. Next light ${when(t, now)}, be there ${when(t - p.leadMin * 60_000, now)}, in ${span(t - p.leadMin * 60_000 - now)}.`
}
