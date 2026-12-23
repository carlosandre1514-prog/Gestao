import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useBack } from '../../lib/backStack'
import { toastBus } from './toastBus'

type Props = {
  eyebrow?: string
  title: ReactNode
  className?: string
  /** Impede fechar enquanto algo está sendo gravado ou lido. */
  busy?: boolean
  onClose: () => void
  /** Quando informado, a janela inteira é um formulário. */
  onSubmit?: (e: FormEvent) => void
  top?: boolean
  children: ReactNode
}
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([hidden]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex="0"]'

/** Janela padrão do app: fecha com Esc, com o "voltar" do celular ou tocando fora, e mantém o foco dentro dela. */
export default function Modal({ eyebrow, title, className = '', busy, onClose, onSubmit, top, children }: Props) {
  const box = useRef<HTMLDivElement & HTMLFormElement>(null)
  const id = useId()
  const close = () => { if (!busy) onClose() }
  useBack(true, close)

  useEffect(() => {
    toastBus.dismiss()
    const before = document.activeElement as HTMLElement | null
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true })
    document.body.classList.add('modal-open')
    return () => {
      if (document.querySelectorAll('.modal-backdrop').length <= 1) document.body.classList.remove('modal-open')
      before?.focus?.({ preventScroll: true })
      // quem abriu esta janela pode estar desativado: o foco vai para a janela de baixo, senão Esc e Tab param de funcionar nela
      if (document.activeElement === document.body) [...document.querySelectorAll<HTMLElement>('.modal')].pop()?.focus({ preventScroll: true })
    }
  }, [])

  function onKeyDown(e: React.KeyboardEvent) {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); close(); return }
    if (e.key !== 'Tab') return
    const list = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(el => el.offsetParent !== null)
    if (!list.length) return
    const first = list[0], last = list[list.length - 1]
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }

  const props = { ref: box, className: `modal glass ${className}`, role: 'dialog', 'aria-modal': true, 'aria-labelledby': id, tabIndex: -1, onKeyDown } as const
  const body = <>
    <div className="modal-head"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h2 id={id}>{title}</h2></div><button type="button" className="icon-button" onClick={close} aria-label="Fechar" disabled={busy}><X size={19}/></button></div>
    {children}
  </>
  return createPortal(<div className={`modal-backdrop ${top ? 'top' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
    {onSubmit ? <form {...props} onSubmit={e => { e.stopPropagation(); onSubmit(e) }} noValidate>{body}</form> : <div {...props}>{body}</div>}
  </div>, document.body)
}
