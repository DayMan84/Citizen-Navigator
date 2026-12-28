/** Layers of shared maps that were fetched, by number, and this player's own ones, by id. A layer never changes, so it is fetched once. */
export type SentRow = { id: string; data: string; /** What was in it, see `mark` in sharedMaps.ts. */ marks: string[] }

let db: Promise<IDBDatabase> | null = null
const open = () => (db ??= new Promise((ok, no) => {
  const ask = indexedDB.open('sc-nav-shared-maps', 1)
  ask.onupgradeneeded = () => { ask.result.createObjectStore('layers'); ask.result.createObjectStore('sent', { keyPath: 'id' }) }
  ask.onsuccess = () => ok(ask.result)
  ask.onerror = () => no(ask.error)
}))
async function run<T>(store: 'layers' | 'sent', mode: IDBTransactionMode, step: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const base = await open()
  return new Promise((ok, no) => {
    const work = base.transaction(store, mode), ask = step(work.objectStore(store))
    work.oncomplete = () => ok(ask.result)
    work.onerror = work.onabort = () => no(work.error)
  })
}
export const readLayer = (n: number) => run<string | undefined>('layers', 'readonly', (s) => s.get(n))
export const keepLayer = (n: number, data: string) => run('layers', 'readwrite', (s) => s.put(data, n))
export const readSent = () => run<SentRow[]>('sent', 'readonly', (s) => s.getAll())
export const keepSent = (row: SentRow) => run('sent', 'readwrite', (s) => s.put(row))
export const dropSent = (id: string) => run('sent', 'readwrite', (s) => s.delete(id))
