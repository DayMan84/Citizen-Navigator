/**
 * Optional VerseGuide surface packs.
 * Source ZIPs: https://verseguide.com/tools/textures
 *
 * 2K is the lighter install (2048×1024) and is used for the map.
 * 8K (8192×4096) is only for close-ups.
 * Each archive is downloaded, unpacked, then deleted.
 * Download and install run off the Electron main thread so the window does not freeze.
 */
import { app, net } from 'electron'
import { execFileSync, spawn } from 'node:child_process'
import { closeSync, createWriteStream, existsSync, mkdirSync, openSync, readSync, renameSync, statSync, unlinkSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import { once } from 'node:events'
import { Transform } from 'node:stream'
import { finished, pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'

export type TextureTier = '2k' | '8k'
export type TextureJob = TextureTier | 'both'

export type HiResProgress = {
  phase: 'idle' | 'downloading' | 'installing' | 'done' | 'error'
  tier: TextureJob | null
  ready: number
  total: number
  liteReady: number
  hiReady: number
  current: string
  message: string
  /** 0–1 progress of the file currently downloading. 0 while installing. */
  fraction: number
  bytes: number
  bytesTotal: number
}

/** VerseGuide ZIP name → body id. Credit: https://verseguide.com/tools/textures */
const BODIES: { id: string; zip: string }[] = [
  { id: 'hurston', zip: 'Hurston-raw_textures.zip' },
  { id: 'arial', zip: 'Arial-raw_textures.zip' },
  { id: 'aberdeen', zip: 'Aberdeen-raw_textures.zip' },
  { id: 'magda', zip: 'Magda-raw_textures.zip' },
  { id: 'ita', zip: 'Ita-raw_textures.zip' },
  { id: 'crusader', zip: 'Crusader-raw_textures.zip' },
  { id: 'cellin', zip: 'Cellin-raw_textures.zip' },
  { id: 'daymar', zip: 'Daymar-raw_textures.zip' },
  { id: 'yela', zip: 'Yela-raw_textures.zip' },
  { id: 'arccorp', zip: 'ArcCorp-raw_textures.zip' },
  { id: 'lyria', zip: 'Lyria-raw_textures.zip' },
  { id: 'wala', zip: 'Wala-raw_textures.zip' },
  { id: 'microtech', zip: 'microTech-raw_textures.zip' },
  { id: 'calliope', zip: 'Calliope-raw_textures.zip' },
  { id: 'clio', zip: 'Clio-raw_textures.zip' },
  { id: 'euterpe', zip: 'Euterpe-raw_textures.zip' },
  { id: 'pyro-i', zip: 'Pyro_I-raw_textures.zip' },
  { id: 'monox', zip: 'Monox-raw_textures.zip' },
  { id: 'bloom', zip: 'Bloom-raw_textures.zip' },
  { id: 'pyro-iv', zip: 'Pyro_IV-raw_textures.zip' },
  { id: 'pyro-v', zip: 'Pyro_V-raw_textures.zip' },
  { id: 'terminus', zip: 'Terminus-raw_textures.zip' },
  { id: 'ignis', zip: 'Ignis-raw_textures.zip' },
  { id: 'vatra', zip: 'Vatra-raw_textures.zip' },
  { id: 'adir', zip: 'Adir-raw_textures.zip' },
  { id: 'fairo', zip: 'Fairo-raw_textures.zip' },
  { id: 'fuego', zip: 'Fuego-raw_textures.zip' },
  { id: 'vuur', zip: 'Vuur-raw_textures.zip' },
  { id: 'nyx-i', zip: 'Nyx_I-raw_textures.zip' },
]

const TIER_SIZE: Record<TextureTier, { width: number; height: number; label: string; minBytes: number }> = {
  '2k': { width: 2048, height: 1024, label: '2K', minBytes: 12_000 },
  '8k': { width: 8192, height: 4096, label: '8K', minBytes: 50_000 },
}

let running: Promise<HiResProgress> | null = null
let progress: HiResProgress = {
  phase: 'idle',
  tier: null,
  ready: 0,
  total: BODIES.length,
  liteReady: 0,
  hiReady: 0,
  current: '',
  message: '',
  fraction: 0,
  bytes: 0,
  bytesTotal: 0,
}

function packDir(tier: TextureTier) {
  const dir = path.join(app.getPath('userData'), 'textures', tier)
  mkdirSync(dir, { recursive: true })
  return dir
}

function bodyReady(id: string, tier: TextureTier) {
  const file = path.join(packDir(tier), `${id}.jpg`)
  return existsSync(file) && statSync(file).size > TIER_SIZE[tier].minBytes
}

function countReady(tier: TextureTier) {
  let n = 0
  for (const body of BODIES) if (bodyReady(body.id, tier)) n++
  return n
}

function tiersOf(job: TextureJob): TextureTier[] {
  return job === 'both' ? ['2k', '8k'] : [job]
}

function jobLabel(job: TextureJob) {
  return job === 'both' ? '2K and 8K' : TIER_SIZE[job].label
}

function countJob(job: TextureJob) {
  const tiers = tiersOf(job)
  let n = 0
  for (const body of BODIES) {
    if (tiers.every((tier) => bodyReady(body.id, tier))) n++
  }
  return n
}

function counts() {
  return { liteReady: countReady('2k'), hiReady: countReady('8k') }
}

function formatBytes(n: number) {
  if (!Number.isFinite(n) || n <= 0) return '0 MB'
  const mb = n / (1024 * 1024)
  if (mb < 10) return `${mb.toFixed(1)} MB`
  return `${Math.round(mb)} MB`
}

export function textureStatus(): HiResProgress {
  const { liteReady, hiReady } = counts()
  const ready = progress.tier ? countJob(progress.tier) : 0
  if (
    progress.phase === 'downloading' ||
    progress.phase === 'installing' ||
    progress.phase === 'error' ||
    progress.phase === 'done'
  ) {
    return { ...progress, ready, liteReady, hiReady, total: BODIES.length }
  }
  return {
    phase: 'idle',
    tier: null,
    ready: 0,
    total: BODIES.length,
    liteReady,
    hiReady,
    current: '',
    message: '',
    fraction: 0,
    bytes: 0,
    bytesTotal: 0,
  }
}

export function hiResStatus(): HiResProgress {
  return textureStatus()
}

function zipUrl(zipName: string) {
  return `https://firebasestorage.googleapis.com/v0/b/verseguide-systems/o/downloads%2F${encodeURIComponent(zipName)}?alt=media`
}

function zipCacheDirs() {
  return [
    path.join(process.cwd(), '.cache', 'verseguide'),
    path.join(app.getAppPath(), '.cache', 'verseguide'),
    path.join(app.getPath('userData'), 'verseguide-zips'),
  ]
}

function findZip(name: string) {
  for (const dir of zipCacheDirs()) {
    const file = path.join(dir, name)
    if (existsSync(file) && statSync(file).size > 100_000) return file
  }
  return null
}

function installerScript() {
  const candidates = [
    path.join(__dirname, '..', 'scripts', 'install-8k-body.mjs'),
    path.join(__dirname, 'scripts', 'install-8k-body.mjs'),
    path.join(process.cwd(), 'scripts', 'install-8k-body.mjs'),
    path.join(app.getAppPath(), 'scripts', 'install-8k-body.mjs'),
  ]
  return candidates.find((file) => existsSync(file)) ?? null
}

function projectRootFor(script: string) {
  const besideScript = path.resolve(script, '..', '..')
  if (existsSync(path.join(besideScript, 'node_modules', 'sharp'))) return besideScript
  const candidates = [process.cwd(), app.getAppPath(), path.resolve(__dirname, '..')]
  return candidates.find((dir) => existsSync(path.join(dir, 'node_modules', 'sharp'))) ?? besideScript
}

/** The packaged app runs the installer with its own copy of Node, so users don't need to install it. */
const installerEnv = () => (app.isPackaged ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env)

function findNodeBin() {
  if (app.isPackaged) return process.execPath
  const fromNpm = process.env.npm_node_execpath
  if (fromNpm && existsSync(fromNpm)) return fromNpm
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which'
    const out = execFileSync(cmd, ['node'], { encoding: 'utf8', windowsHide: true, timeout: 4000 })
    for (const line of out.split(/\r?\n/)) {
      const file = line.trim()
      if (file && existsSync(file)) return file
    }
  } catch {
    /* PATH lookup is best-effort */
  }
  if (process.platform === 'win32') {
    const fallback = 'C:\\Program Files\\nodejs\\node.exe'
    if (existsSync(fallback)) return fallback
  }
  return null
}

const httpsAgent = new https.Agent({ keepAlive: false })
const httpAgent = new http.Agent({ keepAlive: false })

function looksLikeZip(file: string) {
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.alloc(4)
    const n = readSync(fd, buf, 0, 4, 0)
    return n >= 2 && buf[0] === 0x50 && buf[1] === 0x4b
  } finally {
    closeSync(fd)
  }
}

