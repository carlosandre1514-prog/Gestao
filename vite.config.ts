import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import brand from './src/brand.json' with { type: 'json' }
import { companyProblems, type Company } from './site/company.ts'
import { sitePlugin } from './site/plugin.ts'

const require = createRequire(import.meta.url)
const pkgDir = (name: string) => dirname(require.resolve(`${name}/package.json`))

/** Arquivos do leitor de comprovantes (OCR) servidos pelo próprio app, para funcionar sem internet. */
const OCR_FILES: [string, string][] = [
  ['ocr/worker.min.js', join(pkgDir('tesseract.js'), 'dist/worker.min.js')],
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']
    .map(f => [`ocr/${f}`, join(pkgDir('tesseract.js-core'), f)] as [string, string]),
  ['ocr/por.traineddata.gz', join(pkgDir('@tesseract.js-data/por'), '4.0.0_best_int/por.traineddata.gz')],
]

const manifest = JSON.stringify({
  id: './', name: `${brand.name} — ${brand.tagline}`, short_name: brand.name, description: brand.description, lang: 'pt-BR', dir: 'ltr',
  start_url: './', scope: './', display: 'standalone', orientation: 'portrait', background_color: brand.color, theme_color: brand.color, categories: ['finance', 'productivity'],
  icons: [
    { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  // Segurar o dedo no ícone do app mostra estes atalhos.
  shortcuts: [
    { name: 'Foto do comprovante', short_name: 'Foto', url: './?acao=foto', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
    { name: 'Novo lançamento', short_name: 'Lançar', url: './?acao=novo', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
  ],
  // "Compartilhar" a imagem do comprovante (do banco ou da galeria) direto para o app.
  share_target: { action: './compartilhar', method: 'POST', enctype: 'multipart/form-data', params: { files: [{ name: 'foto', accept: ['image/*'] }] } },
}, null, 2)

/** Avisos de licença dos componentes que vão dentro do app (exigência das próprias licenças). */
function licenses() {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, { dev?: boolean; version?: string; license?: string }> }
  const blocks = Object.entries(lock.packages).filter(([p, i]) => p.startsWith('node_modules/') && !i.dev && existsSync(p)).map(([p, i]) => {
    const pkg = JSON.parse(readFileSync(join(p, 'package.json'), 'utf8')) as { homepage?: string; author?: string | { name?: string } }
    const file = readdirSync(p).find(f => /^(licen[cs]e|copying|notice)/i.test(f) && statSync(join(p, f)).isFile())
    const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
    return `${p.replace(/^.*node_modules\//, '')} ${i.version} (${i.license ?? 'ver texto'})\n${pkg.homepage ?? ''}\n\n${file ? readFileSync(join(p, file), 'utf8').trim() : `Licença ${i.license}. ${author ? `Autor: ${author}.` : ''}`}`
  })
  return `Este app usa os componentes de código aberto abaixo. Cada um pertence aos seus autores e segue a própria licença.\n\n${blocks.join(`\n\n${'-'.repeat(60)}\n\n`)}\n`
}

const listDir = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? listDir(p) : [p] }) : [])

