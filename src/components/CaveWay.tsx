import { useMemo, useState } from 'react'
import { LOOKS } from '@/components/CaveView'
import { HAZARDS, LINK_KINDS, diagram, nodeOf, turnWord, wayBack, type CaveMap, type Solved } from '@/nav/cave'
import { choose, crumb, crumbKey, edit, standAt, useCaves, walk } from '@/store/caveStore'

const ROW = 26, COLUMN = 18, LEFT = 14
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

/** Breadcrumbs, the way back from the one the player is at, and every recorded branch. */
export function CaveWay({ map, solved }: { map: CaveMap; solved: Solved }) {
  const walking = useCaves((s) => s.walkId === map.id)
  const chosen = useCaves((s) => s.chosen)
  const [goal, setGoal] = useState('')
  const [open, setOpen] = useState(true)
  const rows = useMemo(() => diagram(map), [map])
  const ends = map.nodes.filter((n) => n.kind === 'entrance' || n.kind === 'exit')
  const here = nodeOf(map, map.here)
  const way = useMemo(() => (map.here ? wayBack(map, map.here, ends.some((n) => n.id === goal) ? goal : undefined) : null), [map, goal]) // eslint-disable-line react-hooks/exhaustive-deps
  const index = new Map(rows.map((r, i) => [r.id, i]))
  const wide = LEFT * 2 + Math.max(0, ...rows.map((r) => r.column)) * COLUMN
  const name = (id: string) => nodeOf(map, id)?.name || 'this point'
  if (!open) return <button type="button" className="cave-way-tab" onClick={() => setOpen(true)}>Way back</button>
  return (
    <aside className="survey-panel cave-way" aria-label="Breadcrumbs and way back">
      <header className="survey-row"><strong>Way back</strong><button type="button" onClick={() => setOpen(false)}>Hide</button></header>
      {walking ? (
        <>
          <button type="button" className="survey-main" onClick={crumb}>{map.nodes.length ? 'Drop breadcrumb' : 'Start at the entrance'}</button>
          <div className="survey-row">
            <button type="button" disabled={!way?.steps.length} onClick={() => crumbKey('back')}>Back one</button>
            <button type="button" onClick={() => walk(null)}>Stop</button>
          </div>
          <small>In the game: <b>Ctrl+Alt+B</b> drops one, <b>Ctrl+Alt+V</b> says you went back one. Use /showlocation up to 10 seconds before a drop to confirm its position.</small>
        </>
      ) : (
        <>
          <button type="button" className="survey-main" onClick={() => walk(map.id)}>Walk this cave</button>
          <small>Then drop breadcrumbs as you go, by button or with Ctrl+Alt+B in the game.</small>
        </>
      )}

      {here && (
        <section>
          <span>You are at <b>{name(here.id)}</b></span>
          {ends.length > 1 && (
            <label>Lead me to<select value={goal} onChange={(e) => setGoal(e.target.value)}><option value="">The nearest way out</option>{ends.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label>
          )}
          {!way && <p role="alert">None of the ways you recorded lead out from here. A one-way drop may be in between.</p>}
          {way && way.steps.length === 0 && <p>This is the way out.</p>}
          {way && way.steps.length > 0 && (
            <>
              <small>{way.steps.length} steps{way.metres > 0 && `, ${Math.round(way.metres)} m measured`}{way.unmeasured > 0 && `, ${way.unmeasured} not measured`}</small>
              <ol className="cave-steps">
                {way.steps.map((s, i) => {
                  const turn = i ? turnWord(way.steps[i - 1].bearing, s.bearing) : ''
                  const dangers = [...new Set([...s.link.hazards, ...(nodeOf(map, s.to)?.hazards ?? [])])]
                  return (
                    <li key={s.link.id}>
                      <button type="button" onClick={() => choose({ type: 'node', id: s.to })}>
                        {turn && `${turn[0].toUpperCase()}${turn.slice(1)}, to `}{!turn && 'To '}<b>{name(s.to)}</b>
                        <small>{[
                          s.link.kind !== 'passage' && LINK_KINDS[s.link.kind].toLowerCase(),
                          s.distance ? `${Math.round(s.distance)} m` : 'not measured',
                          s.bearing != null && (map.compass ? `${Math.round(s.bearing)}° ${COMPASS[Math.round(s.bearing / 45) % 8]}` : ''),
                          Math.abs(s.rise) >= 1 && `${s.rise > 0 ? 'up' : 'down'} ${Math.round(Math.abs(s.rise))} m`,
                        ].filter(Boolean).join(' · ')}</small>
                        {dangers.length > 0 && <small className="cave-danger">⚠ {dangers.map((h) => HAZARDS[h]).join(', ')}</small>}
                      </button>
                    </li>
                  )
                })}
              </ol>
            </>
          )}
        </section>
      )}

      {rows.length > 0 && (
        <section>
          <strong>Route diagram</strong>
          <small>Shows what leads where, not true distances. The way out is green.</small>
          <div className="cave-diagram">
            <svg width={wide} height={rows.length * ROW} aria-hidden>
              {rows.map((r, i) => {
                if (!r.parent) return null
                const up = index.get(r.parent)!, x = LEFT + rows[up].column * COLUMN, to = LEFT + r.column * COLUMN, y = i * ROW + ROW / 2
                const on = r.way && rows[up].way
                return <path key={r.id} d={`M${x} ${up * ROW + ROW / 2}V${y - (to === x ? 0 : 6)}${to === x ? '' : `Q${x} ${y} ${x + 6} ${y}H${to}`}`} fill="none" stroke={on ? '#7dffb0' : '#5a7f95'} strokeWidth={on ? 3 : 2} strokeDasharray={r.link?.distance ? undefined : '4 3'} />
              })}
              {rows.map((r, i) => {
                const x = LEFT + r.column * COLUMN, y = i * ROW + ROW / 2, sure = solved.sure.get(r.id)!, { color } = LOOKS[sure]
                return sure === 'confirmed'
                  ? <path key={r.id} d={`M${x} ${y - 7}l7 7-7 7-7-7Z`} fill={color} stroke="#04121e" />
                  : <circle key={r.id} cx={x} cy={y} r={5} fill={sure === 'measured' ? color : '#07131d'} stroke={color} strokeWidth={2} />
              })}
            </svg>
            <ul>
              {rows.map((r) => (
                <li key={r.id} style={{ height: ROW }}>
                  <button type="button" aria-pressed={chosen?.type === 'node' && chosen.id === r.id} onClick={() => { const n = nodeOf(map, r.id)!; useCaves.setState({ level: n.level }); choose({ type: 'node', id: r.id }) }}>
                    {nodeOf(map, r.id)?.hazards.length ? '⚠ ' : ''}{name(r.id)}{map.here === r.id && <b> · you</b>}{r.joins.length > 0 && <small> also to {r.joins.map(name).join(', ')}</small>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {chosen?.type === 'node' && chosen.id !== map.here && nodeOf(map, chosen.id) && <button type="button" onClick={() => standAt(chosen.id)}>I am at {name(chosen.id)}</button>}
          {map.here && <button type="button" onClick={() => edit((m) => ({ ...m, here: null }))}>I am not in here now</button>}
        </section>
      )}
    </aside>
  )
}
