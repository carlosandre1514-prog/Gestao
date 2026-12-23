/* Service worker do app: guarda tudo no aparelho para abrir sem internet. */
const CACHE = 'finora-__VERSION__'
const OCR = 'finora-ocr-__OCR__'
const FILES = __FILES__
const url = f => new URL(f, self.registration.scope).href

self.addEventListener('install', event => {
  // no-cache: nunca monta a versão nova com arquivos velhos guardados pelo navegador
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(url(f), { cache: 'no-cache' })))).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  // Guarda também a versão anterior: uma aba que ficou aberta continua achando os arquivos dela.
  event.waitUntil(caches.keys().then(keys => {
    const app = keys.filter(k => /^finora-[0-9a-f]{12}$/.test(k) && k !== CACHE)
    const old = [...app.slice(0, -1), ...keys.filter(k => k.startsWith('finora-ocr-') && k !== OCR)]
    return Promise.all(old.map(k => caches.delete(k)))
  }).then(() => self.clients.claim()))
})

const home = async () => (await (await caches.open(CACHE)).match(url('index.html'))) || caches.match(url('index.html'))

/** Página: tenta a internet por até 3 segundos (para pegar atualizações); com rede ruim, abre a cópia salva. */
async function page(req) {
  const net = fetch(req)
  net.catch(() => {})
  const saved = await home()
  if (!saved) return net
  try {
    const res = await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('lento')), 3000))])
    return res.ok ? res : saved
  } catch { return saved }
}

async function asset(req) {
  const current = await caches.open(CACHE)
  const hit = (await current.match(req)) || (await caches.match(req))
  if (hit) return hit
  const res = await fetch(req)
  if (res.ok && res.type === 'basic') {
    const store = new URL(req.url).pathname.includes('/ocr/') ? await caches.open(OCR) : current
    // sem espaço para guardar não é motivo para falhar: o arquivo já foi baixado
    try { await store.put(req, res.clone()) } catch { /* aparelho cheio */ }
  }
  return res
}

/** Imagem compartilhada por outro app (banco, galeria): guarda e abre o leitor de comprovantes. */
async function shared(req) {
  const file = (await req.formData()).get('foto')
  if (file && file.size) await (await caches.open('finora-compartilhado')).put(url('compartilhado'), new Response(file, { headers: { 'Content-Type': file.type || 'image/jpeg' } }))
  return Response.redirect(url('?acao=compartilhado'), 303)
}

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method === 'POST' && req.url === url('compartilhar')) { event.respondWith(shared(req)); return }
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return
  if (req.mode === 'navigate') {
    // só a tela do app abre sem internet; páginas soltas (termos, vendas) vêm da rede ou da cópia delas
    const path = new URL(req.url).pathname, scope = new URL(self.registration.scope).pathname
    if (path === scope || path === `${scope}index.html`) event.respondWith(page(req))
    return
  }
  event.respondWith(asset(req))
})