function removeArchive(zipName: string) {
  for (const dir of zipCacheDirs()) {
    for (const file of [path.join(dir, zipName), path.join(dir, `${zipName}.part`)]) {
      try {
        unlinkSync(file)
      } catch {
        /* already gone */
      }
    }
  }
}

/** Bytes of silence before a transfer is treated as dead. Reset on every chunk. */
const IDLE_MS = 180_000

function isResolverError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err)
  return /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ENOTFOUND|getaddrinfo|EAI_AGAIN|ERR_NAME_RESOLUTION/i.test(
    message,
  )
}

function reachabilityError(err: unknown) {
  if (!isResolverError(err)) return err instanceof Error ? err : new Error(String(err))
  return new Error(
    'Could not reach VerseGuide (firebasestorage.googleapis.com). Check your connection, VPN, or DNS, then try again.',
  )
}

/** Chromium's network stack, so DNS and the system proxy match the rest of the desktop session. */
async function downloadViaChromium(url: string, part: string, onProgress: (got: number, total: number) => void) {
  const existing = existsSync(part) ? statSync(part).size : 0
  const headers: Record<string, string> = {
    accept: '*/*',
    'accept-encoding': 'identity',
  }
  if (existing > 0) headers.Range = `bytes=${existing}-`

  const controller = new AbortController()
  let idle: NodeJS.Timeout | null = null
  let headersIn = false
  const clearIdle = () => {
    if (idle) clearTimeout(idle)
    idle = null
  }
  const arm = () => {
    clearIdle()
    idle = setTimeout(() => controller.abort(), IDLE_MS)
  }
  arm()

  let res: Response
  try {
    res = await net.fetch(url, { headers, signal: controller.signal })
  } catch (err) {
    clearIdle()
    if (controller.signal.aborted) throw new Error('Timed out waiting for VerseGuide')
    throw err
  }
  headersIn = true

  try {
    if (res.status === 416) {
      await res.body?.cancel().catch(() => undefined)
      try {
        unlinkSync(part)
      } catch {
        /* already gone */
      }
      throw new Error('Could not resume the download')
    }
    const resume = res.status === 206 && existing > 0
    if (!res.ok && !resume) {
      await res.body?.cancel().catch(() => undefined)
      throw new Error(`HTTP ${res.status} while downloading`)
    }
    const type = res.headers.get('content-type') || ''
    if (type.includes('text/html')) {
      await res.body?.cancel().catch(() => undefined)
      throw new Error('VerseGuide did not return a texture archive')
    }
    const reader = res.body?.getReader()
    if (!reader) throw new Error('Empty download')

    const length = Number(res.headers.get('content-length') || 0)
    const total = resume ? existing + length : length
    let got = resume ? existing : 0
    let last = 0
    const file = createWriteStream(part, { flags: resume ? 'a' : 'w' })
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value?.byteLength) continue
        const copy = Buffer.from(value)
        got += copy.length
        arm()
        const now = Date.now()
        if (now - last > 150) {
          last = now
          onProgress(got, total)
        }
        if (!file.write(copy)) await once(file, 'drain')
      }
      file.end()
      await finished(file)
    } catch (err) {
      file.destroy()
      await reader.cancel().catch(() => undefined)
      throw err
    }
    if (total > 0 && got + 1024 < total) {
      throw new Error(`Download ended early (${formatBytes(got)} of ${formatBytes(total)})`)
    }
    onProgress(got, total || got)
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(headersIn ? 'Download stalled' : 'Timed out waiting for VerseGuide')
    }
    throw err
  } finally {
    clearIdle()
  }
}

