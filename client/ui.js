export const byId = id => document.getElementById(id)
export function el(tag, text, className) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (className) node.className = className
  return node
}

export function icon(name) {
  const i = document.createElement('i')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS(svg.namespaceURI, 'use')
  svg.setAttribute('aria-hidden', 'true')
  use.setAttribute('href', `/icons.svg#${name}`)
  svg.append(use)
  i.append(svg)
  return i
}

export const onClick = (id, fn) => byId(id).addEventListener('click', fn)

export function problem(id, message = '') {
  byId(id).textContent = message
  byId(id).hidden = !message
}

export function size(n) {
  if (n < 1024) return n + ' B'
  if (n < 1024 ** 2) return +(n / 1024).toFixed(1) + ' KB'
  return +(n / 1024 ** 2).toFixed(2) + ' MB'
}

export function errorMessage(err) {
  if (err?.name === 'AbortError') return '已取消传输。'
  if (err instanceof TypeError || err instanceof DOMException) return '操作未完成，请用系统浏览器打开并检查网络。'
  return err?.message || '操作未完成，请稍后重试。'
}

let toastTimer
export function toast(text) {
  clearTimeout(toastTimer)
  byId('toast').textContent = text
  byId('toast').hidden = false
  toastTimer = setTimeout(() => { byId('toast').hidden = true }, 2900)
}

export async function copy(value, done) {
  try {
    await navigator.clipboard.writeText(value)
    toast(done)
  } catch {
    byId('manualText').value = value
    byId('manual').showModal()
    byId('manualText').select()
  }
}

export function saveFile(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = el('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function question(title, text, yes) {
  const dialog = byId('confirm')
  byId('confirmTitle').textContent = title
  byId('confirmText').textContent = text
  byId('confirmYes').textContent = yes
  dialog.returnValue = 'no'
  dialog.showModal()
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true })
  })
}

export function switchSide(view) {
  document.body.dataset.view = view
  byId('mobileSend').setAttribute('aria-pressed', String(view === 'send'))
  byId('mobileReceive').setAttribute('aria-pressed', String(view === 'receive'))
}

export function showPhase(side, phase) {
  const list = side === 'send' ? ['compose', 'sending', 'sent'] : ['pickup', 'receiving', 'received']
  for (const id of list) byId(id).hidden = id !== phase
}

export function fileRow(file, onAction, download = false) {
  const row = el('li')
  const info = el('div')
  const name = el('span', file.name, 'file-name')
  name.dir = 'auto'
  info.append(name, el('small', size(file.size)))
  const action = el('button', null, download ? 'icon-btn save' : 'icon-btn')
  action.setAttribute('aria-label', (download ? '保存 ' : '移除 ') + file.name)
  action.append(icon(download ? 'download' : 'cross'))
  action.addEventListener('click', onAction)
  const doc = el('span', null, 'doc')
  doc.append(icon('file'))
  row.append(doc, info, action)
  return row
}

export function progressUI(side, controller) {
  const sending = side === 'send'
  const id = sending ? 'sending' : 'receiving'
  const area = byId(id)
  area.replaceChildren(byId('progressTemplate').content.cloneNode(true))
  showPhase(side, id)
  const title = area.querySelector('h3')
  const bar = area.querySelector('progress')
  const label = area.querySelector('p')
  const cancel = area.querySelector('button')
  cancel.addEventListener('click', () => controller.abort())
  title.textContent = sending ? '正在加密并发送' : '正在验证取件码'
  label.textContent = '请保持页面打开'
  bar.setAttribute('aria-label', sending ? '发送进度' : '接收进度')
  return (done, total) => {
    const percent = Math.floor(done / total * 100)
    bar.value = percent
    label.textContent = `${size(done)} / ${size(total)} · ${percent}%`
    title.textContent = sending ? '正在加密并发送' : '正在接收并校验'
    if (done === total) {
      title.textContent = sending ? '正在生成取件码' : '正在确认接收'
      cancel.disabled = true
    }
  }
}

export function initUI() {
  for (const node of document.querySelectorAll('[data-icon]')) node.replaceWith(icon(node.dataset.icon))
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.querySelector('[data-close]')?.addEventListener('click', () => dialog.close())
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return
      const r = dialog.getBoundingClientRect()
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) {
        dialog.close()
      }
    })
  }
  byId('manual').addEventListener('close', () => { byId('manualText').value = '' })
  onClick('mobileSend', () => switchSide('send'))
  onClick('mobileReceive', () => switchSide('receive'))
  onClick('helpBtn', () => byId('help').showModal())
}
