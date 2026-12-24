import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { SWAP_SCRIPT } from './updateSwap'

export const REPO = 'DayMan84/Citizen-Navigator'
export const RELEASES_PAGE = `https://github.com/${REPO}/releases`
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`
const EXE = 'Citizen-Navigator.exe'
const MAX_BYTES = 800 * 1024 * 1024

export type UpdateState = {
  status: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'installing' | 'error'
  /** The version running now. */
  current: string
  version?: string
  notes?: string
  /** False when run from source, or when the release has no file to install. Then there is only the page to open. */
  canInstall?: boolean
  /** Share downloaded, 0 to 1. */
  progress?: number
  message?: string
}
type Release = { version: string; notes: string; file?: { url: string; size: number; sha256: string } }

/** Whether version `a` comes after `b`. Anything that is not a plain version number never does. */
export function isNewer(a: string, b: string) {
  const parts = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())?.slice(1).map(Number)
  const [x, y] = [parts(a), parts(b)]
  if (!x || !y) return false
  const i = x.findIndex((n, k) => n !== y[k])
  return i >= 0 && x[i] > y[i]
}

/** Reads GitHub's answer. The file must come from this repository and have a checksum to hold it to. */
export function readRelease(json: unknown): Release | null {
  const r = json as { tag_name?: unknown; body?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown }
  if (!r || typeof r.tag_name !== 'string' || r.draft || r.prerelease) return null
  const version = r.tag_name.replace(/^v/, '')
  const assets = Array.isArray(r.assets) ? r.assets as Record<string, unknown>[] : []
  const a = assets.find((x) => x?.name === `Citizen-Navigator-v${version}-win-x64.zip`)
  const url = String(a?.browser_download_url ?? '')
  const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(String(a?.digest ?? ''))?.[1].toLowerCase()
  const size = Number(a?.size)
  const ok = url.startsWith(`https://github.com/${REPO}/releases/download/`) && sha256 && size > 0 && size <= MAX_BYTES
  return { version, notes: typeof r.body === 'string' ? r.body.slice(0, 4000) : '', file: ok ? { url, size, sha256 } : undefined }
}

const run = (file: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) => new Promise<void>((resolve, reject) => {
  execFile(file, args, { ...options, windowsHide: true }, (err) => (err ? reject(err) : resolve()))
})
const system = (...p: string[]) => path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...p)

/**
 * Runs a PowerShell script that carries on after this program closes. Windows ends an ordinary child along with it,
 * and PowerShell does nothing when started detached, so a short-lived launcher starts the script on its own.
 */
export function runAfterwards(script: string, args: string[]) {
  const quoted = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args].map((a) => `"${a.replace(/\\+$/, '$&$&')}"`).join(' ')
  const shell = system('WindowsPowerShell', 'v1.0', 'powershell.exe')
  // Started outside the app's folder, which could not be changed while a program is running in it.
  return run(shell, ['-NoProfile', '-Command', "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:NAV_SHELL -ArgumentList $env:NAV_ARGS -WindowStyle Hidden"],
    { cwd: system(), env: { ...process.env, NAV_SHELL: shell, NAV_ARGS: quoted } })
}

type Options = {
  version: string
  /** Folder holding the packaged app, or null when run from source, which is never replaced. */
  folder: string | null
  /** Where a failed update leaves its reason. */
  report: string
  send: (state: UpdateState) => void
  quit: () => void
  fetch?: typeof fetch
}

export class Updater {
  state: UpdateState
  private release: Release | null = null
  private busy = false

  constructor(private o: Options) {
    this.state = { status: 'idle', current: o.version }
  }

  private set(next: Omit<UpdateState, 'current'>) {
    this.state = { ...next, current: this.o.version }
    this.o.send(this.state)
    return this.state
  }

  private get work() { return path.join(this.o.folder!, '.update') }
  private get fetch() { return this.o.fetch ?? fetch }

  /** Clears up after the last update. Returns why it failed, if it did. */
  async tidy(): Promise<string | null> {
    if (!this.o.folder) return null
    let reason: string | null = null
    try {
      reason = fs.readFileSync(this.o.report, 'utf8')
      fs.rmSync(this.o.report)
    } catch { /* The last update went well, or there was none. */ }
    await fs.promises.rm(this.work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {})
    return reason
  }

