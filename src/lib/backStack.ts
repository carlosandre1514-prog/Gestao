import { useEffect, useRef } from 'react'

/**
 * Botão "voltar" do Android: fecha o que está por cima (janela, menu) ou volta ao Início,
 * em vez de sair do app. Uma única entrada no histórico serve para a pilha inteira.
 */
type Entry = { close: () => unknown }
const stack: Entry[] = []
let sentinel = false
let ignore = 0
let timer = 0

function sync() {
  window.clearTimeout(timer)
  if (stack.length && !sentinel) { history.pushState({ finora: true }, ''); sentinel = true }
  // espera um instante: fechar um menu e abrir uma janela em seguida não pode mexer no histórico
  else if (!stack.length && sentinel) timer = window.setTimeout(() => { if (!stack.length && sentinel) { sentinel = false; ignore++; history.back() } }, 80)
}

if (typeof window !== 'undefined') window.addEventListener('popstate', () => {
  if (ignore) { ignore--; return }
  sentinel = false
  const top = stack[stack.length - 1]
  if (top) top.close()
  window.setTimeout(sync, 0)
})

export function useBack(active: boolean, close: () => unknown) {
  const ref = useRef(close)
  ref.current = close
  useEffect(() => {
    if (!active) return
    const entry: Entry = { close: () => ref.current() }
    stack.push(entry); sync()
    return () => { const i = stack.indexOf(entry); if (i >= 0) stack.splice(i, 1); sync() }
  }, [active])
}
