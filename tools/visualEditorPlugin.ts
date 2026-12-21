import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { cleanRule, type Group, type Rule } from '../src/vfx/rules'
import { writeEditorFile } from './editorWrites'
import { syncDocs } from './docSync'

const file = fileURLToPath(new URL('../src/data/visuals.json', import.meta.url))
export function visualEditorPlugin(): Plugin {
  return {
    name: 'visual-editor',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/visuals', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          return res.end()
        }
        if (req.headers['x-visual-editor'] !== '1') {
          res.statusCode = 403
          return res.end()
        }
        try {
          let body = ''
          for await (const chunk of req) {
            body += chunk
            if (body.length > 8192) throw new Error('配置过大')
          }
          const { key, rule } = JSON.parse(body)
          if (
            typeof key !== 'string' ||
            !/^(card|enemy|status):[a-zA-Z0-9_-]+$/.test(key) ||
            !rule ||
            typeof rule !== 'object' ||
            Array.isArray(rule)
          )
            throw new Error('无效配置')
          const clean = cleanRule(key.split(':')[0] as Group, rule)
          if (Object.keys(clean).length !== Object.keys(rule).length) throw new Error('无效素材')
          const data: Record<string, Rule> = JSON.parse(readFileSync(file, 'utf8'))
          if (Object.keys(clean).length) data[key] = clean
          else delete data[key]
          writeEditorFile(file, JSON.stringify(data, null, 2) + '\n')
          await syncDocs(server, 'visuals')
          res.end(JSON.stringify({ ok: true }))
        } catch {
          res.statusCode = 400
          res.end()
        }
      })
    },
  }
}
