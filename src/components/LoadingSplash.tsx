import { useEffect, useState } from 'react'
import { useLoadProgress } from '@/map/loadProgress'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { systemName } from '@/data/systems'

/** Give up waiting on slow/missing textures after this long; the map works with placeholders. */
const TEXTURE_TIMEOUT_MS = 15_000
const FADE_MS = 450

export function LoadingSplash() {
  const ready = useNavStore((s) => s.ready)
  const interactive = useNavStore((s) => s.interactive)
  const systemId = useSystemStore((s) => s.systemId)
  const dataNote = useNavStore((s) => s.dataNote)
  const { itemsLoaded, itemsTotal, texturesIdle, firstFrame } = useLoadProgress()
  const [timedOut, setTimedOut] = useState(false)
  const [phase, setPhase] = useState<'loading' | 'fading' | 'done'>('loading')

  useEffect(() => {
    const t = window.setTimeout(() => setTimedOut(true), TEXTURE_TIMEOUT_MS)
    return () => window.clearTimeout(t)
  }, [])

  const texturesDone = texturesIdle || timedOut
  const complete = ready && firstFrame && texturesDone

  useEffect(() => {
    if (complete && phase === 'loading') setPhase('fading')
  }, [complete, phase])

  useEffect(() => {
    if (phase !== 'fading') return
    const t = window.setTimeout(() => setPhase('done'), FADE_MS)
    return () => window.clearTimeout(t)
  }, [phase])

  // In game mode the map is not drawn, so its first frame would never come, and the flight card does not need it.
  if (phase === 'done' || !interactive) return null

  const texFrac = itemsTotal ? itemsLoaded / itemsTotal : texturesDone ? 1 : 0
  const progress = (ready ? 0.3 : 0) + Math.min(texFrac, 1) * 0.5 + (firstFrame ? 0.2 : 0)
  const failed = !ready && dataNote?.startsWith('Failed')

  const steps: { label: string; state: 'done' | 'active' | 'wait'; detail?: string }[] = [
    { label: 'Navigation database', state: ready ? 'done' : 'active', detail: ready ? systemName(systemId) : undefined },
    {
      label: 'Planetary albedo',
      state: texturesDone ? 'done' : 'active',
      detail: itemsTotal ? `${itemsLoaded}/${itemsTotal}` : undefined,
    },
    { label: 'Starmap renderer', state: firstFrame ? 'done' : ready ? 'active' : 'wait' },
  ]

  return (
    <div
      className={`loading-splash ${phase === 'fading' ? 'fading' : ''}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
    >
      <div className="loading-core">
        <div className="loading-emblem" aria-hidden>
          <div className="loading-ring outer" />
          <div className="loading-ring inner" />
          <div className="loading-hex" />
        </div>
        <div className="loading-title">SC NAV</div>
        <div className="loading-sub">{systemName(systemId).toUpperCase()} STARMAP OVERLAY</div>
        <div className="loading-bar">
          <div className="loading-bar-fill" style={{ transform: `scaleX(${progress})` }} />
        </div>
        <ul className="loading-steps">
          {steps.map((s) => (
            <li key={s.label} className={`loading-step ${s.state}`}>
              <span className="loading-step-dot" />
              <span>{s.label}</span>
              {s.detail && <span className="loading-step-detail">{s.detail}</span>}
            </li>
          ))}
        </ul>
        {failed && <div className="loading-error">{dataNote}</div>}
      </div>
    </div>
  )
}
