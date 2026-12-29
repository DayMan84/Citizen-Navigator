import { inDetailRange } from './detailRange'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useRef, useState } from 'react'
import { Group, Ray, Sphere, Vector3 } from 'three'
import { getBody, type MapPlace } from '@/data/stanton'
import { globalToLocalKm } from '@/nav/frames'
import type { SurfacePick } from '@/store/mapToolsStore'
import { editMarker, freshness, useMarkers, weatherAge, type Pin } from '@/store/markerStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { PinIcon } from '@/components/PersonalMarkers'
import { SelectionRing } from './selectionRing'
import { displayPos, projectPlace } from './localView'

/**
 * Ground point under a ray, in the body's own frame at time `at`.
 * Uses the drawn globe, not the larger click target used at low zoom. `hit` replaces the
 * globe for bodies with another shape. `pixel` is the size of a pixel per unit of distance.
 */
export function surfacePick(
  body: MapPlace, center: Vector3, radius: number, ray: Ray, at: number, pixel: number, hit?: Vector3 | null,
): SurfacePick | undefined {
  if (!body.radiusKm || !['planet','moon'].includes(body.kind)) return
  const point = hit === undefined ? ray.intersectSphere(new Sphere(center,radius),new Vector3()) : hit
  if (!point) return
  const offset = point.clone().sub(center)
  const kmPerUnit = body.radiusKm / radius
  // Near the edge of the globe a pixel is stretched over far more ground.
  const slant = Math.max(Math.abs(offset.clone().normalize().dot(ray.direction)), 0.05)
  const accuracyM = point.distanceTo(ray.origin) * pixel * kmPerUnit * 1000 / slant
  const {x,y,z} = hit ? offset.multiplyScalar(kmPerUnit*1000) : offset.setLength(body.radiusKm*1000)
  const global = [body.position[0]+x,body.position[1]-z,body.position[2]+y] as MapPlace['position']
  return { bodyId: body.id, localKm: globalToLocalKm(global,body,at), at, accuracyM }
}

function PinLabel({pin}:{pin:Pin;}) {
  const selected = useNavStore(s=>s.selectedBodyId===pin.id)
  const [hovered,setHovered] = useState(false)
  const [age,setAge] = useState(()=>weatherAge(pin))
  const group = useRef<Group>(null)
  const tag = useRef<HTMLButtonElement>(null)
  const normal = useRef(new Vector3())
  const eye = useRef(new Vector3())
  useFrame(({camera,controls})=>{
    if (!group.current || !tag.current) return
    const pos = projectPlace(pin)
    group.current.position.set(...pos)
    const body = pin.containerId && getBody(pin.containerId)
    let hidden = !selected && !inDetailRange(group.current.position,camera,controls,false)
    if (body && !hidden) {
      const center = displayPos(body)
      normal.current.set(...pos).sub(eye.current.set(...center))
      eye.current.copy(camera.position).sub(group.current.position)
      hidden = normal.current.dot(eye.current) < 0
    }
    const fresh = freshness(pin)
    const seen = weatherAge(pin)
    if (seen !== age) setAge(seen)
    tag.current.style.visibility = hidden || (!fresh && !selected) ? 'hidden' : 'visible'
    tag.current.style.opacity = String(0.35+0.65*fresh)
  })
  return <group ref={group} position={projectPlace(pin)}>
    {(selected || hovered) && <SelectionRing selected={selected} minPx={13}/>}
    <Html zIndexRange={[9,2]} style={{pointerEvents:'none'}}>
      <button className="pin-tag" data-place={pin.id} aria-label={pin.name} data-selected={selected} ref={tag} style={{color:pin.color}} title={[pin.name,age,pin.note,'Edit or route to marker'].filter(Boolean).join('\n')}
        onPointerEnter={()=>setHovered(true)} onPointerLeave={()=>setHovered(false)}
        onPointerDown={e=>e.stopPropagation()}
        onClick={e=>{e.stopPropagation();editMarker(pin)}}
        onContextMenu={e=>{e.preventDefault();e.stopPropagation();editMarker(pin)}}>
        <PinIcon icon={pin.icon}/><span>{pin.name}{age && ' · '+age}</span>
      </button>
    </Html>
  </group>
}

export function PersonalPins() {
  const pins = useMarkers(s=>s.pins)
  const system = useSystemStore(s=>s.systemId)
  return <>{pins.filter(p=>p.visible && p.system===system)
    .map(p=><PinLabel key={p.id} pin={p}/>)}</>
}
