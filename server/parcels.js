import { CHUNK, MiB, OVERHEAD, WIRE_LIMIT, LIFETIMES, partSize } from '../shared/limits.js'
import { baseHeaders, deny, json, unavailable } from './http.js'

const UPLOAD_MS = 20 * 60_000
const LEASE_MS = 120_000
const RESERVED_BYTES = 768 * MiB
const MAX_ACTIVE = 256
const keyFor = (batch, index) => `v1/${batch}/${index}`
const validIndex = (i, n) => Number.isInteger(i) && i >= 0 && i < n
const info = (p, now) => ({ bytes: p.bytes, expires: p.expires, remaining: Math.max(0, p.expires - now) })

// Authorize each read with D1, even if deleting the corresponding ciphertext must be retried.
async function purge(env, row) {
  const keys = Array.from({ length: row.parts }, (_, index) => keyFor(row.batch, index))
  await env.BUCKET.delete(keys)
  await env.DB.prepare('UPDATE parcels SET dirty = 0 WHERE batch = ?').bind(row.batch).run()
}

export async function sweep(env, now) {
  const db = env.DB
  const pending = await db.prepare(`SELECT batch, parts FROM parcels
    WHERE dirty = 1 AND (expires <= ? OR phase IN ('done','revoked'))
    ORDER BY expires LIMIT 4`).bind(now).all()
  for (const row of pending.results) await purge(env, row)
  await db.prepare(`DELETE FROM parcels WHERE batch IN (
    SELECT batch FROM parcels WHERE expires <= ? AND dirty = 0 LIMIT 128)`).bind(now).run()
}

export async function start(env, { id, secret, now }, { bytes, ttl }) {
  if (!Number.isSafeInteger(bytes) || bytes < 5 || bytes > WIRE_LIMIT || !LIFETIMES.includes(ttl)) {
    deny(400, 'format')
  }
  const db = env.DB
  const old = await db.prepare('SELECT * FROM parcels WHERE id = ? AND owner = ?').bind(id, secret).first()
  if (old && old.phase === 'writing' && old.expires > now && old.bytes === bytes && old.ttl === ttl) {
    return json({ next: old.cursor })
  }
  const parts = Math.ceil(bytes / CHUNK)
  const result = await db.prepare(`INSERT OR IGNORE INTO parcels (id, batch, owner, bytes, ttl, parts, expires)
    SELECT ?, ?, ?, ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM parcels WHERE dirty = 1) < ?
    AND (SELECT COALESCE(SUM(bytes), 0) FROM parcels WHERE dirty = 1) <= ?`)
    .bind(id, crypto.randomUUID(), secret, bytes, ttl, parts, now + UPLOAD_MS, MAX_ACTIVE, RESERVED_BYTES - bytes).run()
  if (!result.meta.changes) deny(503, 'capacity')
  return json({ next: 0 }, 201)
}

export async function upload(env, { id, secret, now }, index, binary) {
  const db = env.DB
  const row = await db.prepare(`SELECT * FROM parcels
    WHERE id = ? AND owner = ? AND phase = 'writing' AND expires > ?`).bind(id, secret, now).first()
  if (!row) unavailable()
  if (!validIndex(index, row.parts) || index > row.cursor) deny(409, 'sequence')
  if (binary.length !== partSize(row.bytes, index) + OVERHEAD) deny(400, 'size')
  if (index < row.cursor) return json({ next: row.cursor })
  const path = keyFor(row.batch, index)
  // Conditional creation prevents a duplicate delivery from replacing an accepted chunk.
  await env.BUCKET.put(path, binary, {
    onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/octet-stream' },
  })
  const saved = await db.prepare(`UPDATE parcels SET cursor = cursor + 1
    WHERE batch = ? AND cursor = ? AND phase = 'writing' AND expires > ?`)
    .bind(row.batch, index, Date.now()).run()
  if (!saved.meta.changes) {
    const current = await db.prepare('SELECT cursor, phase, expires FROM parcels WHERE batch = ?').bind(row.batch).first()
    if (!current || current.expires <= Date.now() || ['revoked', 'done'].includes(current.phase)) {
      await env.BUCKET.delete(path)
      unavailable()
    }
    if (current.cursor <= index) deny(409, 'sequence')
  }
  return json({ next: index + 1 })
}

