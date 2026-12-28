import { handle, type Database } from './api'

type Context = { waitUntil(work: Promise<unknown>): void }
/** Everyone asks for the same list, so one answer serves them all for this long. */
const SHARE_S = 30

/** Entry point for Cloudflare Workers, with a D1 database bound as DB. */
export default {
  async fetch(request: Request, env: { DB: Database; /** Set with `wrangler secret`, never in a file. */ REVIEW_KEY?: string }, ctx: Context): Promise<Response> {
    try {
      if (request.method !== 'GET') return await handle(request, env.DB, Date.now(), env.REVIEW_KEY)
      const cache = (caches as unknown as { default: Cache }).default
      const hit = await cache.match(request)
      if (hit) return hit
      const fresh = await handle(request, env.DB)
      if (!fresh.ok) return fresh
      const kept = new Response(fresh.body, fresh)
      kept.headers.set('cache-control', `public, max-age=${SHARE_S}`)
      ctx.waitUntil(cache.put(request, kept.clone()))
      return kept
    } catch (err) {
      console.error(err)
      return new Response('{"error":"Unavailable"}', { status: 503, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' } })
    }
  },
}
