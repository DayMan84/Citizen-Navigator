import { parseCave, type CaveMap } from '@/nav/cave'

/** Cave maps and their pictures, on this computer only. Pictures are apart, so that saving a map does not write them again. */
type PictureRow = { id: string; blob: Blob }

let db: Promise<IDBDatabase> | null = null
const open = () => (db ??= new Promise<IDBDatabase>((ok, no) => {
  const ask = indexedDB.open('sc-nav-caves', 1)
  ask.onupgradeneeded = () => { for (const name of ['maps', 'pictures']) ask.result.createObjectStore(name, { keyPath: 'id' }) }
  ask.onsuccess = () => ok(ask.result)
  ask.onerror = () => no(ask.error)
}).catch((err) => { db = null; throw err }))

async function run<T>(mode: IDBTransactionMode, step: (maps: IDBObjectStore, pictures: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const base = await open()
  return new Promise((ok, no) => {
    const work = base.transaction(['maps', 'pictures'], mode)
    const ask = step(work.objectStore('maps'), work.objectStore('pictures'))
    work.oncomplete = () => ok(ask?.result)
    work.onerror = work.onabort = () => no(work.error)
  })
}

export const saveCave = (map: CaveMap) => run('readwrite', (maps) => maps.put(map))
export const deleteCave = (id: string) => run('readwrite', (maps) => { maps.delete(id) })
export const readCaves = async () => ((await run<unknown[]>('readonly', (maps) => maps.getAll())) ?? []).flatMap((m) => parseCave(m) ?? [])
export const savePictures = (rows: PictureRow[]) => run('readwrite', (_, pictures) => { for (const row of rows) pictures.put(row) })
export const readPicture = async (id: string) => (await run<PictureRow | undefined>('readonly', (_, pictures) => pictures.get(id)))?.blob ?? null
/** Drops pictures that no map uses any more. */
export async function dropUnused(used: Set<string>) {
  const ids = (await run<IDBValidKey[]>('readonly', (_, pictures) => pictures.getAllKeys())) ?? []
  const gone = ids.filter((id) => !used.has(String(id)))
  if (gone.length) await run('readwrite', (_, pictures) => { for (const id of gone) pictures.delete(id) })
}