async function downloadOnce(url: string, part: string, onProgress: (got: number, total: number) => void) {
  try {
    await downloadViaChromium(url, part, onProgress)
  } catch (err) {
    if (!isResolverError(err)) throw reachabilityError(err)
    try {
      await downloadViaNode(url, part, onProgress)
    } catch (nodeErr) {
      if (isResolverError(nodeErr)) throw reachabilityError(nodeErr)
      throw nodeErr
    }
  }
}

function downloadViaNode(url: string, part: string, onProgress: (got: number, total: number) => void) {
  const existing = existsSync(part) ? statSync(part).size : 0
  return new Promise<void>((resolve, reject) => {
    let settled = false
    let idle: NodeJS.Timeout | null = null
    const clearIdle = () => {
      if (idle) clearTimeout(idle)
      idle = null
    }
    const finish = (err?: Error) => {
      if (settled) return
      settled = true
      clearIdle()
      if (err) reject(err)
      else resolve()
    }

    const request = (nextUrl: string, redirects: number) => {
      if (settled) return
      if (redirects > 6) {
        finish(new Error('Too many redirects'))
        return
      }
      const lib = nextUrl.startsWith('http:') ? http : https
      const headers: Record<string, string> = {
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        accept: '*/*',
        'accept-encoding': 'identity',
      }
      if (existing > 0) headers.Range = `bytes=${existing}-`
      const req = lib.get(
        nextUrl,
        { headers, agent: lib === https ? httpsAgent : httpAgent, family: 4 },
        (res) => {
          clearIdle()
          const code = res.statusCode ?? 0
          const location = res.headers.location
          if (code >= 300 && code < 400 && location) {
            req.removeAllListeners('error')
            res.resume()
            request(new URL(location, nextUrl).href, redirects + 1)
            return
          }
          if (code === 416) {
            res.resume()
            try {
              unlinkSync(part)
            } catch {
              /* already gone */
            }
            finish(new Error('Could not resume the download'))
            return
          }
          const resume = code === 206 && existing > 0
          if (code !== 200 && !resume) {
            res.resume()
            finish(new Error(`HTTP ${code} while downloading`))
            return
          }
          const encoding = String(res.headers['content-encoding'] || '')
          if (encoding && encoding !== 'identity') {
            res.resume()
            finish(new Error(`Unexpected download encoding ${encoding}`))
            return
          }
          const type = String(res.headers['content-type'] || '')
          if (type.includes('text/html')) {
            res.resume()
            finish(new Error('VerseGuide did not return a texture archive'))
            return
          }
          const length = Number(res.headers['content-length'] || 0)
          const total = resume ? existing + length : length
          let got = resume ? existing : 0
          let last = 0
          const arm = () => {
            clearIdle()
            idle = setTimeout(() => {
              const err = new Error('Download stalled')
              res.destroy(err)
              req.destroy(err)
            }, IDLE_MS)
          }
          arm()
          const file = createWriteStream(part, { flags: resume ? 'a' : 'w' })
          const counter = new Transform({
            transform(chunk: Buffer, _enc, cb) {
              got += chunk.length
              arm()
              const now = Date.now()
              if (now - last > 150) {
                last = now
                onProgress(got, total)
              }
              cb(null, chunk)
            },
          })
          pipeline(res, counter, file)
            .then(() => {
              if (total > 0 && got + 1024 < total) {
                finish(new Error(`Download ended early (${formatBytes(got)} of ${formatBytes(total)})`))
                return
              }
              onProgress(got, total || got)
              finish()
            })
            .catch((err: unknown) => {
              finish(err instanceof Error ? err : new Error(String(err)))
            })
        },
      )
      const headersTimer = setTimeout(() => {
        req.destroy(new Error('Timed out waiting for VerseGuide'))
      }, IDLE_MS)
      req.on('response', () => clearTimeout(headersTimer))
      req.on('error', (err) => {
        clearTimeout(headersTimer)
        finish(err)
      })
      req.on('close', () => clearTimeout(headersTimer))
    }

    request(url, 0)
  })
}

