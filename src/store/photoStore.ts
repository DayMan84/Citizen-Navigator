import { create } from 'zustand'
import { alignPhoto, type Checked, type Spot } from '@/nav/photoFit'
import type { LatLon } from '@/nav/survey'
import { addPhoto, dropPhoto, listPhotos, readFile, savePhoto, type Landmark, type Photo } from '@/store/photoDb'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'

export type { Landmark, Photo } from '@/store/photoDb'
export const PICTURES = 'image/png,image/jpeg,image/webp'
const MAX_BYTES = 80e6
/** The longest side that is drawn. Larger pictures are made smaller. */
const MAX_SIDE = 4096
export const MAX_LANDMARKS = 12

type State = {
  photos: Photo[]
  /** The one being worked on, and the landmark that the next click is for. Without one a click makes a new landmark. */
  openId: string | null
  active: string | null
  /** Shows the picture itself next to the map. */
  pane: boolean
  /** The pictures cover the map up to here, as a share of its width. */
  split: number
}
export const usePhotos = create<State>(() => ({ photos: [], openId: null, active: null, pane: true, split: 1 }))
const set = usePhotos.setState, get = usePhotos.getState
const hint = (text: string) => useNavStore.getState().setHint(text)

let loading: Promise<void> | null = null
/** Reads the list the first time it is needed. */
export const loadPhotos = () => (loading ??= listPhotos().then((saved) => {
  const known = new Set(get().photos.map((p) => p.id))
  set({ photos: [...saved.filter((p) => !known.has(p.id)), ...get().photos] })
}).catch(() => { loading = null; hint('Could not read your reference pictures.') }))

export const photosOn = (photos: Photo[], body: string) => photos.filter((p) => p.body === body && p.system === useSystemStore.getState().systemId)

const waiting = new Map<string, ReturnType<typeof setTimeout>>()
/** Sliders change a picture many times a second, so it is saved a moment after the last change. */
function save(id: string) {
  clearTimeout(waiting.get(id))
  waiting.set(id, setTimeout(() => {
    waiting.delete(id)
    const p = get().photos.find((q) => q.id === id)
    if (p) savePhoto(p).catch(() => hint('Could not save the reference picture.'))
  }, 400))
}
export function changePhoto(id: string, patch: Partial<Pick<Photo, 'kind' | 'fov' | 'choice' | 'landmarks' | 'shown' | 'opacity' | 'name'>>) {
  set({ photos: get().photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) })
  save(id)
}

/** Keeps a picture on this computer. Gives back what went wrong, or nothing. */
export async function importPhoto(file: File, body: string): Promise<string | undefined> {
  if (!PICTURES.split(',').includes(file.type)) return 'Choose a PNG, JPEG or WebP picture.'
  if (file.size > MAX_BYTES) return 'This picture is too large.'
  let width = 0, height = 0
  try {
    const bitmap = await createImageBitmap(file)
    ;({ width, height } = bitmap)
    bitmap.close()
  } catch { return 'This picture could not be read.' }
  if (Math.min(width, height) < 64) return 'This picture is too small.'
  const photo: Photo = {
    id: crypto.randomUUID(), at: Date.now(), system: useSystemStore.getState().systemId, body, name: file.name.replace(/\.\w+$/, '').slice(0, 80) || 'Picture', width, height,
    kind: 'shot', fov: 90, choice: 0, landmarks: [], shown: true, opacity: 0.6,
  }
  // The file is read whole here, so that it stays when the one on the disk is moved or deleted.
  try { await addPhoto(photo, new Blob([await file.arrayBuffer()], { type: file.type })) } catch { return 'Could not keep this picture. The disk may be full.' }
  set({ photos: [...get().photos, photo], openId: photo.id, active: null, pane: true })
}
export async function removePhoto(id: string) {
  clearTimeout(waiting.get(id))
  waiting.delete(id)
  try { await dropPhoto(id) } catch { return hint('Could not delete the picture.') }
  set({ photos: get().photos.filter((p) => p.id !== id), ...(get().openId === id ? { openId: null, active: null } : {}) })
}

/** The picture as it is drawn on the map. */
export async function readBitmap(id: string): Promise<ImageBitmap | null> {
  const file = await readFile(id), photo = get().photos.find((p) => p.id === id)
  if (!file || !photo) return null
  const share = Math.min(1, MAX_SIDE / Math.max(photo.width, photo.height))
  return createImageBitmap(file, { imageOrientation: 'from-image', ...(share < 1 ? { resizeWidth: Math.round(photo.width * share), resizeHeight: Math.round(photo.height * share), resizeQuality: 'high' as const } : {}) })
}
export async function readUrl(id: string) {
  const file = await readFile(id)
  return file ? URL.createObjectURL(file) : null
}

/** Marks a landmark in the picture or on the map: the one that was chosen, or a new one. */
export function markLandmark(photo: Photo, mark: { spot: Spot } | { at: LatLon; name?: string }) {
  const { active } = get(), was = photo.landmarks.find((l) => l.id === active)
  if (!was && photo.landmarks.length >= MAX_LANDMARKS) return hint(`A picture can have ${MAX_LANDMARKS} landmarks.`)
  const now: Landmark = { ...(was ?? { id: crypto.randomUUID(), name: '', spot: null, at: null }), ...('spot' in mark ? { spot: mark.spot } : { at: mark.at, name: mark.name ?? '' }) }
  changePhoto(photo.id, { choice: 0, landmarks: was ? photo.landmarks.map((l) => (l === was ? now : l)) : [...photo.landmarks, now] })
  // Once both sides are there the next click starts another one.
  set({ active: now.spot && now.at ? null : now.id })
}
export function dropLandmark(photo: Photo, id: string) {
  changePhoto(photo.id, { choice: 0, landmarks: photo.landmarks.filter((l) => l.id !== id) })
  if (get().active === id) set({ active: null })
}

const ready = (p: Photo) => p.landmarks.filter((l): l is Landmark & { spot: Spot; at: LatLon } => Boolean(l.spot && l.at))
const known = new WeakMap<Landmark[], { key: string; answer: Checked | string }>()
/** Where the picture is on the ground, or what is still missing. `misses` and the like follow the finished landmarks. */
export function alignmentOf(p: Photo): Checked | string {
  const key = [p.kind, p.fov, p.choice].join(), hit = known.get(p.landmarks)
  if (hit?.key === key) return hit.answer
  const answer = alignPhoto(ready(p), p)
  known.set(p.landmarks, { key, answer })
  return answer
}
export const finished = ready
