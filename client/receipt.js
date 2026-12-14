import QRCode from 'qrcode'
import { formatted } from './crypto.js'
import { status, withdraw } from './transport.js'
import { byId, copy, el, errorMessage, onClick, question, saveFile, showPhase, switchSide, toast } from './ui.js'

const names = {
  ready: '等待对方接收', receiving: '对方正在接收', done: '对方已接收',
  expired: '取件码已过期', revoked: '已撤回', unavailable: '取件码已失效',
}
const linkFor = item => location.origin + '/#r=' + item.code
const clock = ms => [Math.floor(ms / 60_000), Math.ceil(ms / 1000) % 60]
  .map(n => String(n).padStart(2, '0')).join(':')

export function setupReceipts() {
  const receipts = []
  let active
  const canvas = byId('qrCanvas')

  function clearCode() {
    canvas.width = canvas.width
    byId('shareCode').textContent = ''
  }

  function end(item, phase) {
    item.phase = phase
    item.code = null
    item.auth = null
    if (item !== active) return
    clearCode()
    byId('waiting').hidden = true
    byId('ended').hidden = false
    byId('endHeading').textContent = names[phase]
    byId('endBody').textContent = phase === 'done' ? '取件码已失效，本次传输完成。' :
      phase === 'revoked' ? '原取件码和链接已失效，已下载的内容无法收回。' : '需要继续传输时，请重新发送。'
  }

  function tick() {
    const now = Date.now()
    for (const item of receipts) {
      if (item.auth && item.until <= now) end(item, 'expired')
    }
    if (!active?.auth) return
    byId('clock').textContent = clock(Math.ceil((active.until - now) / 1000) * 1000) + ' 后失效'
    if (document.visibilityState === 'visible' && active.pollAt <= now) refresh(active)
  }

  async function refresh(item) {
    if (!item.auth || item.busy) return
    item.busy = true
    try {
      const state = await status(item.auth)
      if (!item.auth) return
      if (!['ready', 'receiving'].includes(state.phase)) return end(item, state.phase)
      item.phase = state.phase
      item.until = Date.now() + state.remaining
      if (active === item) byId('liveStatus').textContent = names[item.phase]
    } catch (err) {
      if (!item.auth) return
      if (err.code === 'unavailable') return end(item, 'unavailable')
      if (active === item) byId('liveStatus').textContent = '暂时无法更新状态'
    } finally {
      item.busy = false
      item.pollAt = Date.now() + (item.phase === 'receiving' ? 3000 : 7000)
    }
  }

  function display(item) {
    active = item
    showPhase('send', 'sent')
    switchSide('send')
    if (!item.auth) return end(item, item.phase)
    byId('waiting').hidden = false
    byId('ended').hidden = true
    byId('shareCode').textContent = formatted(item.code)
    byId('liveStatus').textContent = names[item.phase]
    byId('revoke').disabled = false
    byId('share').hidden = typeof navigator.share !== 'function'
    byId('saveQr').disabled = false
    canvas.hidden = false
    document.querySelector('.qr-aside p').textContent = '用另一台设备扫码接收'
    QRCode.toCanvas(canvas, linkFor(item), {
      errorCorrectionLevel: 'Q', margin: 4, scale: 12, color: { dark: '#112c49', light: '#ffffff' },
    }).then(() => canvas.removeAttribute('style')).catch(() => {
      if (item !== active) return
      canvas.hidden = true
      byId('saveQr').disabled = true
      document.querySelector('.qr-aside p').textContent = '请复制链接或取件码'
    })
    tick()
  }

  onClick('copyCode', () => copy(active.code, '已复制取件码'))
  onClick('copyLink', () => copy(linkFor(active), '已复制取件链接'))
  onClick('saveQr', () => canvas.toBlob(blob => {
    if (blob) saveFile(blob, '轻渡-取件二维码.png')
    else toast('二维码无法保存，请复制链接。')
  }, 'image/png'))
  onClick('share', async () => {
    try { await navigator.share({ title: '轻渡 · 接收文件或文字', url: linkFor(active) }) }
    catch (err) { if (err.name !== 'AbortError') toast('系统分享不可用，请复制取件链接。') }
  })
  onClick('revoke', async () => {
    const item = active
    if (!await question('撤回这份内容？', '取件码和链接将立即失效。无法删除接收人已取得的内容。', '确认撤回')) return
    if (!item.auth) return
    byId('revoke').disabled = true
    try {
      await withdraw(item.auth)
      end(item, 'revoked')
    } catch (err) {
      await refresh(item)
      if (item.auth) toast(errorMessage(err))
    } finally {
      byId('revoke').disabled = false
    }
  })
  onClick('again', () => {
    active = null
    clearCode()
    showPhase('send', 'compose')
  })
  onClick('historyBtn', () => {
    if (!byId('sending').hidden) return toast('请等待发送完成。')
    tick()
    byId('past').replaceChildren(...receipts.map(item => {
      const row = el('li')
      const btn = el('button')
      btn.append(el('span', item.time + ' · ' + item.label), el('small', names[item.phase]))
      btn.addEventListener('click', () => {
        byId('history').close()
        item.pollAt = 0
        display(item)
      })
      row.append(btn)
      return row
    }))
    byId('history').showModal()
  })
  document.addEventListener('visibilitychange', () => {
    if (active?.auth && document.visibilityState === 'visible') {
      active.pollAt = 0
      tick()
    }
  })
  setInterval(tick, 1000)
  return (receipt, label) => {
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    const item = { ...receipt, label, time, phase: 'ready', until: Date.now() + receipt.remaining, pollAt: Date.now() + 5000 }
    receipts.unshift(item)
    byId('historyBtn').hidden = false
    display(item)
  }
}
