import { GUIDE_FORMAT, GUIDE_VERSION, isEntry, type Entry } from './guide'

/**
 * A backup of the field guide: one line of JSON for the head, then one for each entry and one for each picture. It is
 * written and read line by line, because a guide with many pictures is larger than one piece of text can be.
 */
export type Picture = { id: string; full: Blob; thumb: Blob }
const JPEG = 'image/jpeg'

async function toText(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const toBlob = (s: unknown) => {
  if (typeof s !== 'string') throw Error('not a picture')
  const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw Error('not a picture')
  return new Blob([bytes], { type: JPEG })
}

export async function guideFile(entries: Entry[], picture: (id: string) => Promise<{ full: Blob | null; thumb: Blob | null }>): Promise<Blob> {
  const ids = entries.flatMap((e) => e.photos.map((p) => p.id))
  const parts: Blob[] = [new Blob([JSON.stringify({ format: GUIDE_FORMAT, version: GUIDE_VERSION, entries: entries.length, pictures: ids.length }) + '\n', ...entries.map((entry) => JSON.stringify({ entry }) + '\n')])]
  for (const id of ids) {
    const { full, thumb } = await picture(id)
    // Said here, because a backup that lacks something without telling is worse than none.
    if (!full || !thumb) throw Error('A photo in the field guide can’t be read, so the backup would not be complete')
    parts.push(new Blob([JSON.stringify({ picture: id, full: await toText(full), thumb: await toText(thumb) }) + '\n']))
  }
  return new Blob(parts, { type: 'application/x-ndjson' })
}

async function* linesOf(file: Blob) {
  const reader = file.stream().getReader(), decoder = new TextDecoder()
  let held: string[] = []
  for (;;) {
    const { done, value } = await reader.read()
    const pieces = (done ? decoder.decode() : decoder.decode(value, { stream: true })).split('\n')
    while (pieces.length > 1) { yield held.join('') + pieces.shift(); held = [] }
    held.push(pieces[0])
    if (done) break
  }
  const last = held.join('')
  if (last) yield last
}

/**
 * Reads a backup. `choose` gets all entries and says which pictures are needed, and `keep` gets those one by one. Throws
 * with a reason the player can read, also when anything needed is missing at the end.
 */
export async function readGuideFile(file: Blob, choose: (entries: Entry[]) => ReadonlySet<string>, keep: (p: Picture) => Promise<unknown>) {
  const damaged = () => Error('This field guide file is damaged or not complete')
  const read = (line: string) => { try { return JSON.parse(line) as Record<string, unknown> | null } catch { throw damaged() } }
  let head: { entries: number } | null = null
  let missing: Set<string> | null = null
  const entries: Entry[] = []
  for await (const line of linesOf(file)) {
    if (!head) {
      let v: { format?: unknown; version?: unknown; entries?: unknown } | null = null
      try { v = JSON.parse(line) } catch { /* Said below. */ }
      if (v?.format !== GUIDE_FORMAT) throw Error('This is not a field guide file')
      if (typeof v.version !== 'number' || v.version > GUIDE_VERSION) throw Error('This field guide is from a newer version of the app')
      if (typeof v.entries !== 'number') throw damaged()
      head = { entries: v.entries }
    } else if (entries.length < head.entries) {
      const entry = read(line)?.entry
      if (!isEntry(entry)) throw damaged()
      entries.push(entry)
    } else {
      const v = read(line)
      missing ??= new Set(choose(entries))
      if (typeof v?.picture !== 'string' || !missing.has(v.picture)) continue
      let picture: Picture
      try { picture = { id: v.picture, full: toBlob(v.full), thumb: toBlob(v.thumb) } } catch { throw damaged() }
      await keep(picture)
      missing.delete(v.picture)
    }
  }
  if (!head) throw Error('This is not a field guide file')
  if (entries.length < head.entries || (missing ?? choose(entries)).size) throw damaged()
}