const RETRYABLE = /stalled|ECONNRESET|ETIMEDOUT|EPIPE|ended early|socket hang up|ECONNABORTED|Timed out waiting|Could not resume|aborted/i

async function downloadFile(
  url: string,
  dest: string,
  onProgress: (got: number, total: number, note?: string) => void,
) {
  mkdirSync(path.dirname(dest), { recursive: true })
  const part = `${dest}.part`
  let last: Error | null = null
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      await downloadOnce(url, part, (got, total) => onProgress(got, total))
      if (!existsSync(part) || statSync(part).size < 100_000 || !looksLikeZip(part)) {
        try {
          unlinkSync(part)
        } catch {
          /* already gone */
        }
        throw new Error('VerseGuide did not return a texture archive')
      }
      try {
        unlinkSync(dest)
      } catch {
        /* new file */
      }
      renameSync(part, dest)
      return
    } catch (err) {
      last = err instanceof Error ? err : new Error(String(err))
      if (attempt === 4 || !RETRYABLE.test(last.message)) throw last
      if (/Could not resume/i.test(last.message)) {
        try {
          unlinkSync(part)
        } catch {
          /* already gone */
        }
      }
      const got = existsSync(part) ? statSync(part).size : 0
      onProgress(got, 0, `Connection dropped, resuming download (attempt ${attempt + 1} of 4)`)
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt))
    }
  }
  throw last ?? new Error('Download failed')
}

