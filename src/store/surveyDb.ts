import type { Stroke, SurveyObject } from '@/nav/survey'

/**
 * Where surveys are kept. localStorage holds about 5 MB and has to be written whole, which a detailed map outgrows.
 * Here every stroke and object is its own record, so saving one costs the same however large the map is.
 */
type Row = { id: string; n: number; body: string; stroke?: Stroke; object?: SurveyObject }
export type Change = { put?: Omit<Row, 'n'>[]; drop?: string[] }

let db: Promise<IDBDatabase> | null = null
let next = 1
const open = () => (db ??= new Promise((ok, no) => {
  const ask = indexedDB.open('sc-nav-survey', 1)
  ask.onupgradeneeded = () => ask.result.createObjectStore('items', { keyPath: 'id' })
  ask.onsuccess = () => ok(ask.result)
  ask.onerror = () => no(ask.error)
}))

/** Everything that was saved, in the order it was drawn. */
export async function readSurveys(): Promise<Row[]> {
  const base = await open()
  const rows = await new Promise<Row[]>((ok, no) => {
    const ask = base.transaction('items').objectStore('items').getAll()
    ask.onsuccess = () => ok(ask.result)
    ask.onerror = () => no(ask.error)
  })
  rows.sort((a, b) => a.n - b.n)
  next = Math.max(next, (rows[rows.length - 1]?.n ?? 0) + 1)
  return rows
}

/** All of a change is saved, or none of it. */
export async function writeSurvey({ put = [], drop = [] }: Change) {
  const rows = put.map((r) => ({ ...r, n: next++ }))
  const base = await open()
  await new Promise<void>((ok, no) => {
    const work = base.transaction('items', 'readwrite'), items = work.objectStore('items')
    for (const id of drop) items.delete(id)
    for (const row of rows) items.put(row)
    work.oncomplete = () => ok()
    work.onerror = work.onabort = () => no(work.error)
  })
}
