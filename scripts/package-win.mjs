/**
 * Builds the Windows app and zips it for a GitHub release:
 *   npm run package   ->   release/Citizen-Navigator-v<version>-win-x64.zip
 *
 * Only the built app and what the texture installer needs go in, so nothing else in the project folder can end up in the zip.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { packager } from '@electron/packager'

const root = path.resolve(import.meta.dirname, '..')
const release = path.join(root, 'release')
const stage = path.join(release, 'stage')
const { version, license } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const label = `Citizen-Navigator-v${version}-win-x64`

// The texture installer reads VerseGuide archives with adm-zip and resizes them with sharp.
const MODULES = ['adm-zip', 'sharp', '@img/colour', '@img/sharp-win32-x64', 'detect-libc', 'semver']

if (!existsSync(path.join(root, 'dist', 'index.html'))) throw new Error('Run npm run build first')
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
for (const item of ['dist', 'dist-electron', 'scripts/install-8k-body.mjs', ...MODULES.map((m) => `node_modules/${m}`)]) {
  cpSync(path.join(root, item), path.join(stage, item), {
    recursive: true,
    // Planet maps and other local pictures are not ours to hand out.
    filter: (file) => !/[\\/]dist[\\/]textures[\\/]bodies[\\/].+/.test(file),
  })
}
// The name decides the settings folder, so it stays the same as in development.
writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: 'sc-nav-overlay', version, license, main: 'dist-electron/main.js' }, null, 2))

const [folder] = await packager({
  dir: stage,
  out: release,
  name: 'Citizen-Navigator',
  platform: 'win32',
  arch: 'x64',
  icon: path.join(root, 'public', 'app-icon.ico'),
  electronVersion: JSON.parse(readFileSync(path.join(root, 'node_modules/electron/package.json'), 'utf8')).version,
  overwrite: true,
  prune: false,
  // The texture installer runs as its own process and has to find these files on disk.
  asar: false,
  appCopyright: 'MIT License, DayMan84. Unofficial Star Citizen fan project.',
  win32metadata: { CompanyName: 'DayMan84', FileDescription: 'Citizen-Navigator', ProductName: 'Citizen-Navigator' },
})
// Electron's own LICENSE is already there, so the app's gets a different name.
cpSync(path.join(root, 'LICENSE'), path.join(folder, 'LICENSE-Citizen-Navigator.txt'))
rmSync(stage, { recursive: true, force: true })

const zip = path.join(release, `${label}.zip`)
rmSync(zip, { force: true })
// Windows' own tar writes zip files. Git's tar, which may come first on PATH, does not.
execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', release, path.basename(folder)], { stdio: 'inherit' })
console.log(`${zip} (${Math.round(statSync(zip).size / 1024 / 1024)} MB)`)