function isNetworkError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err)
  return /HTTP \d|ENOTFOUND|EAI_AGAIN|ECONN|CERT|stalled|getaddrinfo|ERR_NAME_NOT_RESOLVED|Could not reach|ended early|Too many redirects|did not return|incomplete|Unexpected download|Timed out waiting|aborted/i.test(
    message,
  )
}

function installBody(
  node: string,
  script: string,
  root: string,
  zipPath: string,
  dest: string,
  width: number,
  height: number,
  minBytes: number,
) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(node, [script, zipPath, dest, String(width), String(height)], {
      cwd: root,
      env: installerEnv(),
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let err = ''
    child.stderr.on('data', (chunk) => {
      err = (err + String(chunk)).slice(-2000)
    })
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        reject(new Error('Node.js was not found. Install Node.js and restart the overlay.'))
        return
      }
      reject(error)
    })
    child.on('close', (code) => {
      if (code === 0 && existsSync(dest) && statSync(dest).size > minBytes) resolve()
      else reject(new Error((err.trim() || `Installer exited ${code}`).slice(0, 280)))
    })
  })
}

function probeSharp(node: string, script: string, root: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(node, [script], {
      cwd: root,
      env: installerEnv(),
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let err = ''
    child.stderr.on('data', (chunk) => {
      err = (err + String(chunk)).slice(-500)
    })
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Texture installer did not start. Run npm install, then try again.'))
    }, 20_000)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      // Exit 2 is the usage check, which only runs after sharp loads.
      if (code === 2) resolve()
      else reject(new Error(err.trim() || 'Could not start the texture installer. Run npm install, then try again.'))
    })
  })
}

async function prepareInstaller() {
  const script = installerScript()
  if (!script) throw new Error('Texture installer is missing. Reinstall the overlay and try again.')
  const node = findNodeBin()
  if (!node) throw new Error('Node.js is required to install textures. Install Node.js, then restart the overlay.')
  const root = projectRootFor(script)
  await probeSharp(node, script, root)
  return { script, node, root }
}

function baseProgress(job: TextureJob, patch: Partial<HiResProgress>): HiResProgress {
  const readyCounts = counts()
  return {
    phase: 'downloading',
    tier: job,
    ready: countJob(job),
    total: BODIES.length,
    current: '',
    message: '',
    fraction: 0,
    bytes: 0,
    bytesTotal: 0,
    ...readyCounts,
    ...patch,
    liteReady: readyCounts.liteReady,
    hiReady: readyCounts.hiReady,
  }
}

export function resolveTextureFile(tier: string, name: string) {
  if (tier !== '2k' && tier !== '8k') return null
  const base = path.basename(name)
  if (!/^[\w.-]+$/.test(base)) return null
  const file = path.join(packDir(tier), base)
  return existsSync(file) ? pathToFileURL(file).toString() : null
}

export function resolveHiResPath(name: string) {
  return resolveTextureFile('8k', path.basename(name))
}

