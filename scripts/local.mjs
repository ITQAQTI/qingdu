import './build.mjs'
import { createServer } from 'node:http'
import { localBindings } from './memory.mjs'

const { default: worker } = await import('../dist/server/index.js')
const { env } = localBindings()
const port = Number(process.env.PORT || 4477)
const host = '127.0.0.1'
const ctx = { waitUntil: task => task.catch(() => {}) }

const server = createServer(async (req, res) => {
  try {
    if (![host + ':' + port, 'localhost:' + port].includes(req.headers.host) || !req.url.startsWith('/')) {
      res.writeHead(400).end()
      return
    }
    const options = { method: req.method, headers: req.headers }
    if (req.method !== 'GET' && req.method !== 'HEAD') Object.assign(options, { body: req, duplex: 'half' })
    const request = new Request('http://' + req.headers.host + req.url, options)
    const response = await worker.fetch(request, env, ctx)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(new Uint8Array(await response.arrayBuffer()))
  } catch {
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
})

server.listen(port, host, () => {
  console.log('Qingdu development server at http://' + host + ':' + port + '/ (in-memory storage)')
})
