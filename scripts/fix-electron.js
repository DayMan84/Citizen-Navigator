/**
 * Ensures the Electron binary is extracted. Some Windows npm setups skip
 * postinstall or fail to unpack it, so this downloads and unpacks it again.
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

  // Windows' own tar reads zip files. The extract-zip package can stop part way on newer Node versions without an error.
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-x', '-f', zipPath, '-C', dist], { stdio: 'inherit' })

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
