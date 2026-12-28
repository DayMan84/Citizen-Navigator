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
function useSmoothView(course: Course | null, motion: boolean) {
  const goal = useMemo(() => turnOf(course ?? RESTING), [course])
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

/** The sky ahead of the ship. The middle is where it is going, so flying the waypoint to the middle leads there. */
export function SpaceView({ nav, now, motion }: { nav: SpaceNav; now: number; motion: boolean }) {
  const { course } = nav
  const view = useSmoothView(course, motion)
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
  // The notes keep out of the marker's way.
  const noteY = course && point.y > 0.25 ? DISC.y - 104 : DISC.y + 110
  const age = course?.source === 'fixes' ? Math.max(0, Math.round((now - course.at) / 1000)) : null

  return (
    <g className="card-space" clipPath="url(#disc)">
      <circle cx={DISC.x} cy={DISC.y} r={DISC.r} fill="#000" />
      <path d={stars[0]} stroke="#c9d6e4" strokeOpacity={0.65} strokeWidth={1.4} strokeLinecap="round" />
      <path d={stars[1]} stroke="#fff" strokeWidth={2.3} strokeLinecap="round" />
      {course ? (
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
            <path className="card-space-marker" d="M0 -21L21 0L0 21L-21 0Z" fill="none" stroke={colour} strokeWidth={4.5} strokeLinejoin="miter"
              transform={`translate(${x} ${y})`} />
          )}
          <text className="card-space-name" x={labelX} y={labelY} textAnchor="middle" fontSize={16} fontWeight={600} fill={colour}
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
        {nav.blocker
          ? <text x={DISC.x} y={noteY - 22} fontSize={13} fill={AMBER}>{nav.blocker.toUpperCase()} IS IN THE WAY</text>
          : nav.via && <text x={DISC.x} y={noteY - 22} fontSize={12} fill="#a9b7c3">ON THE WAY TO {(nav.via.length > 18 ? nav.via.slice(0, 17) + '…' : nav.via).toUpperCase()}</text>}
        {nav.off != null && (
          <text x={DISC.x} y={noteY} fontSize={15} letterSpacing={0.6} fill={nav.onCourse ? GREEN : '#fff'}>
            {nav.onCourse ? 'ON COURSE' : point.behind ? 'BEHIND YOU' : `${Math.round(nav.off)}° OFF COURSE`}
          </text>
        )}
        {course?.rough && <text x={DISC.x} y={noteY + 18} fontSize={11.5} fill={AMBER}>DECOUPLED, ROUGH COURSE</text>}
        {age != null && <text x={DISC.x} y={noteY + 18} fontSize={11.5} fill={age > 30 ? AMBER : '#a9b7c3'}>COURSE FROM {age} s AGO</text>}
      </g>
    </g>
  )
}
