/**
 * Prints what CHANGELOG.md says about one version, for its GitHub release:
 *   node scripts/release-notes.mjs v0.3.0
 * Stops when the tag and package.json disagree, because installed copies compare the two.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const tag = process.argv[2]
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
if (tag !== `v${version}`) throw new Error(`The tag is ${tag}, but package.json has version ${version}`)
const part = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replace(/\r/g, '').split(/^## /m).find((p) => p.split(/\s/)[0] === version)
if (!part) throw new Error(`CHANGELOG.md has nothing about ${version}`)
console.log(part.slice(part.indexOf('\n')).trim())
