import { zipSync } from 'fflate'
import { formatted, parseCode } from './crypto.js'
import { receive } from './transport.js'
import {
  byId, copy, errorMessage, fileRow, onClick, problem, progressUI, question, saveFile, showPhase, switchSide, toast,
} from './ui.js'

export function setupPickup() {
  const input = byId('code')
  let result

  function failure(text = '') {
    input.setAttribute('aria-invalid', String(Boolean(text)))
    problem('receiveError', text)
  }

  function setCode(value) {
    try {
      input.value = formatted(parseCode(value, location.origin))
      failure()
    } catch (err) {
      failure(errorMessage(err))
    }
  }

  function handleLink() {
    if (!location.hash.startsWith('#r=')) return
    const value = location.href
    history.replaceState(null, '', '/')
    if (byId('pickup').hidden) return toast('请先完成当前接收，再打开新链接。')
    switchSide('receive')
    input.value = ''
    setCode(value)
    if (input.value) byId('getBtn').focus({ preventScroll: true })
  }

  function display(content) {
    result = content
    input.value = ''
    showPhase('receive', 'received')
    switchSide('receive')
    byId('receiveNote').classList.toggle('warn', !content.confirmed)
    byId('receiveNote').textContent = content.confirmed
      ? '取件码已失效。关闭页面前，请先保存文件或复制文字。'
      : '内容已校验，但未能确认取件码失效。请保存内容，并请发送方撤回。'
    byId('resultText').hidden = !result.text
    byId('receivedText').textContent = result.text
    byId('receivedFiles').replaceChildren(...result.files.map(f => fileRow(f, () => saveFile(f.data, f.name), true)))
    for (const id of ['saveAll', 'saveHint', 'receivedFiles']) byId(id).hidden = !result.files.length
    byId('saveAll').querySelector('span').textContent = result.files.length > 1 ? '打包下载全部文件（ZIP）' : '保存文件'
  }

  input.addEventListener('input', () => {
    failure()
    if (input.value.length < 12) return
    try { input.value = formatted(parseCode(input.value, location.origin)) } catch { /* allow edits */ }
  })
  onClick('pasteCode', async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text) return toast('剪贴板里没有文字。')
      setCode(text)
    } catch {
      input.focus()
      input.select()
      toast('请长按输入框或用 Ctrl+V 粘贴。')
    }
  })
  byId('pickForm').addEventListener('submit', async event => {
    event.preventDefault()
    if (byId('pickup').hidden) return
    let code
    try { code = parseCode(input.value, location.origin) }
    catch (err) {
      input.focus()
      return failure(errorMessage(err))
    }
    failure()
    const controller = new AbortController()
    const progress = progressUI('receive', controller)
    try {
      display(await receive({ code, signal: controller.signal, progress }))
    } catch (err) {
      showPhase('receive', 'pickup')
      failure(errorMessage(err))
    }
  })
  onClick('copyText', () => copy(result.text, '已复制文字'))
  onClick('saveAll', async () => {
    const files = result.files
    if (files.length === 1) return saveFile(files[0].data, files[0].name)
    const btn = byId('saveAll')
    btn.disabled = true
    byId('done').disabled = true
    btn.querySelector('span').textContent = '正在打包…'
    try {
      const entries = Object.create(null)
      for (const file of files) entries[file.name] = new Uint8Array(await file.data.arrayBuffer())
      const archive = zipSync(entries, { level: 0 })
      saveFile(new Blob([archive], { type: 'application/zip' }), '轻渡-接收文件.zip')
    } catch {
      toast('打包失败，请按文件逐个保存。')
    } finally {
      btn.querySelector('span').textContent = '打包下载全部文件（ZIP）'
      btn.disabled = false
      byId('done').disabled = false
    }
  })
  onClick('done', async () => {
    if (!await question('已保存需要的内容？', '完成后将清空本页的接收内容。已失效的取件码无法再次领取。', '完成并清空')) return
    result = null
    byId('receivedFiles').replaceChildren()
    byId('receivedText').textContent = ''
    showPhase('receive', 'pickup')
    input.focus()
  })
  window.addEventListener('beforeunload', event => {
    if (!result && byId('receiving').hidden && byId('sending').hidden) return
    event.preventDefault()
    event.returnValue = true
  })
  window.addEventListener('hashchange', handleLink)
  handleLink()
}