export async function finish(env, { id, secret, now }) {
  const row = await env.DB.prepare(`UPDATE parcels SET
    expires = CASE WHEN phase = 'writing' THEN ? + ttl * 1000 ELSE expires END, phase = 'ready'
    WHERE id = ? AND owner = ? AND cursor = parts AND expires > ? AND phase IN ('writing','ready')
    RETURNING bytes, expires`).bind(now, id, secret, now).first()
  if (!row) deny(409, 'sequence')
  return json(info(row, now))
}

export async function claim(env, { id, secret, now }) {
  // A competing device cannot enter a live lease. Retries with the same secret are idempotent.
  const row = await env.DB.prepare(`UPDATE parcels SET claim = ?, lease = MIN(expires, ?)
    WHERE id = ? AND phase = 'ready' AND expires > ? AND (claim IS NULL OR claim = ? OR lease <= ?)
    RETURNING bytes, expires`).bind(secret, now + LEASE_MS, id, now, secret, now).first()
  if (!row) {
    const busy = await env.DB.prepare(`SELECT 1 FROM parcels
      WHERE id = ? AND phase = 'ready' AND expires > ? AND lease > ?`).bind(id, now, now).first()
    if (busy) deny(409, 'busy')
    unavailable()
  }
  return json(info(row, now))
}

export async function read(env, { id, secret, now }, index) {
  const row = await env.DB.prepare(`UPDATE parcels SET lease = MIN(expires, ?)
    WHERE id = ? AND claim = ? AND phase = 'ready' AND lease > ? AND expires > ?
    RETURNING batch, parts, bytes`).bind(now + LEASE_MS, id, secret, now, now).first()
  if (!row) unavailable()
  if (!validIndex(index, row.parts)) deny(400, 'format')
  const obj = await env.BUCKET.get(keyFor(row.batch, index))
  if (!obj || obj.size !== partSize(row.bytes, index) + OVERHEAD) deny(503, 'missing')
  return new Response(obj.body, { headers: {
    ...baseHeaders, 'Content-Type': 'application/octet-stream', 'Content-Length': String(obj.size),
  } })
}

export async function release(env, { id, secret }) {
  await env.DB.prepare(`UPDATE parcels SET claim = NULL, lease = NULL
    WHERE id = ? AND claim = ? AND phase = 'ready'`).bind(id, secret).run()
  return json({ ok: true })
}

export async function end(env, { id, secret, now }, picked, ctx) {
  const phase = picked ? 'done' : 'revoked'
  const row = picked
    ? await env.DB.prepare(`UPDATE parcels SET phase = 'done'
        WHERE id = ? AND claim = ? AND ((phase = 'ready' AND lease > ? AND expires > ?) OR phase = 'done')
        RETURNING batch, parts, dirty`).bind(id, secret, now, now).first()
    : await env.DB.prepare(`UPDATE parcels SET phase = 'revoked'
        WHERE id = ? AND owner = ? AND phase IN ('writing','ready','revoked')
        RETURNING batch, parts, dirty`).bind(id, secret).first()
  if (!row) unavailable()
  if (row.dirty) ctx.waitUntil(purge(env, row).catch(() => {}))
  return json({ phase })
}

export async function status(env, { id, secret, now }) {
  const row = await env.DB.prepare(`SELECT bytes, expires, phase, lease FROM parcels
    WHERE id = ? AND owner = ?`).bind(id, secret).first()
  if (!row) unavailable()
  const phase = row.expires <= now ? 'expired'
    : row.phase === 'ready' && row.lease > now ? 'receiving' : row.phase
  return json({ ...info(row, now), phase })
}
