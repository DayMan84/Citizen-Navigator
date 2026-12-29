import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { Group, Vector3 } from 'three'
import { GuideIcon } from '@/components/GuideIcon'
import { getBody } from '@/data/stanton'
import { markOf, openGuide, useGuide, type Mark } from '@/store/guideStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { inDetailRange } from './detailRange'
import { displayPos, projectPlace } from './localView'
import '@/components/markers.css'

const normal = new Vector3(), eye = new Vector3()

function Pin({ mark }: { mark: Mark }) {
  const selected = useNavStore((s) => s.selectedBodyId === mark.id)
  const group = useRef<Group>(null)
  const tag = useRef<HTMLButtonElement>(null)
  useFrame(({ camera, controls }) => {
    if (!group.current || !tag.current) return
    const pos = projectPlace(mark)
    group.current.position.set(...pos)
    let hidden = !selected && !inDetailRange(group.current.position, camera, controls, false)
    const body = mark.containerId && getBody(mark.containerId)
    // The far side of the globe.
    if (body && !hidden) hidden = normal.set(...pos).sub(eye.set(...displayPos(body))).dot(eye.copy(camera.position).sub(group.current.position)) < 0
    tag.current.style.visibility = hidden ? 'hidden' : 'visible'
  })
  const open = () => { useNavStore.getState().setSelectedBodyId(mark.id); openGuide({ page: 'entry', id: mark.entry }) }
  return (
    <group ref={group} position={projectPlace(mark)}>
      <Html zIndexRange={[9, 2]} style={{ pointerEvents: 'none' }}>
        <button ref={tag} type="button" className="pin-tag" data-place={mark.id} data-selected={selected} aria-label={`Field guide: ${mark.name}`} title={`${mark.name}\nOpen in your field guide`} style={{ color: mark.color }}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); open() }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); open() }}>
          <GuideIcon category={mark.category} size={20} /><span>{mark.name}</span>
        </button>
      </Html>
    </group>
  )
}

/** Where the entries of the field guide are. They show in the fog too, because the player has been there. */
export function GuidePins() {
  const entries = useGuide((s) => s.entries)
  const pins = useGuide((s) => s.pins)
  const system = useSystemStore((s) => s.systemId)
  const marks = useMemo(() => (pins ? entries.filter((e) => e.system === system).flatMap((e) => e.sightings.flatMap((s) => (!s.gone && markOf(e, s)) || [])) : []), [entries, pins, system])
  return <>{marks.map((m) => <Pin key={m.id} mark={m} />)}</>
}
