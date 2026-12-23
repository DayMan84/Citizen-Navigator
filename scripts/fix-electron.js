/**
 * Ensures the Electron binary is extracted. Some Windows npm setups skip
 * postinstall / fail extract-zip; this falls back to PowerShell Expand-Archive.
 */
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { downloadArtifact } = require('@electron/get')

const electronRoot = path.join(__dirname, '..', 'node_modules', 'electron')
const dist = path.join(electronRoot, 'dist')
const exe = path.join(dist, 'electron.exe')
const pathTxt = path.join(electronRoot, 'path.txt')

async function main() {
  if (process.platform !== 'win32') return
  if (fs.existsSync(exe) && fs.existsSync(pathTxt)) {
    console.log('Electron binary OK')
    return
  }

  const { version } = require(path.join(electronRoot, 'package.json'))
  console.log('Repairing Electron', version)

  const zipPath = await downloadArtifact({
    version,
    artifactName: 'electron',
    force: false,
    platform: process.platform,
    arch: process.arch,
  })

  fs.rmSync(dist, { recursive: true, force: true })
  fs.mkdirSync(dist, { recursive: true })

  try {
    const extract = require('extract-zip')
    await extract(zipPath, { dir: dist })
  } catch (err) {
    console.warn('extract-zip failed, using Expand-Archive', err.message)
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${dist.replace(/'/g, "''")}' -Force`,
      ],
      { stdio: 'inherit' },
    )
  }

  if (!fs.existsSync(exe)) {
    throw new Error('electron.exe missing after extract')
  }

  fs.writeFileSync(pathTxt, 'electron.exe')
  console.log('Electron binary repaired')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
