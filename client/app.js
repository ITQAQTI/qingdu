import { initUI, byId, problem } from './ui.js'
import { setupCompose } from './compose.js'
import { setupReceipts } from './receipt.js'
import { setupPickup } from './receive.js'

initUI()
if (window.isSecureContext && globalThis.crypto?.subtle) {
  setupCompose(setupReceipts())
  setupPickup()
} else {
  if (location.hash) history.replaceState(null, '', '/')
  for (const id of ['sendBtn', 'getBtn']) byId(id).disabled = true
  for (const id of ['sendError', 'receiveError']) {
    problem(id, '请在最新版系统浏览器中通过 HTTPS 打开轻渡，以使用加密传输。')
  }
}
