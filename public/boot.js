/* Se o app não abrir (internet caiu no meio, atualização incompleta), mostra o que fazer em vez de uma tela vazia. */
(function () {
  function help() {
    var el = document.getElementById('boot-help')
    if (el && !document.documentElement.dataset.ready) el.hidden = false
  }
  window.addEventListener('error', function (e) {
    var t = e.target
    if (t && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) help()
    else setTimeout(help, 1500)
  }, true)
  setTimeout(help, 12000)
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#boot-retry')) return
    // Apaga só os arquivos do app guardados no aparelho. Os lançamentos ficam em outro lugar e não são tocados.
    var jobs = []
    if (window.caches) jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('finora-') === 0 }).map(function (k) { return caches.delete(k) })) }))
    if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister() })) }))
    var go = function () { location.reload() }
    Promise.all(jobs).then(go, go)
  })
})()
