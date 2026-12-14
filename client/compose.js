import { FILE_LIMIT, MAX_COUNT } from '../shared/limits.js'
import { send } from './transport.js'
import { byId, errorMessage, fileRow, onClick, problem, progressUI, showPhase, size, switchSide, toast } from './ui.js'

export function setupCompose(onSent) {
  let items = []
  let kind = 'file'
  const chooser = byId('chooser')
  const message = byId('message')
  const note = byId('note')
  const sender = document.querySelector('.sender')
  const clearError = () => problem('sendError')

  function setKind(value) {
    kind = value
    const files = kind === 'file'
    byId('modeFile').setAttribute('aria-pressed', String(files))
    byId('modeText').setAttribute('aria-pressed', String(!files))
    byId('fileMode').hidden = !files
    byId('textMode').hidden = files
    byId('clearText').hidden = files
    byId('noteBtn').hidden = !files
    clearError()
    if (!files) message.focus()
  }

  function drawList() {
    const total = items.reduce((n, f) => n + f.size, 0)
    byId('fileInfo').textContent = `${items.length} 个文件 · ${size(total)}`
    byId('drop').hidden = !!items.length
    byId('selection').hidden = !items.length
    byId('moreFiles').disabled = items.length >= MAX_COUNT
    byId('fileList').replaceChildren(...items.map((file, i) => fileRow(file, () => {
      items.splice(i, 1)
      drawList()
    })))
    clearError()
  }

  function addFiles(batch) {
    if (!batch.length || byId('compose').hidden) return
    switchSide('send')
    setKind('file')
    const next = items.concat(Array.from(batch))
    if (next.length > MAX_COUNT) return problem('sendError', '最多选择 10 个文件，请分批发送。')
    if (next.reduce((n, f) => n + f.size, 0) > FILE_LIMIT) return problem('sendError', '文件合计超过 50 MB，请减少文件或分批发送。')
    items = next
    drawList()
  }

  function noteOpen(open) {
    byId('noteWrap').hidden = !open
    byId('noteBtn').setAttribute('aria-expanded', String(open))
    byId('noteBtn').querySelector('span').textContent = open ? '收起留言' : note.value ? '编辑留言' : '添加留言'
    byId('noteBtn').querySelector('i').hidden = open
    if (open) note.focus()
  }

  function count() {
    byId('chars').textContent = `${message.value.length.toLocaleString('en-US')} / 20,000`
    clearError()
  }

  onClick('modeFile', () => setKind('file'))
  onClick('modeText', () => setKind('text'))
  onClick('pasteText', async () => {
    try {
      const value = await navigator.clipboard.readText()
      if (value.length > message.maxLength) return problem('sendError', '剪贴板文字超过 20,000 个字符。')
      if (!value) return toast('剪贴板里没有文字。')
      message.value = value
      count()
      message.focus()
    } catch {
      message.focus()
      toast('请长按文字框或用 Ctrl+V 粘贴。')
    }
  })
  message.addEventListener('input', count)
  onClick('clearText', () => { message.value = ''; count(); message.focus() })
  onClick('clearFiles', () => { items = []; drawList() })
  onClick('noteBtn', () => noteOpen(byId('noteWrap').hidden))
  onClick('drop', () => chooser.click())
  onClick('moreFiles', () => chooser.click())
  chooser.addEventListener('change', () => {
    addFiles(chooser.files)
    chooser.value = ''
  })
  window.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    if (!byId('compose').hidden) sender.classList.add('dragging')
  })
  window.addEventListener('dragleave', event => {
    if (!event.relatedTarget) sender.classList.remove('dragging')
  })
  window.addEventListener('drop', event => {
    sender.classList.remove('dragging')
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    if (document.querySelector('dialog[open]')) return
    if (byId('compose').hidden) return toast('请先点击“再发一份”。')
    const containsFolder = [...event.dataTransfer.items].some(item => item.webkitGetAsEntry?.()?.isDirectory)
    if (containsFolder) return problem('sendError', '请先把文件夹压缩成 ZIP 文件再发送。')
    addFiles(event.dataTransfer.files)
  })
  document.addEventListener('paste', event => {
    if (!event.clipboardData?.files.length || document.querySelector('dialog[open]')) return
    if (event.target.closest('input, textarea')) return
    event.preventDefault()
    addFiles(event.clipboardData.files)
  })
  onClick('sendBtn', async () => {
    const files = kind === 'file' ? items : []
    const text = kind === 'text' ? message.value : note.value
    if (!files.length && !text.trim()) {
      if (kind === 'text') {
        message.focus()
        return problem('sendError', '请先输入要发送的文字。')
      }
      chooser.click()
      return
    }
    clearError()
    const controller = new AbortController()
    const progress = progressUI('send', controller)
    try {
      const receipt = await send({ files, text, ttl: Number(byId('ttl').value), signal: controller.signal, progress })
      if (kind === 'file') { items = []; note.value = ''; noteOpen(false); drawList() }
      else { message.value = ''; count() }
      onSent(receipt, files.length ? `${files.length} 个文件` : '文字')
    } catch (err) {
      showPhase('send', 'compose')
      problem('sendError', errorMessage(err))
    }
  })
}
