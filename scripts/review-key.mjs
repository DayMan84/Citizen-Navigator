// Makes the key that lets this PC approve players' places. Run it on the PC of the map's owner, signed in to Cloudflare:
//   node scripts/review-key.mjs
// The key goes to Cloudflare as a secret and to the app, and is never shown. Running it again makes the old key useless.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const folder = path.join(process.env.APPDATA ?? '', 'sc-nav-overlay')
if (!process.env.APPDATA || !fs.existsSync(folder)) {
  console.error('Start the app once on this PC first, so that it has a settings folder.')
  process.exit(1)
}
const key = randomBytes(32).toString('base64url')
const sent = spawnSync('npx wrangler secret put REVIEW_KEY', {
  cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), '../server'), input: key, shell: true, stdio: ['pipe', 'inherit', 'inherit'],
})
if (sent.status !== 0) {
  console.error('Cloudflare did not take the key, so nothing was changed. Sign in with: npx wrangler login')
  process.exit(1)
}
fs.writeFileSync(path.join(folder, 'review-key.new'), key, { mode: 0o600 })
console.log('Done. Restart the app: Bookmarks > Missing locations now has the list to review.')
