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

/** How many flights the app keeps by itself. */
export const AUTO_FLIGHTS = 20
/** Keeps a flight without being asked, and drops the oldest ones kept that way. One the player saved stays theirs. */
export async function keepAuto(f: SavedFlight) {
  const own = (await listFlights()).find((s) => s.id === f.id && !s.auto)
  await saveFlight(own ? { ...f, ...(own.name ? { name: own.name } : {}) } : { ...f, auto: true })
  for (const old of (await listFlights()).filter((s) => s.auto).slice(AUTO_FLIGHTS)) await deleteFlight(old.id)
}
/** Drops every flight the app kept by itself. */
export async function dropAuto() {
  for (const s of await listFlights()) if (s.auto) await deleteFlight(s.id)
}
