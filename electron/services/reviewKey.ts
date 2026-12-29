import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { ADDRESS } from '../../server/address'

// The key that lets the owner of the map approve players' places. It is encrypted for this Windows account and stays in
// this process: the page can ask for a review step, but never sees the key.
const file = () => path.join(app.getPath('userData'), 'review.key')
/** Left here by scripts/review-key.mjs, for the app to take in and delete. */
const handover = () => path.join(app.getPath('userData'), 'review-key.new')

function load(): string | null {
  try {
    const key = fs.readFileSync(handover(), 'utf8').trim()
    if (key.length >= 32 && safeStorage.isEncryptionAvailable()) {
      fs.writeFileSync(file(), safeStorage.encryptString(key))
      fs.rmSync(handover(), { force: true })
    }
  } catch { /* Nothing new to take in. */ }
  try {
    return safeStorage.decryptString(fs.readFileSync(file())) || null
  } catch {
    return null
  }
}

export const canReview = () => load() !== null

const KINDS = ['places', 'maps', 'approaches']

/** Sends one review step, about places, painted maps or landing approaches. The addresses are fixed here, so the key can't be sent anywhere else. */
export async function review(step: unknown, of: unknown): Promise<{ status: number; body: unknown }> {
  const key = load()
  if (!key) return { status: 403, body: null }
  try {
    const res = await fetch(`${(!app.isPackaged && process.env.VITE_REPORT_URL) || ADDRESS}/v1/${KINDS.includes(of as string) ? of : 'places'}/review`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(step), redirect: 'error', signal: AbortSignal.timeout(30_000),
    })
    return { status: res.status, body: await res.json().catch(() => null) }
  } catch {
    return { status: 0, body: null }
  }
}
