import { test } from 'node:test'
import assert from 'node:assert/strict'
import { derive, formatted, newCode, normalizeCode, openPart, parseCode, seal } from '../client/crypto.js'
import { pack, unpack } from '../client/package.js'
import { ALPHABET, MAX_COUNT } from '../shared/limits.js'

test('pickup codes are portable across clipboard formats, without accepting other origins', () => {
  assert.equal(new Set(ALPHABET).size, 32)
  const code = newCode()
  const origin = 'https://qingdu.example'
  assert.equal(normalizeCode(formatted(code).toLowerCase()), code)
  assert.equal(parseCode(origin + '/#r=' + code, origin), code)
  assert.throws(() => parseCode('https://wrong.example/#r=' + code, origin))
  assert.throws(() => normalizeCode('incomplete'))
  assert.throws(() => normalizeCode('OOOO 0000 1111'))
})

test('different browsers derive working keys, tampering and wrong sequence or size fail closed', async () => {
  const code = newCode()
  const a = await derive(code)
  const b = await derive(formatted(code))
  const c = await derive(newCode())
  assert.equal(a.key.extractable, false)
  assert.equal(a.locator, b.locator)
  assert.notEqual(a.locator, c.locator)
  const raw = new TextEncoder().encode('中英 mixed ✨')
  const enc = await seal(a.key, 2, 123, raw)
  assert.deepEqual(new Uint8Array(await openPart(b.key, 2, 123, enc)), raw)
  assert.notDeepEqual(enc, await seal(a.key, 2, 123, raw))
  await assert.rejects(openPart(c.key, 2, 123, enc))
  await assert.rejects(openPart(b.key, 1, 123, enc))
  await assert.rejects(openPart(b.key, 2, 124, enc))
  enc[20] ^= 1
  await assert.rejects(openPart(b.key, 2, 123, enc))
})

test('Unicode, whitespace, empty files, duplicate names and arbitrary bytes round-trip', async () => {
  const bytes = new Uint8Array([0, 1, 2, 128, 254, 255])
  const files = [new File([bytes], '雪.bin'), new File([], '雪.bin'), new File(['🌈'], 'folder/video.txt')]
  const text = '  one\n二\n'
  const result = await unpack(pack(files, text))
  assert.equal(result.text, text)
  assert.deepEqual(result.files.map(f => f.name), ['雪.bin', '雪 (2).bin', 'folder_video.txt'])
  assert.deepEqual(new Uint8Array(await result.files[0].data.arrayBuffer()), bytes)
  assert.equal(result.files[1].size, 0)
  assert.equal(await result.files[2].data.text(), '🌈')
})

test('invalid packages and oversized drafts are refused, dangerous names are neutralized', async () => {
  assert.throws(() => pack([], '  '))
  assert.throws(() => pack([], 'x'.repeat(20001)))
  assert.throws(() => pack(Array(MAX_COUNT + 1).fill(new File([], 'x')), ''))
  assert.throws(() => pack([{ size: 50 * 1024 ** 2 + 1 }], ''))
  const body = pack([new File(['hello'], 'NUL.txt'), new File(['1'], '__proto__')], '')
  assert.deepEqual((await unpack(body)).files.map(f => f.name), ['_NUL.txt', '___proto__'])
  await assert.rejects(unpack(body.slice(0, -1)))
  await assert.rejects(unpack(new Blob(['bad data'])))
})
