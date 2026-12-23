/**
 * Teste de abertura: abre o app compilado num Chrome de verdade e confere se cada tela apareceu.
 * Roda antes de cada publicação; se o app abrir em branco ou der erro, a versão com defeito não vai ao ar.
 * Uso: npm run build && npm run smoke   (CHROME=/caminho/do/chrome para escolher o navegador)
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preview } from 'vite'

const chrome = [process.env.CHROME, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p))
if (!chrome) { console.error('Não achei o Chrome. Informe o caminho em CHROME.'); process.exit(1) }

/** Nome, endereço, textos que precisam aparecer e largura da janela. */
const SCREENS = [
  ['primeira abertura no celular', '', ['Vamos organizar seu dinheiro', 'Foto do comprovante', 'Mais'], 390],
  ['primeira abertura no computador', '', ['Vamos organizar seu dinheiro', 'Configurações'], 1366],
  ['dados de exemplo', '?demo', ['Saldo em conta agora', 'Onde você mais gasta', 'Limites do mês'], 1366],
  ['atalho "novo lançamento"', '?acao=novo', ['Adicionar lançamento', 'Forma de pagamento'], 390],
]
const wait = ms => new Promise(r => setTimeout(r, ms))

const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
const base = server.resolvedUrls.local[0]
const dir = mkdtempSync(join(tmpdir(), 'abertura-'))
const browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--disable-component-update', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
const endpoint = await new Promise((ok, no) => {
  let log = ''
  browser.stderr.on('data', d => { log += d; const m = /ws:\/\/\S+/.exec(log); if (m) ok(m[0]) })
  browser.on('exit', () => no(new Error(`O Chrome fechou sozinho: ${log.slice(-300)}`)))
  setTimeout(() => no(new Error('O Chrome não abriu em 20 segundos.')), 20000).unref()
})

/** Conversa com o Chrome pelo protocolo de depuração (sem instalar nada além do Node). */
const ws = new WebSocket(endpoint)
await new Promise(r => { ws.onopen = r })
let id = 0
const calls = new Map(), errors = new Map()
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data)
  if (m.id) { calls.get(m.id)?.(m); calls.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errors.set(m.sessionId, d.exception?.description?.split('\n')[0] ?? d.text) }
}
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { calls.set(++id, m => (m.error ? no(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params, sessionId })) })

async function open([name, query, wanted, width]) {
  // cada tela num perfil limpo do navegador, como um aparelho novo
  const { browserContextId } = await send('Target.createBrowserContext')
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  await send('Runtime.enable', {}, sessionId)
  await send('Emulation.setDeviceMetricsOverride', { width, height: 860, deviceScaleFactor: 1, mobile: width < 700 }, sessionId)
  await send('Page.navigate', { url: base + query }, sessionId)
  let missing = wanted
  for (const end = Date.now() + 20000; missing.length && Date.now() < end; await wait(150)) {
    const { result } = await send('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true }, sessionId).catch(() => ({ result: {} }))
    missing = wanted.filter(w => !String(result.value ?? '').includes(w))
  }
  const error = errors.get(sessionId)
  return { name, problem: missing.length ? `não apareceu: ${missing.join(', ')}` : error ? `erro na página: ${error}` : '' }
}

const results = await Promise.all(SCREENS.map(s => open(s).catch(e => ({ name: s[0], problem: e.message }))))
ws.close(); browser.kill(); await server.close(); await wait(300)
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
for (const r of results) console.log(`${r.problem ? 'FALHA' : 'ok   '} ${r.name}${r.problem ? ` (${r.problem})` : ''}`)
process.exit(results.some(r => r.problem) ? 1 : 0)
