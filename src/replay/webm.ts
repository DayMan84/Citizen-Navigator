/**
 * Writes the pictures of a film into a WebM file, which every current browser, Discord and YouTube can play. The file is
 * made in memory on this computer. Only what a plain video needs is here: one track, a cluster a key frame, and an
 * index so that players can jump about in it.
 */

type Chunk = { data: Uint8Array; ms: number; key: boolean }

const bytes = (...n: number[]) => new Uint8Array(n)
const text = (s: string) => new TextEncoder().encode(s)
function whole(n: number, least = 1) {
  const out: number[] = []
  for (let v = n; v > 0 || out.length < least; v = Math.floor(v / 256)) out.unshift(v % 256)
  return new Uint8Array(out)
}
function real(n: number) { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, n); return b }
/** Lengths always take eight bytes, so that they never change size. */
function size(n: number) { const b = whole(n, 8); b[0] = 1; return b }
const total = (parts: Uint8Array[]) => parts.reduce((n, p) => n + p.length, 0)
/** One element: its id, its length and what is in it. */
const el = (id: number, ...inside: (Uint8Array | Uint8Array[])[]): Uint8Array[] => { const parts = inside.flat(); return [whole(id), size(total(parts)), ...parts] }

export function webm(chunks: Chunk[], { width, height, codec, durationMs }: { width: number; height: number; codec: 'V_VP9' | 'V_VP8'; durationMs: number }): Uint8Array[] {
  const head = el(0x1a45dfa3,
    el(0x4286, bytes(1)), el(0x42f7, bytes(1)), el(0x42f2, bytes(4)), el(0x42f3, bytes(8)),
    el(0x4282, text('webm')), el(0x4287, bytes(4)), el(0x4285, bytes(2)))
  const info = el(0x1549a966, el(0x2ad7b1, whole(1_000_000)), el(0x4489, real(durationMs)), el(0x4d80, text('Citizen Navigator')), el(0x5741, text('Citizen Navigator')))
  const tracks = el(0x1654ae6b, el(0xae,
    el(0xd7, bytes(1)), el(0x73c5, bytes(1)), el(0x9c, bytes(0)), el(0x83, bytes(1)), el(0x86, text(codec)),
    el(0xe0, el(0xb0, whole(width)), el(0xba, whole(height)))))

  const clusters: { ms: number; parts: Uint8Array[] }[] = []
  let blocks: Uint8Array[] = [], from = 0
  const close = () => { if (blocks.length) clusters.push({ ms: from, parts: el(0x1f43b675, el(0xe7, whole(from)), blocks) }); blocks = [] }
  for (const c of chunks) {
    const ms = Math.round(c.ms)
    // Block times are 16 bits, counted from their cluster.
    if (!blocks.length || c.key || ms - from > 30_000) { close(); from = ms }
    const rel = ms - from
    blocks.push(...el(0xa3, bytes(0x81, rel >> 8, rel & 255, c.key ? 0x80 : 0), c.data))
  }
  close()

  let at = total(info) + total(tracks)
  const cues = clusters.flatMap((c) => {
    const point = el(0xbb, el(0xb3, whole(c.ms)), el(0xb7, el(0xf7, bytes(1)), el(0xf1, whole(at, 8))))
    at += total(c.parts)
    return point
  })
  return head.concat(el(0x18538067, info, tracks, clusters.flatMap((c) => c.parts), el(0x1c53bb6b, cues)))
}
