import { OVERHEAD, CHUNK } from '../shared/limits.js'

export class RequestError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
  }
}

export const deny = (status, code) => { throw new RequestError(status, code) }
export const unavailable = () => deny(404, 'unavailable')

export const baseHeaders = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Content-Security-Policy': [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data: blob:",
    "font-src 'self'", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'",
  ].join('; '),
}

export function json(data, status = 200) {
  return Response.json(data, { status, headers: baseHeaders })
}

export async function readBytes(request, limit) {
  const rawLength = request.headers.get('Content-Length')
  if (rawLength && Number(rawLength) > limit) deny(413, 'size')
  const reader = request.body?.getReader()
  if (!reader) deny(400, 'empty')
  const parts = []
  let total = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    total += value.length
    if (total > limit) {
      await reader.cancel()
      deny(413, 'size')
    }
    parts.push(value)
  }
  const buffer = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    buffer.set(part, offset)
    offset += part.length
  }
  return buffer
}

export async function readInput(request, binary) {
  const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
  if (binary && type === 'application/octet-stream') return readBytes(request, CHUNK + OVERHEAD)
  if (binary || type !== 'application/json') deny(415, 'type')
  const bytes = await readBytes(request, 512)
  let body
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }
  catch { deny(400, 'format') }
  if (!body || typeof body !== 'object' || Array.isArray(body)) deny(400, 'format')
  return body
}

export async function fingerprint(raw) {
  if (typeof raw !== 'string' || !/^[\w-]{43}$/.test(raw)) deny(400, 'format')
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
}

// Cheap per-isolate guard. The storage ceiling is enforced separately in one atomic SQL statement.
const windows = new Map()
export function throttle(request, op) {
  const ip = request.headers.get('CF-Connecting-IP') || 'shared'
  const now = Date.now()
  let window = windows.get(ip)
  if (!window || window.end <= now) {
    if (windows.size >= 2048) windows.delete(windows.keys().next().value)
    window = { start: 0, claim: 0, chunks: 0, total: 0, end: now + 60_000 }
    windows.set(ip, window)
  }
  const scale = ip === 'shared' ? 12 : 1
  if (++window.total > 450 * scale ||
      (op === 'start' && ++window.start > 15 * scale) ||
      (op === 'claim' && ++window.claim > 45 * scale) ||
      ((op === 'read' || op === 'upload') && ++window.chunks > 300 * scale)) deny(429, 'rate')
}
