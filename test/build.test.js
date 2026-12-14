import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { localBindings } from '../scripts/memory.mjs'
import '../scripts/build.mjs'

const { default: site } = await import('../dist/server/index.js')
const origin = 'https://qingdu.example'
const send = (path, init = {}) => site.fetch(new Request(origin + path, init), {}, {})
const textOf = async path => (await send(path)).text()

test('built Worker serves all of its UI assets without third-party scripts or missing icons', async () => {
  const source = await readFile(new URL('../public/index.html', import.meta.url), 'utf8')
  const html = await textOf('/')
  assert.equal(html, source)
  const local = new Set(Array.from(html.matchAll(/(?:href|src)="(\/[^"]+)"/g), m => m[1]))
  for (const path of ['/app.js', '/main.css', '/boat.svg', '/sea.svg', '/folder.svg']) {
    assert.ok(local.has(path), path)
  }
  assert.doesNotMatch(html, /<script[^>]*src="https?:/i)
  const sprite = await textOf('/icons.svg')
  for (const [, id] of html.matchAll(/data-icon="([^"]+)"/g)) {
    assert.ok(sprite.includes('id="' + id + '"'), id)
  }
  for (const id of ['cross', 'download', 'file']) assert.ok(sprite.includes('id="' + id + '"'), id)
  const urls = [...local, '/icons.svg']
  for (const path of urls) {
    const res = await send(path)
    assert.equal(res.status, 200, path)
    assert.ok((await res.text()).length > 0)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  }
  assert.match((await send('/app.js')).headers.get('content-type'), /javascript/)
  assert.match((await send('/main.css')).headers.get('content-type'), /text\/css/)
  assert.match((await send('/icons.svg')).headers.get('content-type'), /image\/svg\+xml/)
})

test('built entry supports HEAD, denies cross-site embedding, and exposes only bundled paths', async () => {
  const res = await send('/', { method: 'HEAD' })
  assert.equal(res.status, 200)
  assert.equal(await res.text(), '')
  const csp = res.headers.get('content-security-policy')
  assert.match(csp, /script-src 'self'/)
  assert.match(csp, /frame-ancestors 'none'/)
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/)
  for (const path of ['/server/worker.js', '/public/index.html', '/api/unknown', '/index.js.map']) {
    assert.equal((await send(path)).status, 404)
  }
  const noStorage = await send('/api/start', { method: 'POST', headers: { Origin: origin } })
  assert.equal(noStorage.status, 503)
  assert.deepEqual(await noStorage.json(), { error: 'offline' })
})

test('a normal home visit sweeps expired storage without calling a scheduled job', async t => {
  const { env, sql, objects } = localBindings()
  t.after(() => sql.close())
  sql.exec("INSERT INTO parcels (id, batch, owner, bytes, ttl, parts, expires) VALUES ('k','x','u',8,600,1,1)")
  objects.set('v1/x/0', new Uint8Array(36))
  const tasks = []
  const page = await site.fetch(new Request(origin), env, { waitUntil: task => tasks.push(task) })
  assert.equal(page.status, 200)
  await Promise.all(tasks)
  assert.equal(objects.size, 0)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM parcels').get().n, 0)
})
