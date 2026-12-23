/** Conduz um Chrome de verdade pelo protocolo de depuração, sem instalar nada além do Node. */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const wait = ms => new Promise(r => setTimeout(r, ms))

/** Abre o navegador. CHROME=/caminho/do/chrome escolhe qual. */
export async function launch() {
  const chrome = [process.env.CHROME, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p))
  if (!chrome) throw new Error('Não achei o Chrome. Informe o caminho em CHROME.')
  const dir = mkdtempSync(join(tmpdir(), 'chrome-'))
  const browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--disable-background-networking', '--disable-component-update', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const endpoint = await new Promise((ok, no) => {
    let log = ''
    browser.stderr.on('data', d => { log += d; const m = /ws:\/\/\S+/.exec(log); if (m) ok(m[0]) })
    browser.on('exit', () => no(new Error(`O Chrome fechou sozinho: ${log.slice(-300)}`)))
    setTimeout(() => no(new Error('O Chrome não abriu em 20 segundos.')), 20000).unref()
  })
  const ws = new WebSocket(endpoint)
  await new Promise(r => { ws.onopen = r })
  let id = 0
  const calls = new Map(), errors = new Map()
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) { calls.get(m.id)?.(m); calls.delete(m.id) }
    if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errors.set(m.sessionId, d.exception?.description?.split('\n')[0] ?? d.text) }
  }
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { calls.set(++id, m => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params, sessionId })) })

  /** Uma aba num perfil limpo, como um aparelho novo. */
  async function page({ width = 1280, height = 860, scale = 1 } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext')
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const go = (method, params) => send(method, params, sessionId)
    await Promise.all([go('Runtime.enable'), go('Page.enable'), go('DOM.enable')])
    await go('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 700 })
    const js = async expression => {
      const r = await go('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? r.exceptionDetails.text)
      return r.result.value
    }
    const until = async (expression, what = expression, ms = 20000) => { for (const end = Date.now() + ms; ; await wait(100)) { const v = await js(expression).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`não apareceu: ${what}`) } }
    /** Elemento por seletor e, se vier, pelo texto dele. */
    const find = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(e => ${text === undefined ? 'true' : `e.innerText.includes(${JSON.stringify(text)})`})`
    return {
      send: go, js, until, error: () => errors.get(sessionId),
      goto: url => go('Page.navigate', { url }),
      see: (selector, text) => until(`!!${find(selector, text)}`, text ?? selector),
      async click(selector, text) { await until(`!!${find(selector, text)}`, text ?? selector); await js(`${find(selector, text)}.click()`); await wait(500) },
      async file(selector, path) {
        const { result } = await go('Runtime.evaluate', { expression: `[...document.querySelectorAll(${JSON.stringify(selector)})].pop()` })
        await go('DOM.setFileInputFiles', { files: [path], objectId: result.objectId })
      },
      css: text => js(`document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(text)} })), 1`),
      /** Foto da janela ou, com seletor, só daquele pedaço. `size` reduz a imagem final. */
      async shot({ selector, text, format = 'webp', quality = 82, size = 1 } = {}) {
        const box = selector ? await js(`(e => { const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height } })(${find(selector, text)})`) : { x: 0, y: 0, width, height }
        const { data } = await go('Page.captureScreenshot', { format, quality, captureBeyondViewport: !!selector, clip: { ...box, scale: size } })
        return Buffer.from(data, 'base64')
      },
    }
  }
  return { page, async close() { ws.close(); browser.kill(); await wait(300); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } }
}
