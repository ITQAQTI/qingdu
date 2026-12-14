import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

for (const dir of ['client', 'shared', 'server', 'scripts', 'test']) {
  for (const file of readdirSync(dir)) {
    const path = join(dir, file)
    if (!/\.(?:js|mjs)$/.test(file)) continue
    execFileSync(process.execPath, ['--check', path], { stdio: 'inherit' })
    const source = readFileSync(path, 'utf8')
    if (/[ \t]+$/m.test(source)) throw new Error('Trailing whitespace in ' + path)
    if (['client', 'server'].includes(dir) && /\b(?:console|localStorage|sessionStorage|innerHTML|eval)\b/.test(source)) {
      throw new Error('Avoid logging, persistence and unsafe sinks in ' + path)
    }
  }
}
console.log('Syntax and source checks passed')
