import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const BASE = '/Gestao/'
const require = createRequire(import.meta.url)
const pkgDir = (name: string) => dirname(require.resolve(`${name}/package.json`))

/** Arquivos do leitor de comprovantes (OCR) servidos pelo próprio app, para funcionar sem internet. */
const OCR_FILES: [string, string][] = [
  ['ocr/worker.min.js', join(pkgDir('tesseract.js'), 'dist/worker.min.js')],
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']
    .map(f => [`ocr/${f}`, join(pkgDir('tesseract.js-core'), f)] as [string, string]),
  ['ocr/por.traineddata.gz', join(pkgDir('@tesseract.js-data/por'), '4.0.0_best_int/por.traineddata.gz')],
]

function offlineApp(): Plugin {
  return {
    name: 'finora-offline',
    // Em desenvolvimento, serve os arquivos do OCR direto do node_modules.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const hit = OCR_FILES.find(([path]) => req.url === BASE + path)
        if (!hit) return next()
        res.setHeader('Content-Type', hit[0].endsWith('.gz') ? 'application/octet-stream' : 'application/javascript')
        res.end(readFileSync(hit[1]))
      })
    },
    // No build, copia o OCR e gera o service worker com a lista de tudo o que precisa ficar salvo offline.
    generateBundle(_, bundle) {
      for (const [path, src] of OCR_FILES) this.emitFile({ type: 'asset', fileName: path, source: readFileSync(src) })
      const all = ['', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'icon-maskable-512.png', 'favicon-32.png', 'favicon-64.png', ...Object.keys(bundle), ...OCR_FILES.map(f => f[0])]
      const files = [...new Set(all.filter(f => !f.endsWith('.map')))]
      const version = createHash('sha256').update(files.join('|')).digest('hex').slice(0, 12)
      const sw = readFileSync('src/sw-template.js', 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw })
    },
  }
}

export default defineConfig({ base: BASE, plugins: [react(), offlineApp()] })
