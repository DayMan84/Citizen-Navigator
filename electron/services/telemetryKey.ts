import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

// The Game Telemetry Passphrase, encrypted for this Windows account. It never goes in settings.json or to the page.
const file = () => path.join(app.getPath('userData'), 'telemetry.key')

export function loadKey(): string | null {
  try {
    return safeStorage.decryptString(fs.readFileSync(file())) || null
  } catch {
    return null
  }
}

export function saveKey(key: string): boolean {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false
    fs.writeFileSync(file(), safeStorage.encryptString(key))
    return true
  } catch {
    return false
  }
}

export function forgetKey() {
  fs.rmSync(file(), { force: true })
}
