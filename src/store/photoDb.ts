import type { PhotoKind } from '@/nav/photoFit'
import type { LatLon } from '@/nav/survey'

/**
 * Reference pictures, on this computer only. They are kept apart from the surveys, which can be exported and sent to
 * other players, so that a picture can never go along. Nothing here talks to a service.
 */
export type Landmark = { id: string; name: string; /** Shares of the picture's width and height. */ spot: { x: number; y: number } | null; at: LatLon | null }
export type Photo = {
  id: string; at: number; system: string; body: string; name: string; width: number; height: number
  kind: PhotoKind; /** Degrees from side to side, or null to work it out. */ fov: number | null; choice: number
  landmarks: Landmark[]; shown: boolean; opacity: number
}

let db: Promise<IDBDatabase> | null = null
const open = () => (db ??= new Promise<IDBDatabase>((ok, no) => {
  const ask = indexedDB.open('sc-nav-photos', 1)
  ask.onupgradeneeded = () => { ask.result.createObjectStore('photos', { keyPath: 'id' }); ask.result.createObjectStore('files') }
  ask.onsuccess = () => ok(ask.result)
  ask.onerror = () => no(ask.error)
}).catch((err) => { db = null; throw err }))

async function run<T>(mode: IDBTransactionMode, step: (photos: IDBObjectStore, files: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const base = await open()
  return new Promise((ok, no) => {
    const work = base.transaction(['photos', 'files'], mode), ask = step(work.objectStore('photos'), work.objectStore('files'))
    work.oncomplete = () => ok(ask.result)
    work.onerror = work.onabort = () => no(work.error)
  })
}

export const listPhotos = async () => (await run<Photo[]>('readonly', (photos) => photos.getAll())).sort((a, b) => a.at - b.at)
export const readFile = (id: string) => run<Blob | undefined>('readonly', (_, files) => files.get(id))
export const addPhoto = (p: Photo, file: Blob) => run('readwrite', (photos, files) => { files.put(file, p.id); return photos.put(p) })
export const savePhoto = (p: Photo) => run('readwrite', (photos) => photos.put(p))
export const dropPhoto = (id: string) => run('readwrite', (photos, files) => { files.delete(id); return photos.delete(id) })
