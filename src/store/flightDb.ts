import { parseFlight, summarize, type FlightSummary, type SavedFlight } from '@/nav/flight'

/** Saved flights, on this computer only. The summaries are apart, so that a list does not have to read whole flights. */
let db: Promise<IDBDatabase> | null = null
const open = () => (db ??= new Promise<IDBDatabase>((ok, no) => {
  const ask = indexedDB.open('sc-nav-flights', 1)
  ask.onupgradeneeded = () => { for (const name of ['flights', 'summaries']) ask.result.createObjectStore(name, { keyPath: 'id' }) }
  ask.onsuccess = () => ok(ask.result)
  ask.onerror = () => no(ask.error)
}).catch((err) => { db = null; throw err }))

async function run<T>(mode: IDBTransactionMode, step: (flights: IDBObjectStore, summaries: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const base = await open()
  return new Promise((ok, no) => {
    const work = base.transaction(['flights', 'summaries'], mode)
    const ask = step(work.objectStore('flights'), work.objectStore('summaries'))
    work.oncomplete = () => ok(ask.result)
    work.onerror = work.onabort = () => no(work.error)
  })
}

export const saveFlight = (f: SavedFlight) => run('readwrite', (flights, summaries) => { summaries.put(summarize(f)); return flights.put(f) })
export const readFlight = async (id: string) => { const f = await run<unknown>('readonly', (flights) => flights.get(id)); return f ? parseFlight(f) : null }
export const deleteFlight = (id: string) => run('readwrite', (flights, summaries) => { summaries.delete(id); return flights.delete(id) })
/** Newest first. */
export const listFlights = async () => (await run<FlightSummary[]>('readonly', (_, summaries) => summaries.getAll())).sort((a, b) => b.startedAt - a.startedAt)
