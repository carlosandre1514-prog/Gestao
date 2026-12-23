/**
 * Refaz as imagens da página de venda a partir do app de verdade, com os dados de exemplo.
 * Rode quando o visual do app ou o nome mudar: npm run telas   (depois confira a pasta site/img)
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build, createServer, preview } from 'vite'
import { launch, wait } from './chrome.mjs'

const PHOTO = resolve('site/fonte/cupom.jpg'), PHONE = { width: 390, height: 800, scale: 2 }, dir = mkdtempSync(join(tmpdir(), 'telas-')), out = { outDir: join(dir, 'app'), emptyOutDir: true }
await build({ build: out, logLevel: 'error' })
const server = await preview({ build: out, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
const base = server.resolvedUrls.local[0], chrome = await launch()
const save = (name, data) => { writeFileSync(`site/img/${name}`, data); console.log(`${name} ${Math.round(data.length / 1024)} KB`) }

/** App com os dados de exemplo, sem o aviso de exemplo e sem animação. */
async function app(size) {
  const p = await chrome.page(size)
  await p.goto(`${base}?demo`); await p.see('.stats-grid')
  await p.css('.notice,.toast-area{display:none!important}*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}')
  await wait(900)
  return p
}
const tab = (p, name) => p.click('.tabbar button', name)
const more = async (p, name) => { await tab(p, 'Mais'); await p.click('.sheet button', name) }

const jobs = {
  async cupom() {
    const p = await chrome.page({ width: 600, height: 700 })
    await p.goto(`${base}favicon-64.png`); await wait(300)
    await p.js(`(async () => { const i = new Image(); i.src = 'data:image/jpeg;base64,${readFileSync(PHOTO).toString('base64')}'; await i.decode(); i.style.cssText = 'position:fixed;left:0;top:0;width:600px'; document.body.replaceChildren(i); document.body.style.margin = 0 })()`)
    save('cupom.webp', await p.shot({ quality: 80 }))
  },
  async comprovante() {
    const p = await app(PHONE)
    await p.click('.tab-camera'); await p.see('.modal input[type=file]'); await p.file('.modal input[type=file]', PHOTO)
    await p.click('.modal button', 'Analisar comprovante'); await p.until(`!!document.querySelector('.modal .paper')`, 'comprovante digital', 30000); await wait(700)
    save('comprovante.webp', await p.shot())
    await p.click('.modal button', 'Salvar no histórico'); await p.until(`!document.querySelector('.modal')`, 'comprovante salvo'); await tab(p, 'Início'); await wait(900)
    save('resumo.webp', await p.shot())
  },
  async cartao() { const p = await app(PHONE); await tab(p, 'Contas'); await p.click('.section-tabs button', 'Cartões'); await wait(700); save('cartao.webp', await part(p, '.main .section-tabs', 350, true, -4)) },
  async contas() { const p = await app(PHONE); await tab(p, 'Contas'); await wait(500); save('contas.webp', await part(p, '.panel', 350)) },
  async limites() { const p = await app(PHONE); await more(p, 'Limites'); await wait(500); save('limites.webp', await part(p, '.panel', 350)) },
  async extrato() {
    // três linhas que o exemplo já tem e quatro novas
    const p = await app(PHONE), known = await p.js(`(async () => { const db = await new Promise(r => { const q = indexedDB.open('finora'); q.onsuccess = () => r(q.result) }); const all = await new Promise(r => { const q = db.transaction('transactions').objectStore('transactions').getAll(); q.onsuccess = () => r(q.result) }); db.close(); return all.filter(t => t.kind === 'expense' && t.is_paid && t.method !== 'credit' && t.occurred_on <= '${new Date().toLocaleDateString('sv-SE')}').sort((a, b) => b.occurred_on.localeCompare(a.occurred_on)).slice(0, 3).map(t => [t.occurred_on, t.merchant || t.description, t.amount]) })()`)
    const rows = [...known, [known[0][0], 'PIX RECEBIDO MARINA', -180], [known[1][0], 'FARMACIA SANTA RITA', 32.4], [known[2][0], 'POSTO AVENIDA', 120], [known[2][0], 'HORTIFRUTI DO BAIRRO', 46.35]]
    writeFileSync(join(dir, 'extrato.csv'), `Data;Histórico;Valor\n${rows.sort((a, b) => b[0].localeCompare(a[0])).map(([d, t, v]) => `${d.split('-').reverse().join('/')};${t};${(-v).toFixed(2).replace('.', ',')}`).join('\n')}\n`)
    await more(p, 'Importar extrato'); await p.see('.modal input[type=file]'); await p.file('.modal input[type=file]', join(dir, 'extrato.csv')); await p.see('.import-rows'); await wait(500)
    save('extrato.webp', await part(p, '.import-facts', 350, false, 14))
  },
  async computador() { const p = await app({ width: 1280, height: 800, scale: 2 }); save('computador.webp', await p.shot({ size: 0.75, quality: 84 })) },
}
/** Faixa da tela: a largura toda, a partir de um elemento (ou logo depois dele). */
async function part(p, selector, height, after = false, up = 10) {
  await p.css('.topbar,.tabbar{visibility:hidden}') // a barra fixa ficaria por cima do recorte
  const top = `(r => ${after ? 'r.bottom' : 'r.top'} + scrollY - ${up})(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`
  await p.js(`window.scrollTo(0, ${top})`); await wait(250)
  const y = await p.js(top) // de novo: janela fixa não rola com a página
  const { data } = await p.send('Page.captureScreenshot', { format: 'webp', quality: 82, clip: { x: 0, y, width: 390, height, scale: 1 } })
  return Buffer.from(data, 'base64')
}

const only = process.argv.slice(2), names = Object.keys(jobs).filter(n => !only.length || only.includes(n))
const failed = (await Promise.all(names.map(n => jobs[n]().then(() => 0, e => { console.error(`FALHA ${n}: ${e.message}`); return 1 })))).some(Boolean)
if (!failed && (!only.length || only.includes('cartaz'))) {
  // imagem que aparece quando o link é compartilhado: o alto da página de venda, já com as telas novas
  process.env.SITE = '1'
  const dev = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' }); await dev.listen()
  const p = await chrome.page({ width: 1200, height: 630 })
  await p.send('Page.setBypassCSP', { enabled: true }); await p.goto(`${dev.resolvedUrls.local[0]}conheca/`); await p.see('h1')
  await p.css('.top,.draft,.cta,.note{display:none!important}.hero .wrap{width:1080px;height:630px;padding:0}.hero h1{font-size:68px}.lead{font-size:23px}.stage{min-height:560px;transform:translateY(8px)}')
  await p.js(`document.fonts.ready.then(() => Promise.all([...document.querySelectorAll('.stage img')].map(i => i.decode())))`); await wait(300)
  save('cartaz.jpg', await p.shot({ format: 'jpeg', quality: 84 })); await dev.close()
}
await chrome.close(); await server.close(); rmSync(dir, { recursive: true, force: true })
process.exit(failed ? 1 : 0)
