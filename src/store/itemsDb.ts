/** A list of records on this computer. Every entry is its own record, so saving one costs the same however long the list is. */
export type Row = { id: string; value: unknown }

export function itemsDb(name: string) {
  let db: Promise<IDBDatabase> | null = null
  const open = () => (db ??= new Promise<IDBDatabase>((ok, no) => {
    const ask = indexedDB.open(name, 1)
    ask.onupgradeneeded = () => ask.result.createObjectStore('items', { keyPath: 'id' })
    ask.onsuccess = () => ok(ask.result)
    ask.onerror = () => no(ask.error)
  }).catch((err) => { db = null; throw err }))

  async function run<T>(mode: IDBTransactionMode, step: (items: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
    const base = await open()
    return new Promise((ok, no) => {
      const work = base.transaction('items', mode)
      const ask = step(work.objectStore('items'))
      work.oncomplete = () => ok(ask?.result)
      work.onerror = work.onabort = () => no(work.error)
    })
  }

  return {
    read: async () => (await run<Row[]>('readonly', (items) => items.getAll())) ?? [],
    /** All of it is saved, or none. `fresh` takes away everything that was there. */
    write: (put: Row[], drop: string[] = [], fresh = false) => run('readwrite', (items) => {
      if (fresh) items.clear()
      for (const id of drop) items.delete(id)
      for (const row of put) items.put(row)
    }),
  }
}