/** Regras de segurança: o app só carrega arquivos dele mesmo e só conversa com ele mesmo (e com o servidor de assinaturas, se houver). */
const csp = (api: string) => [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:", "font-src 'self'",
  `connect-src 'self'${api ? ` ${api}` : ''}`, "worker-src 'self'", "manifest-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ')

function offlineApp(base: string, api: string): Plugin {
  return {
    name: 'finora-offline',
    transformIndexHtml: (html, ctx) => html
      .replace(/%MARCA%/g, brand.name).replace(/%SLOGAN%/g, brand.tagline).replace(/%DESCRICAO%/g, brand.description).replace(/%COR%/g, brand.color)
      .replace('<!--csp-->', ctx.server ? '' : `<meta http-equiv="Content-Security-Policy" content="${csp(api)}" />`),
    // Em desenvolvimento, serve os arquivos do OCR direto do node_modules.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0].slice(base.length)
        if (path === 'licencas.txt') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.end(licenses()) }
        if (path === 'manifest.webmanifest') { res.setHeader('Content-Type', 'application/manifest+json'); return res.end(manifest) }
        const hit = OCR_FILES.find(([p]) => p === path)
        if (!hit) return next()
        res.setHeader('Content-Type', hit[0].endsWith('.gz') ? 'application/octet-stream' : 'application/javascript')
        res.end(readFileSync(hit[1]))
      })
    },
    // No build, copia o OCR e gera o service worker com a lista do que precisa ficar salvo no aparelho.
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const hash = createHash('sha256'), ocr = createHash('sha256')
        for (const [path, src] of OCR_FILES) { const source = readFileSync(src); ocr.update(source); this.emitFile({ type: 'asset', fileName: path, source }) }
        this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest })
        this.emitFile({ type: 'asset', fileName: 'licencas.txt', source: licenses() }) // só baixa quando a pessoa abre
        // a versão depende do CONTEÚDO: trocar só o ícone também atualiza o app de quem já instalou
        const files = ['index.html', 'manifest.webmanifest']
        hash.update(manifest)
        for (const p of listDir('public')) { const f = relative('public', p); if (/^(boot\.js|icon-(192|512|maskable-512)\.png|favicon-\d+\.png|apple-touch-icon\.png)$/.test(f)) { files.push(f); hash.update(readFileSync(p)) } }
        for (const [f, item] of Object.entries(bundle)) {
          // .woff é só para navegador antigo; o leitor de fotos (13 MB) e as licenças baixam só quando são usados; as páginas de venda não são do app
          if (f.endsWith('.map') || f.endsWith('.woff') || f === 'sw.js' || f === 'licencas.txt' || f.startsWith('ocr/') || f.startsWith('site/') || f.endsWith('/index.html')) continue
          if (!files.includes(f)) files.push(f)
          hash.update(f).update(item.type === 'chunk' ? item.code : item.source)
        }
        const sw = readFileSync('src/sw-template.js', 'utf8')
          .replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__OCR__', ocr.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files))
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw })
      },
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['VITE_', 'BASE_', 'SITE', 'EMPRESA'])
  // Vendas: só ligam quando o servidor de assinaturas está configurado. Sem isso, o app sai completo e sem conta.
  const sales = !!env.VITE_API_URL, missing = ['VITE_API_KEY', 'VITE_LICENSE_KEY'].filter(k => sales && !env[k])
  if (missing.length) throw new Error(`VITE_API_URL está preenchido, então também faltam: ${missing.join(', ')}. Veja supabase/LEIA-ME.md.`)
  // BASE_PATH=/ quando o app tiver domínio próprio; no GitHub Pages ele mora em /Gestao/.
  const base = env.BASE_PATH || '/Gestao/'
  // Quem vende precisa se identificar (Decreto 7.962/2013). EMPRESA aponta outro arquivo de dados, para testes.
  const company = JSON.parse(readFileSync(env.EMPRESA || 'src/empresa.json', 'utf8')) as Company, problems = sales ? companyProblems(company) : []
  if (problems.length) throw new Error(`Para vender, a lei pede os dados da empresa à vista. Preencha em src/empresa.json: ${problems.join('; ')}.`)
  // Página de venda, termos e privacidade: entram com as vendas ligadas ou, só para ver como ficam, com SITE=1.
  const url = env.SITE_URL ? `${env.SITE_URL.replace(/\/$/, '')}/` : ''
  return {
    base, define: { __SALES__: JSON.stringify(sales), __COMPANY__: JSON.stringify(sales ? company : null) },
    plugins: [react(), offlineApp(base, sales ? new URL(env.VITE_API_URL).origin : ''), (sales || !!env.SITE) && sitePlugin({ base, url, live: sales, company })],
    build: { chunkSizeWarningLimit: 700 },
  }
})
