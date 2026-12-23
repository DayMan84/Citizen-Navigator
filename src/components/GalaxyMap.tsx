import { useEffect, useState } from 'react'
import { GALAXY_LANES, GALAXY_NODES, isSystemId, type GalaxyNode } from '@/data/systems'
import { useSystemStore } from '@/store/systemStore'

const VIEW = { x: -470, y: -190, w: 700, h: 400 }

function nodeById(id: string) {
  return GALAXY_NODES.find((n) => n.id === id)
}

/** GLX scale: jump-lane chart of the systems around Stanton; pick one to load its map. */
export function GalaxyMap() {
  const open = useSystemStore((s) => s.galaxyOpen)
  const systemId = useSystemStore((s) => s.systemId)
  const setSystem = useSystemStore((s) => s.setSystem)
  const setGalaxyOpen = useSystemStore((s) => s.setGalaxyOpen)
  const [hover, setHover] = useState<GalaxyNode | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGalaxyOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setGalaxyOpen])

  if (!open) return null
  const focus = hover ?? nodeById(systemId) ?? GALAXY_NODES[0]

  return (
    <div className="galaxy-overlay" onClick={() => setGalaxyOpen(false)}>
      <div className="galaxy-frame" onClick={(e) => e.stopPropagation()}>
        <div className="galaxy-head">
          <span className="galaxy-title">GALAXY</span>
          <span className="galaxy-sub">Jump network · select a system to load its map</span>
          <button type="button" className="icon-btn" title="Close · Esc" onClick={() => setGalaxyOpen(false)}>
            ×
          </button>
        </div>
        <svg className="galaxy-svg" viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}>
          <defs>
            <pattern id="glx-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M40 0H0V40" fill="none" stroke="rgba(61,214,255,0.07)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect x={VIEW.x} y={VIEW.y} width={VIEW.w} height={VIEW.h} fill="url(#glx-grid)" />

          {GALAXY_LANES.map(([a, b]) => {
            const na = nodeById(a)
            const nb = nodeById(b)
            if (!na || !nb) return null
            const live = na.playable && nb.playable
            const active = live && (a === systemId || b === systemId)
            return (
              <line
                key={`${a}-${b}`}
                x1={na.x}
                y1={na.y}
                x2={nb.x}
                y2={nb.y}
                className={`galaxy-lane ${live ? 'live' : 'dim'} ${active ? 'active' : ''}`}
              />
            )
          })}

          {GALAXY_NODES.map((n) => {
            const current = n.id === systemId
            return (
              <g
                key={n.id}
                className={`galaxy-node ${n.playable ? 'playable' : 'locked'} ${current ? 'current' : ''}`}
                transform={`translate(${n.x} ${n.y})`}
                onMouseEnter={() => setHover(n)}
                onMouseLeave={() => setHover(null)}
                onClick={() => {
                  if (n.playable && isSystemId(n.id)) setSystem(n.id)
                }}
              >
                <circle r={n.playable ? 26 : 16} fill={n.color} opacity={0.12} />
                <circle r={n.playable ? 13 : 8} fill={n.color} opacity={0.22} />
                <circle r={n.playable ? 7 : 4.5} fill={n.color} />
                {current && <circle r={15} className="galaxy-current-ring" />}
                {n.playable && <circle r={22} className="galaxy-hit" />}
                <text y={n.playable ? 34 : 26} className="galaxy-label">
                  {n.name.toUpperCase()}
                </text>
              </g>
            )
          })}
        </svg>

        <div className="galaxy-card">
          <div className="galaxy-card-name" style={{ color: focus.color }}>
            {focus.name.toUpperCase()}
          </div>
          <div className="galaxy-card-line">{focus.tagline}</div>
          {focus.faction && <div className="galaxy-card-line dim">{focus.faction}</div>}
          {focus.playable ? (
            focus.id === systemId ? (
              <div className="galaxy-card-state">CURRENT SYSTEM</div>
            ) : (
              <button
                type="button"
                className="galaxy-card-go"
                onClick={() => isSystemId(focus.id) && setSystem(focus.id)}
              >
                LOAD {focus.name.toUpperCase()} MAP
              </button>
            )
          ) : (
            <div className="galaxy-card-state dim">NO MAP DATA</div>
          )}
        </div>
      </div>
    </div>
  )
}