export async function ensureTexturePack(
  job: TextureJob,
  onProgress: (progress: HiResProgress) => void,
): Promise<HiResProgress> {
  if (running) return running
  const tiers = tiersOf(job)
  const label = jobLabel(job)
  running = (async () => {
    const emit = (next: HiResProgress) => {
      progress = next
      onProgress(next)
    }
    try {
      emit(
        baseProgress(job, {
          phase: 'downloading',
          message: `Starting ${label} download…`,
        }),
      )
      const installer = await prepareInstaller()
      const cacheDir = path.join(app.getPath('userData'), 'verseguide-zips')
      mkdirSync(cacheDir, { recursive: true })
      let failed = 0
      let fatal = ''

      for (let i = 0; i < BODIES.length; i++) {
        const body = BODIES[i]
        if (!body) continue
        const missing = tiers.filter((tier) => !bodyReady(body.id, tier))
        if (missing.length === 0) continue
        let zipPath: string | null = null
        try {
          zipPath = findZip(body.zip)
          if (!zipPath) {
            emit(
              baseProgress(job, {
                phase: 'downloading',
                current: body.id,
                message: `Downloading ${body.id} · ${i + 1}/${BODIES.length}`,
              }),
            )
            zipPath = path.join(cacheDir, body.zip)
            await downloadFile(zipUrl(body.zip), zipPath, (got, total, note) => {
              emit(
                baseProgress(job, {
                  phase: 'downloading',
                  current: body.id,
                  bytes: got,
                  bytesTotal: total,
                  fraction: total > 0 ? Math.min(1, got / total) : 0,
                  message:
                    note ??
                    (total > 0
                      ? `Downloading ${body.id} · ${formatBytes(got)} / ${formatBytes(total)} · ${i + 1}/${BODIES.length}`
                      : `Downloading ${body.id} · ${formatBytes(got)} · ${i + 1}/${BODIES.length}`),
                }),
              )
            })
          }

          for (const tier of missing) {
            const size = TIER_SIZE[tier]
            emit(
              baseProgress(job, {
                phase: 'installing',
                current: body.id,
                message: `Installing ${body.id} at ${size.label} · ${i + 1}/${BODIES.length}`,
              }),
            )
            await installBody(
              installer.node,
              installer.script,
              installer.root,
              zipPath,
              path.join(packDir(tier), `${body.id}.jpg`),
              size.width,
              size.height,
              size.minBytes,
            )
          }
          removeArchive(body.zip)
        } catch (err) {
          failed++
          const message = err instanceof Error ? err.message : String(err)
          console.error(`[textures] ${body.id}: ${message}`)
          emit(
            baseProgress(job, {
              phase: 'installing',
              current: body.id,
              message: `${body.id} failed: ${message}`,
            }),
          )
          if (isNetworkError(err) || /Node\.js|installer|npm install/i.test(message)) {
            fatal = message
            break
          }
        }
      }

      const readyCounts = counts()
      const ready = countJob(job)
      const done: HiResProgress = {
        phase: fatal || (failed > 0 && ready === 0) ? 'error' : 'done',
        tier: job,
        ready,
        total: BODIES.length,
        ...readyCounts,
        current: '',
        fraction: fatal ? 0 : 1,
        bytes: 0,
        bytesTotal: 0,
        message: fatal
          ? fatal
          : ready >= BODIES.length
            ? `${label} maps are ready. Credit: VerseGuide.`
            : failed
              ? `Installed ${ready} of ${BODIES.length}. ${failed} failed.`
              : `Installed ${ready} of ${BODIES.length}.`,
      }
      emit(done)
      return done
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`[textures] ${message}`)
      const readyCounts = counts()
      const failed: HiResProgress = {
        phase: 'error',
        tier: job,
        ready: countJob(job),
        total: BODIES.length,
        ...readyCounts,
        current: '',
        message,
        fraction: 0,
        bytes: 0,
        bytesTotal: 0,
      }
      emit(failed)
      return failed
    } finally {
      running = null
    }
  })()
  return running
}

export function ensureHiResTextures(onProgress: (progress: HiResProgress) => void) {
  return ensureTexturePack('8k', onProgress)
}
