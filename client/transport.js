import { newCode, proof, derive, seal, openPart } from './crypto.js'
import { pack, unpack } from './package.js'
import { CHUNK, WIRE_LIMIT, OVERHEAD, partSize } from '../shared/limits.js'

const messages = {
  unavailable: '未找到这份内容。请检查取件码，或确认它没有过期、被接收或撤回。',
  busy: '另一台设备正在接收。若接收已中断，请在 2 分钟后重试。',
  origin: '请从轻渡的原始网址打开页面。',
  size: '数据大小不符，请重新选择文件。',
  rate: '操作过于频繁，请稍等一分钟再试。',
  capacity: '临时存储空间繁忙，请稍后再试。',
  missing: '部分数据暂时无法读取，请重新接收。',
  offline: '传输服务暂时不可用，请稍后重试。',
  sequence: '传输进度不一致，请重新发送。',
  temporary: '网络或服务暂时不可用，请检查连接后重试。',
}

export class TransferError extends Error {
  constructor(code) {
    super(messages[code] ?? messages.temporary)
    this.code = code
  }
}

async function request(op, auth, { data = {}, index, signal, retries = 2 } = {}) {
  const binary = op === 'upload'
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted()
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, binary || op === 'read' ? 55_000 : 18_000)
    try {
      const headers = {
        'Content-Type': binary ? 'application/octet-stream' : 'application/json',
        'X-QD-Locator': auth.locator,
        'X-QD-Proof': auth.proof,
      }
      if (binary) headers['X-QD-Part'] = String(index)
      const res = await fetch('/api/' + op, {
        method: 'POST', headers, body: binary ? data : JSON.stringify(data),
        signal: controller.signal, redirect: 'error', credentials: 'omit', cache: 'no-store',
      })
      if (res.ok) return op === 'read' ? await res.arrayBuffer() : await res.json()
      const body = await res.json().catch(() => ({}))
      throw new TransferError(body.error ?? 'temporary')
    } catch (err) {
      signal?.throwIfAborted()
      if (err instanceof TransferError && !['temporary', 'missing'].includes(err.code)) throw err
      if (attempt >= retries) throw err instanceof TransferError ? err : new TransferError('temporary')
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    await new Promise(resolve => setTimeout(resolve, 450 * 2 ** attempt))
  }
}

export const status = auth => request('status', auth, { retries: 0 })
export const withdraw = auth => request('withdraw', auth)

export async function send({ files, text, ttl, signal, progress }) {
  const body = pack(files, text)
  const code = newCode()
  const { key, locator } = await derive(code)
  const auth = { locator, proof: proof() }
  signal?.throwIfAborted()
  try {
    const { next } = await request('start', { ...auth }, { data: { bytes: body.size, ttl }, signal })
    const parts = Math.ceil(body.size / CHUNK)
    for (let index = next; index < parts; index++) {
      signal?.throwIfAborted()
      const start = index * CHUNK
      const bytes = await body.slice(start, start + CHUNK).arrayBuffer()
      const data = await seal(key, index, body.size, bytes)
      await request('upload', auth, { data, index, signal })
      progress?.(Math.min(body.size, start + CHUNK), body.size)
    }
    const receipt = await request('finish', auth, { signal })
    return { ...receipt, code, auth }
  } catch (err) {
    request('withdraw', auth, { retries: 1 }).catch(() => {})
    throw err
  }
}

export async function receive({ code, signal, progress }) {
  const { key, locator } = await derive(code)
  const auth = { locator, proof: proof() }
  signal?.throwIfAborted()
  let claimed = false
  try {
    const { bytes } = await request('claim', auth, { signal })
    claimed = true
    if (!Number.isSafeInteger(bytes) || bytes < 5 || bytes > WIRE_LIMIT) throw new TransferError('size')
    const chunks = []
    for (let index = 0; index < Math.ceil(bytes / CHUNK); index++) {
      const ciphertext = await request('read', auth, { data: { index }, signal })
      if (ciphertext.byteLength !== partSize(bytes, index) + OVERHEAD) throw new TransferError('size')
      const plaintext = await openPart(key, index, bytes, ciphertext)
      chunks.push(new Blob([plaintext]))
      progress?.(Math.min(bytes, (index + 1) * CHUNK), bytes)
    }
    const content = await unpack(new Blob(chunks))
    signal?.throwIfAborted()
    // Once the read is acknowledged, the browser holds the only copy available to this recipient.
    const receipt = await request('received', auth).catch(() => null)
    return { ...content, confirmed: receipt?.phase === 'done' }
  } catch (err) {
    if (claimed) request('release', auth, { retries: 0 }).catch(() => {})
    throw err
  }
}
