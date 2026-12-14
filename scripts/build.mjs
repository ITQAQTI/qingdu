import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build, transform } from 'esbuild'

const root = fileURLToPath(new URL('../', import.meta.url))
const web = name => readFile(new URL('../public/' + name, import.meta.url), 'utf8')
const options = {
  bundle: true, write: false, platform: 'browser', format: 'esm', target: 'es2022',
  absWorkingDir: root, legalComments: 'inline',
}

const app = await build({ ...options, entryPoints: ['client/app.js'], minify: true })
const css = await transform(await web('main.css') + '\n' + await web('small.css'), { loader: 'css', minify: true })
const assets = [
  ['/', { type: 'text/html; charset=utf-8', body: await web('index.html') }],
  ['/app.js', { type: 'text/javascript; charset=utf-8', body: app.outputFiles[0].text }],
  ['/main.css', { type: 'text/css; charset=utf-8', body: css.code }],
  ['/third-party.txt', { type: 'text/plain; charset=utf-8', body: await web('third-party.txt') }],
]
for (const name of ['icons.svg', 'boat.svg', 'sea.svg', 'folder.svg']) {
  assets.push(['/' + name, { type: 'image/svg+xml; charset=utf-8', body: await web(name) }])
}

const entry = [
  'import { createWorker } from "./server/worker.js"',
  'const assets = new Map(' + JSON.stringify(assets) + ')',
  'export default createWorker(path => assets.get(path))',
].join('\n')
const worker = await build({ ...options, stdin: { contents: entry, resolveDir: root, sourcefile: 'embedded-assets.js' } })
const target = new URL('../dist/server/', import.meta.url)
await mkdir(target, { recursive: true })
await writeFile(new URL('index.js', target), worker.outputFiles[0].contents)
console.log('Built dist/server/index.js with ' + assets.length + ' embedded resources')
