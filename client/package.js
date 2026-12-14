import { FILE_LIMIT, HEADER_LIMIT, MAX_COUNT, MAX_TEXT, WIRE_LIMIT } from '../shared/limits.js'

function safeName(name, used) {
  let base = String(name).normalize('NFC')
    .replace(/[\\\/:*?"<>|\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, '_')
    .trim().replace(/[. ]+$/g, '')
  if (!base) base = '未命名文件'
  if (/^(?:con|prn|aux|nul|com\d|lpt\d|__proto__|constructor|prototype)(?:\.|$)/i.test(base)) base = '_' + base
  const dot = base.lastIndexOf('.')
  const ext = dot > 0 && base.length - dot <= 16 ? base.slice(dot) : ''
  let title = ext ? base.slice(0, dot) : base
  const encoder = new TextEncoder()
  const chars = Array.from(title).slice(0, 200)
  while (encoder.encode(chars.join('') + ext).length > 225) chars.pop()
  title = chars.join('')
  let candidate = title + ext
  for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${title} (${i})${ext}`
  used.add(candidate.toLowerCase())
  return candidate
}

export function pack(files, text) {
  if (!files.length && !text.trim()) throw new Error('请选择文件或输入文字。')
  if (text.length > MAX_TEXT) throw new Error('每次最多传 20,000 个字符。')
  if (files.length > MAX_COUNT) throw new Error('一次最多传 10 个文件。')
  if (files.reduce((sum, file) => sum + file.size, 0) > FILE_LIMIT) throw new Error('文件合计不能超过 50 MB。')
  const header = { v: 1, files: files.map(f => ({ name: f.name, size: f.size })), text }
  const meta = new TextEncoder().encode(JSON.stringify(header))
  if (meta.length > HEADER_LIMIT) throw new Error('文字或文件名过长，请缩短后重试。')
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, meta.length, false)
  return new Blob([length, meta, ...files], { type: 'application/octet-stream' })
}

export async function unpack(blob) {
  const invalid = () => new Error('这份内容不完整或格式不受支持。')
  if (blob.size <= 4 || blob.size > WIRE_LIMIT) throw invalid()
  const prefix = await blob.slice(0, 4).arrayBuffer()
  const length = new DataView(prefix).getUint32(0, false)
  if (!length || length > HEADER_LIMIT || length + 4 > blob.size) throw invalid()
  let info
  try { info = JSON.parse(await blob.slice(4, 4 + length).text()) } catch { throw invalid() }
  if (info?.v !== 1 || typeof info.text !== 'string' || info.text.length > MAX_TEXT ||
    !Array.isArray(info.files) || info.files.length > MAX_COUNT || (!info.files.length && !info.text.trim())) throw invalid()
  let offset = 4 + length
  const used = new Set()
  const files = info.files.map(f => {
    if (typeof f?.name !== 'string' || !Number.isSafeInteger(f.size) || f.size < 0 || offset + f.size > blob.size) {
      throw invalid()
    }
    const data = blob.slice(offset, offset + f.size, 'application/octet-stream')
    offset += f.size
    return { name: safeName(f.name, used), size: f.size, data }
  })
  if (offset !== blob.size || blob.size - 4 - length > FILE_LIMIT) throw invalid()
  return { text: info.text, files }
}
