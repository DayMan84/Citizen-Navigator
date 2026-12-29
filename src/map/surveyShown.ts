import { setSurveyLook, type surveyUniforms, type SurveyLayers } from '@/map/surveyLook'
import { useSurvey, weight } from '@/store/surveyStore'

export { surveyUniforms } from '@/map/surveyLook'
/** Shows a layer the way the player has set the layer controls. */
export function setSurvey(u: ReturnType<typeof surveyUniforms>, layer: SurveyLayers | null) {
  const { controls: { biome, height }, bumps } = useSurvey.getState()
  setSurveyLook(u, layer, weight(biome), weight(height), bumps)
}
