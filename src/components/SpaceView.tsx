import { useEffect, useMemo, useRef, useState } from 'react'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { DISC } from '@/nav/globeView'
import { STARS, skyPoint, type Course, type SpaceNav } from '@/nav/spaceNav'

type Vec3 = [number, number, number]

const BLUE = '#12a5f4'
const GREEN = '#27e03a'
const AMBER = '#ffb02e'
/** Room at the rim for the arrow. */
const RIM = DISC.r - 14
/** With no course yet, the stars still need a direction to be seen from. */
const RESTING: Pick<Course, 'right' | 'up' | 'forward'> = { right: [1, 0, 0], forward: [0, 1, 0], up: [0, 0, 1] }

function turnOf({ right, up, forward }: Pick<Course, 'right' | 'up' | 'forward'>) {
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
    new Vector3(...right), new Vector3(...up), new Vector3(...forward).negate()))
}

function viewOf(q: Quaternion) {
  const axis = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(q).toArray() as Vec3
  return { right: axis(1, 0, 0), up: axis(0, 1, 0), forward: axis(0, 0, -1) }
}

/** Glides to each new course instead of jumping with the readings. */
function useSmoothView(facing: Pick<Course, 'right' | 'up' | 'forward'> | null, motion: boolean) {
  const goal = useMemo(() => turnOf(facing ?? RESTING), [facing])
  const shown = useRef(goal)
  const [view, setView] = useState(() => viewOf(goal))
  useEffect(() => {
    if (!motion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shown.current = goal
      return setView(viewOf(goal))
    }
    let last = performance.now()
    let id = requestAnimationFrame(function step(now) {
      if (now - last < 30) { id = requestAnimationFrame(step); return }
      const near = shown.current.angleTo(goal) < 0.0005
      shown.current = near ? goal : shown.current.clone().slerp(goal, 1 - Math.exp(-(now - last) / 180))
      last = now
      setView(viewOf(shown.current))
      if (!near) id = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(id)
  }, [goal, motion])
  return view
}

type Note = { text: string; size: number; fill: string }
const GREY = '#a9b7c3'
const NOTE_GAP = 16

/** Lines of text in the round view, each made small enough for the width of the circle there. */
function Notes({ notes, y }: { notes: Note[]; y: number }) {
  return notes.map(({ text, size, fill }, i) => {
    const base = y + i * NOTE_GAP
    const edge = Math.max(Math.abs(base - DISC.y), Math.abs(base - 12 - DISC.y))
    const width = 2 * Math.sqrt((DISC.r - 6) ** 2 - edge ** 2)
    return <text key={i} x={DISC.x} y={base} fontSize={Math.min(size, width / (text.length * 0.64))} fill={fill}>{text}</text>
  })
}

const AGO = { fixes: 'COURSE FROM', jump: 'LEFT THE JUMP', aligned: 'LINED UP', climb: 'COURSE FROM' }

/** Worlds in the sky, as symbols and not to scale. A hollow one is too far to see without its marker. */
function Sights({ nav, view, x, y }: { nav: SpaceNav; view: Pick<Course, 'right' | 'up' | 'forward'>; x: number; y: number }) {
  const { finder } = nav
  const pair = finder ? [finder.left, finder.right] : []
  const others = nav.sights.filter((s) => s.visible && !pair.some((p) => p.id === s.id)).sort((a, b) => b.sizeDeg - a.sizeDeg)
  const drawn: { x: number; y: number }[] = [{ x, y }]
  return [...pair, ...others].flatMap((s, i) => {
    const p = skyPoint(s.toward, view)
    const at = { x: DISC.x + p.x * RIM, y: DISC.y + p.y * RIM }
    const crowded = drawn.some((d) => Math.abs(d.x - at.x) < 60 && Math.abs(d.y - at.y) < 34)
    if (p.behind || drawn.length > 5 || (crowded && i >= pair.length)) return []
    drawn.push(at)
    const r = Math.min(26, 5 + s.sizeDeg)
    const name = s.name.toUpperCase()
    const labelY = at.y + r + 13 > DISC.y + DISC.r - 14 ? at.y - r - 5 : at.y + r + 13
    const room = Math.max(0, Math.sqrt(Math.max(0, (DISC.r - 6) ** 2 - (labelY - 4 - DISC.y) ** 2)) - name.length * 3.8)
    return [
      <g key={s.id} className="card-space-sight">
        <circle cx={at.x} cy={at.y} r={r} fill={s.visible ? s.color : 'none'} fillOpacity={0.85} stroke={s.visible ? '#fff' : s.color} strokeOpacity={0.6} strokeWidth={1.4} />
        <text x={Math.max(DISC.x - room, Math.min(DISC.x + room, at.x))} y={labelY} textAnchor="middle" fontSize={11.5} fontWeight={600} fill="#dbe4ec"
          stroke="#000" strokeWidth={3} paintOrder="stroke" strokeLinejoin="round">{name}</text>
      </g>,
    ]
  })
}

/**
 * The sky ahead of the ship. The middle is where it is going, so flying the waypoint to the middle leads there.
 * While that is unknown, the waypoint is in the middle instead, between two worlds to find it by.
 */
export function SpaceView({ nav, now, motion }: { nav: SpaceNav; now: number; motion: boolean }) {
  const { course, finder } = nav
  const view = useSmoothView(course ?? finder?.view ?? null, motion)
  const stars = useMemo(() => {
    const paths = ['', '']
    for (const star of STARS) {
      const p = skyPoint(star.at, view)
      if (!p.behind) paths[Number(star.bright)] += `M${(DISC.x + p.x * DISC.r).toFixed(1)} ${(DISC.y + p.y * DISC.r).toFixed(1)}h0`
    }
    return paths
  }, [view])

  const point = skyPoint(nav.toward, view)
  const x = DISC.x + point.x * RIM
  const y = DISC.y + point.y * RIM
  const label = nav.name.length > 22 ? nav.name.slice(0, 21) + '…' : nav.name
  const half = label.length * 4.6
  // The name sits over the marker, or under it near the top, and always inside the circle.
  const labelY = y > DISC.y - 95 ? y - 33 : y + 45
  const room = Math.max(0, Math.sqrt(Math.max(0, (DISC.r - 8) ** 2 - (Math.abs(labelY - 5 - DISC.y) + 9) ** 2)) - half)
  const labelX = Math.max(DISC.x - room, Math.min(DISC.x + room, x))
  const colour = nav.onCourse ? GREEN : BLUE
  const age = course && course.source !== 'live' && !course.held ? Math.max(0, Math.round((now - course.at) / 1000)) : null
  const way: Note[] = nav.jump.map((text) => ({ text, size: 13, fill: '#ffd479' }))
  if (nav.blocker) way.push({ text: `${nav.blocker.toUpperCase()} IS IN THE WAY`, size: 13, fill: AMBER })
  else if (nav.via) way.push({ text: `ON THE WAY TO ${(nav.via.length > 18 ? nav.via.slice(0, 17) + '…' : nav.via).toUpperCase()}`, size: 12, fill: GREY })
  const state: Note[] = []
  if (nav.off != null) state.push({ text: nav.onCourse ? 'ON COURSE' : point.behind ? 'BEHIND YOU' : `${Math.round(nav.off)}° OFF COURSE`, size: 15, fill: nav.onCourse ? GREEN : '#fff' })
  if (course?.held) state.push({ text: 'FOR AS LONG AS YOU FLY STRAIGHT', size: 11.5, fill: GREY })
  if (course?.level) state.push({ text: 'LEFT AND RIGHT ONLY UNTIL YOU MOVE', size: 11.5, fill: GREY })
  if (course?.rough) state.push({ text: 'DECOUPLED, ROUGH COURSE', size: 11.5, fill: AMBER })
  if (age != null && course && course.source !== 'live') state.push({ text: `${AGO[course.source]} ${age} s AGO`, size: 11.5, fill: age > 30 ? AMBER : GREY }, { text: 'NOT FOLLOWING YOUR TURNS', size: 11.5, fill: GREY })
  const notes = [...way, ...state]
  // The notes keep out of the marker's way.
  const noteY = point.y > 0.25 ? DISC.y - 112 : DISC.y + 128 - (notes.length - 1) * NOTE_GAP

  return (
    <g className="card-space" clipPath="url(#disc)">
      <circle cx={DISC.x} cy={DISC.y} r={DISC.r} fill="#000" />
      <path d={stars[0]} stroke="#c9d6e4" strokeOpacity={0.65} strokeWidth={1.4} strokeLinecap="round" />
      <path d={stars[1]} stroke="#fff" strokeWidth={2.3} strokeLinecap="round" />
      {(course || finder) && <Sights nav={nav} view={view} x={x} y={y} />}
      {nav.near != null ? (
        <g textAnchor="middle" stroke="#000" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
          <text x={DISC.x} y={DISC.y - 26} fontSize={18} fontWeight={600} fill={BLUE}>{label}</text>
          <text x={DISC.x} y={DISC.y + 2} fontSize={16} fontWeight={600} letterSpacing={0.8} fill="#dbe4ec">WITHIN {Math.ceil(nav.near / 1000)} KM</text>
          <text x={DISC.x} y={DISC.y + 24} fontSize={13} fill="#a9b7c3">Look for its marker in the game.</text>
          <text x={DISC.x} y={DISC.y + 41} fontSize={13} fill="#a9b7c3">/showlocation gives the direction</text>
        </g>
      ) : course ? (
        <>
          {/* Dashed when the course is only as fresh as the last reading. */}
          <g className="card-space-aim" fill="none" stroke={nav.onCourse ? GREEN : '#dfe6ec'} strokeOpacity={nav.onCourse ? 1 : 0.6} strokeWidth={1.6}>
            <circle cx={DISC.x} cy={DISC.y} r={30} strokeDasharray={age == null ? undefined : '5 4.42'} />
            <path d={`M${DISC.x - 4} ${DISC.y}h8M${DISC.x} ${DISC.y - 4}v8`} />
          </g>
          {point.behind ? (
            <path className="card-space-marker" d="M0 -13L11 9L0 4L-11 9Z" fill={BLUE} stroke="#00131f" strokeWidth={2}
              transform={`translate(${x} ${y}) rotate(${(Math.atan2(point.y, point.x) * 180) / Math.PI + 90})`} />
          ) : (
            <path className="card-space-marker" d="M0 -21L21 0L0 21L-21 0Z" fill="none" stroke={colour} strokeWidth={4.5} strokeLinejoin="miter" strokeDasharray={age == null ? undefined : '6 5'}
              transform={`translate(${x} ${y})`} />
          )}
          <text className="card-space-name" x={labelX} y={labelY} textAnchor="middle" fontSize={16} fontWeight={600} fill={colour}
            stroke="#000" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">{label}</text>
        </>
      ) : finder ? (
        <>
          <path className="card-space-marker" d="M0 -21L21 0L0 21L-21 0Z" fill="none" stroke={BLUE} strokeWidth={4.5} strokeDasharray="6 5" transform={`translate(${x} ${y})`} />
          <text className="card-space-name" x={DISC.x} y={y - 29} textAnchor="middle" fontSize={16} fontWeight={600} fill={BLUE}
            stroke="#000" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">{label}</text>
        </>
      ) : (
        <g textAnchor="middle" stroke="#000" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
          <text x={DISC.x} y={DISC.y - 26} fontSize={18} fontWeight={600} fill={BLUE}>{label}</text>
          <text x={DISC.x} y={DISC.y + 2} fontSize={16} fontWeight={600} letterSpacing={0.8} fill="#dbe4ec">FLY STRAIGHT AHEAD</text>
          <text x={DISC.x} y={DISC.y + 24} fontSize={13} fill="#a9b7c3">Two /showlocation readings on</text>
          <text x={DISC.x} y={DISC.y + 41} fontSize={13} fill="#a9b7c3">one line show where you are going</text>
        </g>
      )}
      <g textAnchor="middle" fontWeight={600} stroke="#000" strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
        {course ? <Notes notes={notes} y={noteY} /> : (
          <>
            <Notes notes={way} y={DISC.y - 112} />
            {finder && <Notes y={DISC.y + 92} notes={[
              { text: 'NO HEADING FROM THE GAME. TURN TO SEE THIS', size: 11.5, fill: AMBER },
              { text: finder.text[0], size: 13, fill: '#fff' },
              { text: finder.text[1], size: 13, fill: '#fff' },
            ]} />}
          </>
        )}
      </g>
    </g>
  )
}
