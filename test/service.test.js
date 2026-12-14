import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createWorker } from '../server/worker.js'
import { localBindings } from '../scripts/memory.mjs'
import { sweep } from '../server/parcels.js'
import { send, receive, withdraw, status } from '../client/transport.js'
import { derive, proof } from '../client/crypto.js'
import { CHUNK, WIRE_LIMIT, OVERHEAD } from '../shared/limits.js'

const url = 'https://qingdu.example'

function lab(t) {
  const { env, objects, sql } = localBindings()
  const worker = createWorker(() => null)
  const pending = new Set()
  const waitUntil = async operation => {
    pending.add(operation)
    try { await operation } finally { pending.delete(operation) }
  }
  const flush = () => Promise.all([...pending])
  t.after(async () => { await flush(); sql.close() })
  const fetchDemo = (path, init = {}) => worker.fetch(new Request(new URL(path, url), {
    ...init, headers: { origin: url, ...init.headers },
  }), env, { waitUntil })
  t.mock.method(globalThis, 'fetch', fetchDemo)
  async function call(op, auth, data = {}, more = {}) {
    const binary = data instanceof Uint8Array
    return fetchDemo('/api/' + op, {
      method: 'POST',
      headers: {
        'Content-Type': binary ? 'application/octet-stream' : 'application/json',
        'X-QD-Locator': auth.locator, 'X-QD-Proof': auth.proof, ...more,
      },
      body: binary ? data : JSON.stringify(data),
    })
  }
  return { env, objects, sql, flush, call }
}

const shipText = (text = '临时内容') => send({ files: [], text, ttl: 600 })

test('a multi-part transfer round-trips binary, Unicode and filenames with no plaintext at rest', async t => {
  const { objects, sql, flush } = lab(t)
  const original = randomBytes(CHUNK * 2 + 17)
  const files = [new File([original], '私人素材 ☁.bin'), new File(['文稿'], '笔记.md')]
  const text = '不应该以明文存储的一段文字'
  const { auth, code } = await send({ files, text, ttl: 1800 })
  assert.equal(objects.size, 3)
  const record = JSON.stringify(sql.prepare('SELECT * FROM parcels').get())
  for (const token of [text, code, auth.locator, auth.proof, files[0].name]) assert.ok(!record.includes(token))
  for (const blob of objects.values()) {
    assert.ok(!Buffer.from(blob).includes(text))
    assert.ok(!Buffer.from(blob).includes(files[0].name))
  }
  const parcel = await receive({ code })
  assert.equal(parcel.confirmed, true)
  assert.equal(parcel.text, text)
  assert.equal(parcel.files[0].name, files[0].name)
  assert.deepEqual(Buffer.from(await parcel.files[0].data.arrayBuffer()), original)
  assert.equal(await parcel.files[1].data.text(), '文稿')
  await flush()
  assert.equal(objects.size, 0)
  assert.equal((await status(auth)).phase, 'done')
  await assert.rejects(receive({ code }), err => err.code === 'unavailable')
})

test('only the owner can revoke and a revoked code cannot be used', async t => {
  const { objects, flush } = lab(t)
  const { code, auth } = await shipText()
  await assert.rejects(withdraw({ ...auth, proof: proof() }))
  assert.equal((await status(auth)).phase, 'ready')
  await withdraw(auth)
  await flush()
  assert.equal(objects.size, 0)
  assert.equal((await status(auth)).phase, 'revoked')
  await assert.rejects(receive({ code }))
})

test('competing readers cannot take the same delivery, stale leases can be reclaimed', async t => {
  const { call, sql } = lab(t)
  const { auth } = await shipText()
  const devices = [proof(), proof()].map(secret => ({ locator: auth.locator, proof: secret }))
  const result = await Promise.all(devices.map(key => call('claim', key)))
  assert.deepEqual(result.map(r => r.status).sort(), [200, 409])
  const winner = devices[result.findIndex(r => r.ok)]
  const other = devices.find(x => x !== winner)
  assert.equal((await call('read', other, { index: 0 })).status, 404)
  assert.equal((await call('received', other)).status, 404)
  assert.equal((await status(auth)).phase, 'receiving')
  sql.exec('UPDATE parcels SET lease = 1')
  assert.equal((await call('claim', other)).status, 200)
  assert.equal((await call('read', winner, { index: 0 })).status, 404)
  await call('release', other)
  assert.equal((await status(auth)).phase, 'ready')
})

test('expired data is unreadable even before physical cleanup, failed cleanup is retried', async t => {
  const { env, objects, sql } = lab(t)
  const { code, auth } = await shipText()
  sql.exec('UPDATE parcels SET expires = 1')
  await assert.rejects(receive({ code }))
  assert.equal((await status(auth)).phase, 'expired')
  const erase = env.BUCKET.delete
  env.BUCKET.delete = async () => { throw new Error('temporary') }
  await assert.rejects(sweep(env, Date.now()))
  assert.equal(objects.size, 1)
  env.BUCKET.delete = erase
  await sweep(env, Date.now())
  assert.equal(objects.size, 0)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM parcels').get().n, 0)
})

test('tampered content is never acknowledged and can be explicitly withdrawn', async t => {
  const { objects } = lab(t)
  const { code, auth } = await shipText()
  objects.values().next().value[12] ^= 1
  await assert.rejects(receive({ code }), /校验/)
  await withdraw(auth)
})

