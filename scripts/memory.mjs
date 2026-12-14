// Local development only. Data is discarded when this process exits.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'

export function localBindings() {
  const sql = new DatabaseSync(':memory:')
  const objects = new Map()
  sql.exec(readFileSync(new URL('../drizzle/0000_parcels.sql', import.meta.url), 'utf8'))
  const DB = {
    prepare(statement) {
      const query = sql.prepare(statement)
      return {
        bind(...args) {
          return {
            first: async () => query.get(...args) ?? null,
            run: async () => ({ meta: { changes: query.run(...args).changes } }),
            all: async () => ({ results: query.all(...args) }),
          }
        },
      }
    },
  }
  const BUCKET = {
    async get(key) {
      if (!objects.has(key)) return null
      const body = objects.get(key).slice()
      return { body, size: body.length }
    },
    async put(key, data, options = {}) {
      if (options.onlyIf?.etagDoesNotMatch === '*' && objects.has(key)) return null
      objects.set(key, data.slice())
      return { size: data.length }
    },
    async delete(keys) {
      for (const key of [keys].flat()) objects.delete(key)
    },
  }
  return { sql, objects, env: { DB, BUCKET } }
}
