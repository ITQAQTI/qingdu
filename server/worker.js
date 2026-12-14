import { RequestError, baseHeaders, deny, fingerprint, json, readInput, throttle } from './http.js'
import { claim, end, finish, read, release, start, status, sweep, upload } from './parcels.js'

const actions = new Set(['start', 'upload', 'finish', 'claim', 'read', 'received', 'withdraw', 'release', 'status'])
let lastSweep = 0

async function route(request, env, ctx, getAsset) {
  const url = new URL(request.url)
  const now = Date.now()
  const method = request.method
  if (!url.pathname.startsWith('/api/')) {
    const asset = getAsset(url.pathname)
    if (!asset || !['GET', 'HEAD'].includes(method)) deny(404, 'not_found')
    if (url.pathname === '/' && now - lastSweep > 60_000 && env.DB && env.BUCKET) {
      lastSweep = now
      ctx.waitUntil(sweep(env, now).catch(() => {}))
    }
    return new Response(method === 'HEAD' ? null : asset.body, {
      headers: { ...baseHeaders, 'Content-Type': asset.type },
    })
  }
  const op = url.pathname.slice(5)
  if (url.search || !actions.has(op)) deny(404, 'not_found')
  if (method !== 'POST') deny(405, 'method')
  if (request.headers.get('Origin') !== url.origin) deny(403, 'origin')
  if (!env.DB || !env.BUCKET) deny(503, 'offline')
  throttle(request, op)
  const id = await fingerprint(request.headers.get('X-QD-Locator'))
  const secret = await fingerprint(request.headers.get('X-QD-Proof'))
  const auth = { id, secret, now }
  const body = await readInput(request, op === 'upload')
  switch (op) {
    case 'start':
      await sweep(env, now).catch(() => {})
      return start(env, auth, body)
    case 'upload': {
      const index = request.headers.get('X-QD-Part')
      if (!/^\d{1,3}$/.test(index ?? '')) deny(400, 'format')
      return upload(env, auth, Number(index), body)
    }
    case 'finish': return finish(env, auth)
    case 'claim': return claim(env, auth)
    case 'read': return read(env, auth, body.index)
    case 'received': return end(env, auth, true, ctx)
    case 'withdraw': return end(env, auth, false, ctx)
    case 'release': return release(env, auth)
    case 'status': return status(env, auth)
  }
}

export function createWorker(getAsset) {
  return {
    async fetch(request, env, ctx) {
      try { return await route(request, env, ctx, getAsset) }
      catch (err) {
        if (err instanceof RequestError) return json({ error: err.message }, err.status)
        return json({ error: 'temporary' }, 503)
      }
    },
  }
}