  async check(): Promise<UpdateState> {
    if (this.busy) return this.state
    this.busy = true
    this.set({ status: 'checking' })
    try {
      const res = await this.fetch(LATEST, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'Citizen-Navigator' }, signal: AbortSignal.timeout(15_000),
      })
      // Nothing has been released yet.
      if (res.status === 404) return this.set({ status: 'current' })
      if (!res.ok) throw Error(`GitHub answered ${res.status}`)
      this.release = readRelease(await res.json())
      if (!this.release || !isNewer(this.release.version, this.o.version)) return this.set({ status: 'current' })
      return this.set(this.offer())
    } catch (err) {
      return this.set({ status: 'error', message: `Could not check for updates. ${err instanceof Error ? err.message : ''}`.trim() })
    } finally {
      this.busy = false
    }
  }

  private offer() {
    const { version, notes, file } = this.release!
    return { status: 'available' as const, version, notes, canInstall: Boolean(this.o.folder && file) }
  }

  /** Downloads the version found by the last check, holds it to its checksum, and swaps it in as the app closes. */
  async install(): Promise<UpdateState> {
    const file = this.release?.file
    if (this.busy || !file || !this.o.folder || this.state.status !== 'available') return this.state
    this.busy = true
    const offer = this.offer()
    try {
      this.set({ ...offer, status: 'downloading', progress: 0 })
      await fs.promises.rm(this.work, { recursive: true, force: true })
      // Beside the app, so the swap is only renaming. Fails at once where the folder can't be changed.
      await fs.promises.mkdir(this.work)
      const zip = path.join(this.work, 'new.zip')
      await this.download(file, zip, (progress) => this.set({ ...offer, status: 'downloading', progress }))
      this.set({ ...offer, status: 'installing' })
      const out = path.join(this.work, 'new')
      await fs.promises.mkdir(out)
      await run(system('tar.exe'), ['-x', '-f', zip, '-C', out])
      await fs.promises.rm(zip)
      const [top, ...others] = await fs.promises.readdir(out)
      const source = path.join(out, top ?? '')
      if (others.length || !fs.existsSync(path.join(source, EXE)) || !fs.existsSync(path.join(source, 'resources', 'app', 'package.json'))) throw Error('The download is not a complete copy of the app.')
      await this.swap(source)
      this.o.quit()
      return this.state
    } catch (err) {
      await fs.promises.rm(this.work, { recursive: true, force: true }).catch(() => {})
      const code = (err as NodeJS.ErrnoException)?.code
      const why = code === 'EPERM' || code === 'EACCES' ? 'Windows does not let the app change its own folder. Move it somewhere else, such as Documents, or update by hand.' : err instanceof Error ? err.message : String(err)
      return this.set({ ...offer, message: `The update was not installed. ${why}` })
    } finally {
      this.busy = false
    }
  }

  private async download(file: NonNullable<Release['file']>, to: string, progress: (share: number) => void) {
    const stop = new AbortController()
    // Gives up when nothing arrives, however long the whole file takes.
    let timer = setTimeout(() => stop.abort(), 30_000)
    const res = await this.fetch(file.url, { headers: { 'user-agent': 'Citizen-Navigator' }, signal: stop.signal })
    if (!res.ok || !res.body) throw Error(`The download failed (${res.status}).`)
    const hash = createHash('sha256')
    const out = await fs.promises.open(to, 'w')
    let got = 0
    let told = 0
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(timer)
        timer = setTimeout(() => stop.abort(), 30_000)
        got += chunk.length
        if (got > file.size) throw Error('The download is larger than it should be.')
        hash.update(chunk)
        await out.writeFile(chunk)
        if (got / file.size - told >= 0.01) progress((told = got / file.size))
      }
    } finally {
      clearTimeout(timer)
      await out.close()
    }
    if (got !== file.size || hash.digest('hex') !== file.sha256) throw Error('The download does not match its checksum.')
  }

  private async swap(source: string) {
    const script = path.join(this.work, 'swap.ps1')
    fs.writeFileSync(script, SWAP_SCRIPT)
    await runAfterwards(script, ['-AppId', String(process.pid), '-Target', this.o.folder!, '-Source', source, '-Work', this.work, '-Exe', EXE, '-Report', this.o.report])
  }
}
