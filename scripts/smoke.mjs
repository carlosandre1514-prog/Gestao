/**
 * Teste de abertura: abre o app compilado num Chrome de verdade e confere se cada tela apareceu.
 * Roda antes de cada publicação; se o app abrir em branco ou der erro, a versão com defeito não vai ao ar.
 * Uso: npm run build && npm run smoke   (CHROME=/caminho/do/chrome para escolher o navegador)
 */
import { preview } from 'vite'
import { launch } from './chrome.mjs'

/** Nome, endereço, textos que precisam aparecer e largura da janela. */
const SCREENS = [
  ['primeira abertura no celular', '', ['Vamos organizar seu dinheiro', 'Foto do comprovante', 'Mais'], 390],
  ['primeira abertura no computador', '', ['Vamos organizar seu dinheiro', 'Configurações'], 1366],
  ['dados de exemplo', '?demo', ['Saldo em conta agora', 'Onde você mais gasta', 'Limites do mês'], 1366],
  ['atalho "novo lançamento"', '?acao=novo', ['Adicionar lançamento', 'Forma de pagamento'], 390],
]
const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
const chrome = await launch()

async function open([name, query, wanted, width]) {
  const page = await chrome.page({ width })
  await page.goto(server.resolvedUrls.local[0] + query)
  const missing = `${JSON.stringify(wanted)}.filter(w => !document.body.innerText.includes(w))`
  const seen = await page.until(`!${missing}.length`).catch(() => false)
  return { name, problem: !seen ? `não apareceu: ${(await page.js(missing).catch(() => wanted)).join(', ')}` : page.error() ? `erro na página: ${page.error()}` : '' }
}

const results = await Promise.all(SCREENS.map(s => open(s).catch(e => ({ name: s[0], problem: e.message }))))
await chrome.close(); await server.close()
for (const r of results) console.log(`${r.problem ? 'FALHA' : 'ok   '} ${r.name}${r.problem ? ` (${r.problem})` : ''}`)
process.exit(results.some(r => r.problem) ? 1 : 0)
