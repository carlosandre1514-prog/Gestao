import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { Plugin } from 'vite'
import type { Company } from './company.ts'
import { sitePages, type Site } from './pages.ts'

const TYPES: Record<string, string> = { '.webp': 'image/webp', '.jpg': 'image/jpeg', '.css': 'text/css' }
const FONT = /%FONTE:([\w-]+)%/g

/** Páginas soltas: venda, termos e privacidade. HTML pronto, sem JavaScript, fora da cópia sem internet do app. */
export function sitePlugin(opts: { base: string; url: string; live: boolean; company: Company }): Plugin {
  const { base } = opts
  return {
    name: 'finora-site',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0].slice(base.length), site: Site = { ...opts, asset: n => `${base}site/${n}` }
        const html = path.endsWith('/') ? sitePages(site)[`${path}index.html`] : undefined
        if (html) { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(html) }
        const file = /^site\/(style\.css|img\/[\w-]+\.(webp|jpg))$/.exec(path)
        if (!file) return next()
        res.setHeader('Content-Type', TYPES[extname(path)])
        res.end(path.endsWith('.css') ? readFileSync(path, 'utf8').replace(FONT, (_, f) => `${base}node_modules/@fontsource/${f.replace(/-latin-.*/, '')}/files/${f}.woff2`) : readFileSync(path))
      })
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const urls = new Map<string, string>()
        const emit = (name: string, source: string | Buffer) => {
          const ext = extname(name), fileName = `site/${name.slice(0, -ext.length)}-${createHash('sha256').update(source).digest('hex').slice(0, 8)}${ext}`
          this.emitFile({ type: 'asset', fileName, source }); urls.set(name, base + fileName)
        }
        for (const f of readdirSync('site/img')) emit(`img/${f}`, readFileSync(join('site/img', f)))
        // as mesmas letras do app: quem passa do site para o app não baixa de novo
        emit('style.css', readFileSync('site/style.css', 'utf8').replace(FONT, (_, f) => {
          const hit = Object.keys(bundle).find(k => k.includes(`/${f}-`) && k.endsWith('.woff2'))
          if (!hit) throw new Error(`site/style.css usa a letra ${f}, que não está no app`)
          return base + hit
        }))
        const asset = (name: string) => { const u = urls.get(name); if (!u) throw new Error(`Falta o arquivo site/${name}. Rode npm run telas.`); return u }
        const pages = sitePages({ ...opts, asset })
        for (const [fileName, source] of Object.entries(pages)) this.emitFile({ type: 'asset', fileName, source })
        // para os buscadores; só valem na raiz do endereço, ou seja, com domínio próprio
        if (!opts.live || !opts.url) return
        this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\n\nSitemap: ${opts.url}sitemap.xml\n` })
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(pages).map(p => `  <url><loc>${opts.url}${p.replace('index.html', '')}</loc></url>`).join('\n')}\n</urlset>\n` })
      },
    },
  }
}