test('the service rejects invalid bodies, missing headers, cross-origin and oversize requests', async t => {
  const { call } = lab(t)
  const auth = { locator: proof(), proof: proof() }
  assert.equal((await call('start', auth, { ttl: 300, bytes: 80 })).status, 400)
  assert.equal((await call('start', auth, { ttl: 600, bytes: WIRE_LIMIT + 1 })).status, 400)
  assert.equal((await call('claim', auth, {}, { origin: 'https://another.example' })).status, 403)
  assert.equal((await call('claim', auth, {}, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await call('start', auth, { x: 'x'.repeat(513) })).status, 413)
  assert.equal((await call('claim', { ...auth, proof: '' })).status, 400)
  assert.equal((await fetch('/api/read')).status, 405)
  assert.equal((await fetch('/api/read?cipher=1')).status, 404)
})

test('retries are idempotent, incomplete uploads are hidden and only valid parts can be added', async t => {
  const { call, objects } = lab(t)
  const auth = { locator: proof(), proof: proof() }
  const params = { ttl: 600, bytes: 50 }
  assert.equal((await call('start', auth, params)).status, 201)
  assert.equal((await call('start', auth, params)).status, 200)
  assert.equal((await call('claim', auth)).status, 404)
  assert.equal((await call('finish', auth)).status, 409)
  const binary = randomBytes(50 + OVERHEAD)
  const headers = { 'X-QD-Part': '0' }
  assert.equal((await call('upload', auth, binary, { 'X-QD-Part': '1' })).status, 409)
  assert.equal((await call('upload', auth, binary.slice(1), headers)).status, 400)
  assert.equal((await call('upload', auth, binary, headers)).status, 200)
  assert.equal((await call('upload', auth, randomBytes(binary.length), headers)).status, 200)
  assert.deepEqual(Buffer.from(objects.values().next().value), binary)
  const first = await (await call('finish', auth)).json()
  const second = await (await call('finish', auth)).json()
  assert.equal(first.expires, second.expires)
})

test('a receiving device cannot derive owner privileges', async t => {
  lab(t)
  const { code } = await shipText()
  const { locator } = await derive(code)
  await assert.rejects(status({ locator, proof: proof() }))
  await assert.rejects(withdraw({ locator, proof: proof() }))
  const result = await receive({ code })
  assert.equal(result.text, '临时内容')
})

test('an interrupted receive releases the lease and keeps the original bundle intact', async t => {
  const { sql, objects } = lab(t)
  const source = randomBytes(CHUNK + 35)
  const { code } = await send({ files: [new File([source], 'data.bin')], text: '', ttl: 600 })
  const stop = new AbortController()
  await assert.rejects(receive({
    code,
    signal: stop.signal,
    progress: () => stop.abort(),
  }), err => err.name === 'AbortError')
  const unlocked = () => sql.prepare('SELECT claim FROM parcels').get().claim === null
  for (let i = 0; i < 40 && !unlocked(); i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(unlocked(), true)
  assert.equal(objects.size, 2)
  const result = await receive({ code })
  assert.equal(result.confirmed, true)
  assert.deepEqual(Buffer.from(await result.files[0].data.arrayBuffer()), source)
})

test('a missing server acknowledgment does not discard an already verified local copy', async t => {
  const { objects } = lab(t)
  const { code, auth } = await shipText('work in progress')
  const originalFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', (path, init) => path === '/api/received'
    ? Response.json({ error: 'unavailable' }, { status: 404 })
    : originalFetch(path, init))
  const result = await receive({ code })
  assert.equal(result.confirmed, false)
  assert.equal(result.text, 'work in progress')
  assert.equal(objects.size, 1)
  await withdraw(auth)
})

test('a lost upload response retries the same ciphertext without storing a duplicate', async t => {
  const { objects } = lab(t)
  const originalFetch = globalThis.fetch
  const attempts = []
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    const response = await originalFetch(path, init)
    if (path === '/api/upload') {
      attempts.push(Buffer.from(init.body))
      if (attempts.length === 1) throw new TypeError('synthetic interruption')
    }
    return response
  })
  const { code } = await shipText()
  assert.equal(attempts.length, 2)
  assert.deepEqual(attempts[0], attempts[1])
  assert.equal(objects.size, 1)
  assert.equal((await receive({ code })).confirmed, true)
})

test('revocation stops further reads under a live claim, even when object deletion fails', async t => {
  const { env, call, objects, flush } = lab(t)
  const { auth } = await shipText()
  const device = { locator: auth.locator, proof: proof() }
  assert.equal((await call('claim', device)).status, 200)
  const erase = env.BUCKET.delete
  env.BUCKET.delete = async () => { throw new Error('unavailable storage') }
  assert.equal((await withdraw(auth)).phase, 'revoked')
  await flush()
  assert.equal(objects.size, 1)
  assert.equal((await call('read', device, { index: 0 })).status, 404)
  assert.equal((await call('received', device)).status, 404)
  env.BUCKET.delete = erase
  await sweep(env, Date.now())
  assert.equal(objects.size, 0)
})

test('unfinished uploads count towards the reservation ceiling until they are cleared', async t => {
  const { call, flush, sql } = lab(t)
  const params = { ttl: 3600, bytes: WIRE_LIMIT }
  const create = () => ({ locator: proof(), proof: proof() })
  const keys = Array.from({ length: 16 }, create)
  for (const key of keys.slice(0, 15)) assert.equal((await call('start', key, params)).status, 201)
  const rejected = await call('start', keys[15], params)
  assert.equal(rejected.status, 503)
  assert.equal((await rejected.json()).error, 'capacity')
  await withdraw(keys[0])
  await flush()
  assert.equal((await call('start', keys[15], params)).status, 201)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM parcels WHERE dirty = 1').get().n, 15)
})
