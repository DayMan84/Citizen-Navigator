import { useEffect, useRef } from 'react'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useUpdate } from '@/store/updateStore'

/** Checks once at startup, and again now and then for an app that is left running. */
const EVERY_MS = 6 * 3600_000

/** Asks whether to install a newer version. Never over the game: it waits for the map. */
export function UpdatePrompt() {
  const state = useUpdate((s) => s.state)
  const later = useUpdate((s) => s.later)
  const interactive = useNavStore((s) => s.interactive)
  const wanted = useOverlayStore((s) => s.checkUpdates)
  const skipped = useOverlayStore((s) => s.skippedVersion)
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => window.scNav?.onUpdate?.((next) => useUpdate.setState({ state: next })), [])
  useEffect(() => {
    if (!wanted || !window.scNav?.checkUpdate) return
    const check = () => void window.scNav.checkUpdate()
    const first = window.setTimeout(check, 4000)
    const timer = window.setInterval(check, EVERY_MS)
    return () => { window.clearTimeout(first); window.clearInterval(timer) }
  }, [wanted])
  const busy = state?.status === 'downloading' || state?.status === 'installing'
  const open = Boolean(interactive && state?.version && (busy || (state.status === 'available' && !later && state.version !== skipped)))
  useEffect(() => {
    if (open) box.current?.showModal()
  }, [open])
  if (!open || !state) return null
  const put = () => useUpdate.setState({ later: true })
  return (
    <dialog ref={box} className="update-prompt" aria-labelledby="update-title" onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => { e.preventDefault(); if (!busy) put() }}>
      <h2 id="update-title">Update to version {state.version}?</h2>
      <p>You have version {state.current}.{state.canInstall
        ? ' The app downloads the new version, closes, and opens again by itself. Your settings and markers are kept.'
        : ' This copy can’t update itself, so get the new version from its download page.'}</p>
      {state.notes && !busy && <pre>{state.notes}</pre>}
      {state.message && <p role="alert" className="update-error">{state.message}</p>}
      {busy ? (
        <div role="status">
          <progress max={1} value={state.status === 'downloading' ? state.progress ?? 0 : undefined} />
          <span>{state.status === 'downloading' ? `Downloading ${Math.round((state.progress ?? 0) * 100)}%` : 'Installing. The app will restart.'}</span>
        </div>
      ) : (
        <footer>
          <button type="button" className="ghost-btn" onClick={() => useOverlayStore.getState().set({ skippedVersion: state.version! })}>Skip this version</button>
          <button type="button" className="ghost-btn" onClick={put}>Later</button>
          {state.canInstall
            ? <button type="button" className="ovl-chip active" autoFocus onClick={() => void window.scNav.installUpdate()}>Update now</button>
            : <button type="button" className="ovl-chip active" autoFocus onClick={() => { void window.scNav.openReleases(); put() }}>Open download page</button>}
        </footer>
      )}
    </dialog>
  )
}

/** The same check under Settings → Overlay. */
export function UpdateStatus() {
  const state = useUpdate((s) => s.state)
  const set = useOverlayStore((s) => s.set)
  const text = !state || state.status === 'idle' ? '' : state.status === 'checking' ? 'Checking…'
    : state.status === 'current' ? 'You have the latest version.'
    : state.status === 'error' ? state.message
    : `Version ${state.version} is available.`
  return (
    <div className="ovl-row">
      <span role="status">{state && `Version ${state.current}. `}{text}</span>
      <button type="button" className="ovl-chip" disabled={state?.status === 'checking' || state?.status === 'downloading'}
        onClick={() => { set({ skippedVersion: '' }); useUpdate.setState({ later: false }); void window.scNav?.checkUpdate?.() }}>Check now</button>
    </div>
  )
}
