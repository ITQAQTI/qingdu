import { ALPHABET, CODE_LENGTH, OVERHEAD } from '../shared/limits.js'

const encoder = new TextEncoder()
const utf8 = str => encoder.encode(str)
const random = length => crypto.getRandomValues(new Uint8Array(length))

function base64url(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

// Uniformly sample a 32-symbol alphabet. 12 symbols provide 60 random bits.
export const newCode = () => Array.from(random(CODE_LENGTH), octet => ALPHABET[octet & 31]).join('')
export const proof = () => base64url(random(32))

export function normalizeCode(raw) {
  const value = raw.normalize('NFKC').toUpperCase().replace(/[\s-]/gu, '')
  if (value.length !== CODE_LENGTH || [...value].some(c => !ALPHABET.includes(c))) {
    throw new Error('请输入完整的 12 位取件码，注意区分字母和数字。')
  }
  return value
}

export function formatted(code) {
  return code.match(/.{1,4}/g)?.join(' ') ?? ''
}

export function parseCode(input, origin) {
  const text = input.trim()
  if (!/^https?:\/\//i.test(text)) return normalizeCode(text)
  let link
  try { link = new URL(text) } catch { throw new Error('请检查取件链接是否完整。') }
  if (link.origin !== origin || link.pathname !== '/' || !link.hash.startsWith('#r=')) {
    throw new Error('请粘贴本站生成的取件链接，或直接输入取件码。')
  }
  return normalizeCode(link.hash.slice(3))
}

export async function derive(code) {
  const material = await crypto.subtle.importKey('raw', utf8(normalizeCode(code)), 'PBKDF2', false, ['deriveBits'])
  const root = await crypto.subtle.deriveBits({
    name: 'PBKDF2', salt: utf8('qingdu/v1/one-time-pickup'), hash: 'SHA-256', iterations: 600_000,
  }, material, 256)
  const input = await crypto.subtle.importKey('raw', root, 'HKDF', false, ['deriveBits'])
  new Uint8Array(root).fill(0)
  const keys = new Uint8Array(await crypto.subtle.deriveBits({
    name: 'HKDF', hash: 'SHA-256', salt: utf8('qingdu/v1'), info: utf8('content-key|lookup-token'),
  }, input, 512))
  const key = await crypto.subtle.importKey('raw', keys.subarray(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const locator = base64url(keys.subarray(32))
  keys.fill(0)
  return { key, locator }
}

function params(iv, index, size) {
  return { name: 'AES-GCM', iv, tagLength: 128, additionalData: utf8(`qingdu/v1/${index}/${size}`) }
}

export async function seal(key, index, size, chunk) {
  const iv = random(12)
  const sealed = await crypto.subtle.encrypt(params(iv, index, size), key, chunk)
  const result = new Uint8Array(12 + sealed.byteLength)
  result.set(iv)
  result.set(new Uint8Array(sealed), 12)
  return result
}

export async function openPart(key, index, size, chunk) {
  const data = new Uint8Array(chunk)
  if (data.length < OVERHEAD) throw new Error('数据不完整，请重新接收。')
  try {
    return await crypto.subtle.decrypt(params(data.slice(0, 12), index, size), key, data.subarray(12))
  } catch {
    throw new Error('内容校验未通过。已停止接收，请让发送方重新发送。')
  }
}
