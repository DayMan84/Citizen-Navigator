import * as THREE from 'three'
import type { SurveyRaster } from '@/nav/survey'
import { tonesOf } from '@/map/groundMaterials'

/** What SURVEY_GLSL needs. Like the shaders, this has to work in a worker too. */

/** Uniforms of the sharp square (see surveyDetail.ts). Shared by reference with the materials that show the survey. */
export const detailUniforms = () => ({
  uFinePaint: { value: null as THREE.Texture | null }, uFineKinds: { value: null as THREE.Texture | null }, uFineShift: { value: null as THREE.Texture | null }, uFineHeights: { value: null as THREE.Texture | null }, uFineThings: { value: null as THREE.Texture | null },
  /** Half width of the square in radii (0 for none), and the metres one of its cells covers. */
  uFine: { value: new THREE.Vector2() },
})
export type DetailUniforms = ReturnType<typeof detailUniforms>

/** Stands in where there is no survey. */
const NO_PAINT = new THREE.DataTexture(new Uint8Array(4), 1, 1)
NO_PAINT.needsUpdate = true
/** The colours of a world do not change. */
const tones = new Map<string, number[]>()
function tonesFor(body = '') {
  if (!tones.has(body)) tones.set(body, tonesOf(body))
  return tones.get(body)!
}
export const surveyUniforms = () => ({ uTones: { value: tonesFor() }, uHeightAlpha: { value: 1 }, uBiomeAlpha: { value: 1 }, uBumps: { value: 0 }, uPaint: { value: NO_PAINT as THREE.Texture }, uKinds: { value: NO_PAINT as THREE.Texture }, uShift: { value: NO_PAINT as THREE.Texture }, uHeights: { value: NO_PAINT as THREE.Texture }, uCell: { value: 0 }, ...detailUniforms() })
export type SurveyLayers = { raster: SurveyRaster; paint: THREE.Texture; kinds: THREE.Texture; shift: THREE.Texture; relief: THREE.Texture; /** Which world it is of, for its colours. */ body?: string }
export function setSurveyLook(u: ReturnType<typeof surveyUniforms>, layer: SurveyLayers | null, biome: number, height: number, bumps: boolean) {
  u.uHeightAlpha.value = height
  u.uBiomeAlpha.value = biome
  u.uBumps.value = bumps ? 1 : 0
  u.uTones.value = tonesFor(layer?.body)
  u.uPaint.value = layer?.paint ?? NO_PAINT
  u.uKinds.value = layer?.kinds ?? NO_PAINT
  u.uShift.value = layer?.shift ?? NO_PAINT
  u.uHeights.value = layer?.relief ?? NO_PAINT
  u.uCell.value = layer ? layer.raster.cellKm * 1000 : 0
}
