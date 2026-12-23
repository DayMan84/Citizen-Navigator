import { useNavStore } from '@/store/navStore'
import { togglePinned, useWindowStore } from '@/store/windowStore'
import { useSystemStore } from '@/store/systemStore'
import { systemName } from '@/data/systems'

export function TitleBar() {
  const pinned = useWindowStore((s) => s.pinned)
  const maximized = useWindowStore((s) => s.maximized)
  const fullscreen = useWindowStore((s) => s.fullscreen)
  const interactive = useNavStore((s) => s.interactive)
  const focusRequest = useNavStore((s) => s.focusRequest)
  const clearFocus = useNavStore((s) => s.clearFocus)
  const setInteractive = useNavStore((s) => s.setInteractive)
  const systemId = useSystemStore((s) => s.systemId)
  const galaxyOpen = useSystemStore((s) => s.galaxyOpen)
  const setGalaxyOpen = useSystemStore((s) => s.setGalaxyOpen)

  const scale = focusRequest ? 'obj' : 'sys'

  return (
    <header className="ark-top">
      <div className="ark-top-drag" aria-hidden title="Drag to move window" />
      <div className="ark-top-left">
        <button
          type="button"
          className="ark-scale-btn back"
          disabled={!focusRequest}
          onClick={() => clearFocus()}
        >
          &lt; BACK
        </button>
        <button
          type="button"
          className={`ark-scale-btn ${galaxyOpen ? 'active' : ''}`}
          title="Galaxy view · switch system"
          onClick={() => setGalaxyOpen(!galaxyOpen)}
        >
          GLX
        </button>
        <button
          type="button"
          className={`ark-scale-btn ${scale === 'sys' && !galaxyOpen ? 'active' : ''}`}
          onClick={() => {
            setGalaxyOpen(false)
            clearFocus()
          }}
        >
          SYS
        </button>
        <button
          type="button"
          className={`ark-scale-btn ${scale === 'obj' ? 'active' : ''}`}
          disabled={!focusRequest}
        >
          OBJ
        </button>
      </div>

      <div className="ark-top-center">
        <span className="ark-hex" aria-hidden />
        <button
          type="button"
          className="ark-system-title"
          title="Galaxy view · switch system"
          onClick={() => setGalaxyOpen(!galaxyOpen)}
        >
          {systemName(systemId).toUpperCase()}
        </button>
        <span className="ark-hex" aria-hidden />
      </div>

      <div className="ark-top-right titlebar-actions">
        <button
          type="button"
          className={`ark-mode ${interactive ? 'on' : 'off'}`}
          title="Game mode: shrink to a flight card over the game. Clicks go to the game."
          onClick={() => {
            const next = !interactive
            setInteractive(next)
            void window.scNav?.setInteractive?.(next)
          }}
        >
          GAME MODE
        </button>
        <button
          type="button"
          className={`icon-btn pin-btn ${pinned ? 'on' : ''}`}
          title={pinned ? 'Unpin (normal window stacking) · Ctrl+Shift+T' : 'Pin always on top · Ctrl+Shift+T'}
          onClick={() => togglePinned()}
        >
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path
              d="M6 1.5h4l-.6 4.2 2.6 2.3v1.2H8.6V15h-1.2V9.2H4V8l2.6-2.3z"
              fill={pinned ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Minimize"
          onClick={() => void window.scNav?.minimize()}
        >
          ─
        </button>
        <button
          type="button"
          className={`icon-btn ${maximized ? 'on' : ''}`}
          title={maximized ? 'Restore window' : 'Expand to fill screen'}
          onClick={() =>
            void window.scNav?.maximizeToggle?.().then((s) => s && useWindowStore.getState().apply(s))
          }
        >
          {maximized ? '❐' : '□'}
        </button>
        <button
          type="button"
          className={`icon-btn ${fullscreen ? 'on' : ''}`}
          title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          onClick={() =>
            void window.scNav?.fullscreenToggle?.().then((s) => s && useWindowStore.getState().apply(s))
          }
        >
          ⛶
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Close"
          onClick={() => void window.scNav?.close()}
        >
          ×
        </button>
      </div>
    </header>
  )
}
