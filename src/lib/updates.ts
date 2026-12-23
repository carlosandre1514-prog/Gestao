/** A tela aberta já é a versão que acabou de ser guardada? Com internet ela vem da rede, antes de o aparelho terminar de guardar. */
async function upToDate() {
  const html = await fetch(`${import.meta.env.BASE_URL}index.html`).then(r => r.text()).catch(() => '')
  const files = [...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map(m => m[1])
  return files.length > 0 && files.every(f => document.querySelector(`[src="${f}"],[href="${f}"]`))
}

/** Instala o app no aparelho (funcionar sem internet) e avisa quando uma versão nova está pronta. */
export function registerApp(onUpdate: () => void) {
  // Aba antiga pedindo um pedaço do app que a versão nova não tem mais: recarrega uma vez, em vez de travar.
  window.addEventListener('vite:preloadError', e => {
    if (sessionStorage.getItem('finora.reloaded')) return
    sessionStorage.setItem('finora.reloaded', '1'); e.preventDefault(); location.reload()
  })
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  // a primeira troca é a própria instalação; as seguintes são versões novas
  let installed = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (installed) void upToDate().then(same => { if (!same) onUpdate() })
    installed = true
  })
  const start = async () => {
    try {
      const reg = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' })
      let checked = Date.now()
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - checked > 3600_000) { checked = Date.now(); void reg.update().catch(() => {}) } })
    } catch { /* sem suporte ou sem espaço: o app segue funcionando online */ }
  }
  if (document.readyState === 'complete') void start(); else window.addEventListener('load', () => void start())
}

/** Guarda o leitor de comprovantes no aparelho (só o arquivo que este celular usa), sem atrapalhar a abertura do app. */
export async function warmUpReader() {
  if (!import.meta.env.PROD || !navigator.serviceWorker?.controller) return
  const { simd, relaxedSimd } = await import('wasm-feature-detect')
  const core = (await relaxedSimd()) ? 'tesseract-core-relaxedsimd-lstm.wasm.js' : (await simd()) ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'
  for (const f of ['worker.min.js', core, 'por.traineddata.gz']) {
    const url = new URL(`${import.meta.env.BASE_URL}ocr/${f}`, location.origin).href
    if (!(await caches.match(url))) await fetch(url).then(r => r.arrayBuffer())
  }
}
