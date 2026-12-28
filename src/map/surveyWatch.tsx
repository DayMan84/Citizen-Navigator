import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { OrbitControls } from 'three-stdlib'
import { getBody, getRenderableBodies, type MapPlace } from '@/data/stanton'
import { displayPos, displayRadius } from '@/map/localView'
import { bodySpinRad, latLonOf } from '@/nav/frames'
import { toGlobe } from '@/nav/globeView'
import { groundKm } from '@/nav/survey'
import { useOverlayStore } from '@/store/overlayStore'
import { surveyCamera, surveyReturn, useSurvey } from '@/store/surveyStore'

/** A world has to be this large, as a share of the view's height, before it can be flattened. */
const ON = 0.3
const OFF = 0.24
const UP = new THREE.Vector3(0, 1, 0)
const _at = new THREE.Vector3()
const _seen = new THREE.Vector3()

export const canSurvey = (b: MapPlace | undefined) => Boolean(b && (b.kind === 'planet' || b.kind === 'moon') && b.shape !== 'asteroid' && b.radiusKm)

/** Tells which world is in view, and puts the camera over the same ground when the globe comes back. */
export function SurveyWatch() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const turn = useRef(0)

  useEffect(() => {
    surveyCamera.over = (id) => {
      const body = getBody(id)
      if (!body) return { lat: 0, lon: 0 }
      const v = camera.position.clone().sub(_at.set(...displayPos(body))).applyAxisAngle(UP, -bodySpinRad(body))
      return latLonOf([v.x, -v.z, v.y])
    }
  }, [camera])

  useFrame(({ controls }) => {
    const { look } = surveyReturn
    const orbit = controls as OrbitControls | null
    if (look && orbit) {
      surveyReturn.look = null
      const body = getBody(look.bodyId)
      // While following, the camera belongs to the player's position.
      if (body && !useOverlayStore.getState().followPlayer) {
        const centre = new THREE.Vector3(...displayPos(body))
        const to = toGlobe(groundKm(look, 1)).applyAxisAngle(UP, bodySpinRad(body))
        const from = camera.position.clone().sub(centre)
        const swing = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to)
        orbit.target.sub(centre).applyQuaternion(swing).add(centre)
        camera.position.copy(from.applyQuaternion(swing).add(centre))
        orbit.update()
      }
    }
    if (turn.current++ % 8) return
    const { inView } = useSurvey.getState()
    let best: string | null = null, most = 0
    for (const b of getRenderableBodies()) {
      if (!canSurvey(b)) continue
      const r = displayRadius(b)
      _at.set(...displayPos(b))
      const share = r / (Math.max(camera.position.distanceTo(_at), 1e-12) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
      if (share < (b.id === inView ? OFF : ON) || share <= most) continue
      // Up close the middle of the world can be well outside the view while its ground fills it.
      _seen.copy(_at).project(camera)
      if (share < 1.5 && (_seen.z > 1 || Math.abs(_seen.x) > 1.1 || Math.abs(_seen.y) > 1.1)) continue
      best = b.id
      most = share
    }
    if (best !== inView) useSurvey.setState({ inView: best })
  })
  return null
}
