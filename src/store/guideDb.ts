import type { Entry } from '@/nav/guide'
import type { Picture } from '@/nav/guideFile'


/** The field guide, on this computer only. Pictures are apart, so that a list does not have to read them. */
let db: Promise<IDBDatabase> | null = null
const open = () => (db ??= new Promise<IDBDatabase>((ok, no) => {
  const ask = indexedDB.open('sc-nav-guide', 1)
  ask.onupgradeneeded = () => { for (const name of ['entries', 'pictures', 'thumbs']) ask.result.createObjectStore(name, { keyPath: 'id' }) }
  ask.onsuccess = () => ok(ask.result)
  ask.onerror = () => no(ask.error)
}).catch((err) => { db = null; throw err }))

type Stores = Record<'entries' | 'pictures' | 'thumbs', IDBObjectStore>
async function run<T>(mode: IDBTransactionMode, step: (stores: Stores) => IDBRequest<T> | void): Promise<T | undefined> {
  const base = await open()
  return new Promise((ok, no) => {
    const work = base.transaction(['entries', 'pictures', 'thumbs'], mode)
    const ask = step({ entries: work.objectStore('entries'), pictures: work.objectStore('pictures'), thumbs: work.objectStore('thumbs') })
    work.oncomplete = () => ok(ask?.result)
    work.onerror = work.onabort = () => no(work.error)
  })
}

export const readEntries = async (): Promise<unknown[]> => (await run<unknown[]>('readonly', (s) => s.entries.getAll())) ?? []
const blobOf = (row: unknown) => (row as { blob?: Blob } | undefined)?.blob ?? null
export const readPicture = async (id: string) => blobOf(await run<unknown>('readonly', (s) => s.pictures.get(id)))
export const readThumb = async (id: string) => blobOf(await run<unknown>('readonly', (s) => s.thumbs.get(id)))
export const pictureIds = async () => new Set((await run<IDBValidKey[]>('readonly', (s) => s.pictures.getAllKeys())) as string[])

type Change = { put?: Entry[]; pictures?: Picture[]; drop?: string[]; dropPictures?: string[] }
/** All of it is saved, or none, so an entry never points at a picture that is missing. */
export const writeGuide = ({ put = [], pictures = [], drop = [], dropPictures = [] }: Change) => run('readwrite', (s) => {
  for (const id of drop) s.entries.delete(id)
  for (const id of dropPictures) { s.pictures.delete(id); s.thumbs.delete(id) }
  for (const { id, full, thumb } of pictures) { s.pictures.put({ id, blob: full }); s.thumbs.put({ id, blob: thumb }) }
  for (const e of put) s.entries.put(e)
})
