import { useEffect, useState } from 'react'
import { noteTextureProgress } from '@/map/textures'
import type { HiResProgress } from '../../electron/services/hiResTextures'

/** Download and install progress for optional texture packs. */
export function TextureProgress({
  progress,
  className = '',
}: {
  progress: HiResProgress
  className?: string
}) {
  const active = progress.phase === 'downloading' || progress.phase === 'installing'
  const indeterminate = active && progress.bytesTotal <= 0
  const width = indeterminate ? undefined : `${Math.round(Math.min(1, progress.fraction) * 100)}%`
  const label =
    progress.tier === '2k' ? '2K' : progress.tier === '8k' ? '8K' : progress.tier === 'both' ? '2K + 8K' : 'Texture'
  const kicker =
    progress.phase === 'downloading'
      ? `${label} download`
      : progress.phase === 'installing'
        ? `${label} install`
        : progress.phase === 'error'
          ? `${label} pack`
          : 'Installed'
  const pct = !active ? (progress.phase === 'error' ? '—' : '100%') : indeterminate ? '…' : `${Math.round(progress.fraction * 100)}%`

  return (
    <div className={`tex-job ${progress.phase === 'error' ? 'error' : ''} ${className}`.trim()} role="status">
      <span className="tex-job-kicker">{kicker}</span>
      <span className="tex-job-msg">{progress.message}</span>
      <span className="tex-job-track" aria-hidden>
        <span className={`tex-job-fill${indeterminate ? ' busy' : ''}`} style={width ? { width } : undefined} />
      </span>
      <span className="tex-job-pct">{pct}</span>
    </div>
  )
}

/** Pinned under the title bar while a pack is downloading or installing. */
export function TextureJobBar() {
  const [progress, setProgress] = useState<HiResProgress | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!window.scNav?.onHiResProgress) return
    let hideTimer = 0
    const apply = (next: HiResProgress, persist: boolean) => {
      noteTextureProgress(next)
      const active = next.phase === 'downloading' || next.phase === 'installing'
      if (active) {
        setProgress(next)
        setVisible(true)
        window.clearTimeout(hideTimer)
        return
      }
      if (!persist) return
      if (next.phase === 'done' || next.phase === 'error') {
        setProgress(next)
        setVisible(true)
        window.clearTimeout(hideTimer)
        hideTimer = window.setTimeout(() => setVisible(false), next.phase === 'error' ? 12000 : 4200)
      }
    }
    const unsub = window.scNav.onHiResProgress((next) => apply(next, true))
    const status = window.scNav.textureStatus ?? window.scNav.hiResStatus
    if (status) void status().then((next) => apply(next, next.phase !== 'idle'))
    return () => {
      unsub()
      window.clearTimeout(hideTimer)
    }
  }, [])

  if (!visible || !progress) return null
  return <TextureProgress progress={progress} />
}
