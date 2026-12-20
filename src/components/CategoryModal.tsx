import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Pipette, X } from 'lucide-react'
import type { Category, TransactionKind } from '../types'
import { CATEGORY_PALETTE } from '../lib/categories'
import { useCategories } from '../lib/categoriesContext'

type Props = {
  initial?: Category | null
  kind?: TransactionKind
  /** Quando aberta de dentro de um lançamento, o tipo já vem definido. */
  lockKind?: boolean
  onClose: () => void
  onSaved?: (c: Category) => void
}

/** Criar / editar categoria — nome, tipo e cor. Abre por cima de outros formulários (portal). */
export default function CategoryModal({ initial, kind: k0 = 'expense', lockKind, onClose, onSaved }: Props) {
  const { save, custom } = useCategories()
  const used = new Set(custom.filter(c => c.id !== initial?.id).map(c => c.color.toLowerCase()))
  const firstFree = CATEGORY_PALETTE.find(p => !used.has(p.color))?.color ?? CATEGORY_PALETTE[0].color
  const [name, setName] = useState(initial?.name ?? '')
  const [kind, setKind] = useState<TransactionKind>(initial?.kind ?? k0)
  const [color, setColor] = useState(initial?.color ?? firstFree)
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const inPalette = CATEGORY_PALETTE.some(p => p.color === color)

  async function submit() {
    setSaving(true); setErr('')
    try { const c = await save({ name, kind, color }, initial?.id); onSaved?.(c); onClose() }
    catch (e) { setErr((e as Error).message); setSaving(false) }
  }

  return createPortal(<div className="modal-backdrop top" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <div className="modal glass category-modal" role="dialog" aria-label={initial ? 'Editar categoria' : 'Nova categoria'}>
      <div className="modal-head"><div><span className="eyebrow">CATEGORIA</span><h2>{initial ? 'Editar categoria' : 'Nova categoria'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Fechar"><X size={19}/></button></div>

      <div className="cat-preview"><i style={{ background: color }}/><strong>{name.trim() || 'Nome da categoria'}</strong><span>{kind === 'income' ? 'Receita' : 'Despesa'}</span></div>

      <label>Nome<input autoFocus value={name} maxLength={30} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void submit() } }} placeholder="Ex.: Presentes, Manutenção do carro, Igreja"/></label>
      {!lockKind && !initial && <div className="kind-switch"><button type="button" className={kind === 'expense' ? 'active expense' : ''} onClick={() => setKind('expense')}>Despesa</button><button type="button" className={kind === 'income' ? 'active income' : ''} onClick={() => setKind('income')}>Receita</button></div>}

      <div>
        <span className="field-label">Cor</span>
        <div className="palette" role="radiogroup" aria-label="Cor da categoria">
          {CATEGORY_PALETTE.map(p => <button type="button" key={p.color} role="radio" aria-checked={color === p.color} aria-label={p.name + (used.has(p.color) ? ' (já usada)' : '')} title={p.name + (used.has(p.color) ? ' — já usada' : '')} className={`swatch ${color === p.color ? 'on' : ''} ${used.has(p.color) ? 'used' : ''}`} style={{ background: p.color }} onClick={() => setColor(p.color)}>{color === p.color && <Check size={15}/>}</button>)}
          <label className={`swatch custom ${!inPalette ? 'on' : ''}`} title="Escolher outra cor" style={!inPalette ? { background: color } : undefined}>
            {inPalette ? <Pipette size={15}/> : <Check size={15}/>}
            <input type="color" value={color} onChange={e => setColor(e.target.value)} aria-label="Escolher outra cor"/>
          </label>
        </div>
        <small className="muted">Cores com ponto já estão em uso por outra categoria sua. O último quadrado abre o seletor para qualquer cor.</small>
      </div>

      {err && <p className="form-error">{err}</p>}
      <div className="modal-actions"><span className="spacer"/><button type="button" className="button ghost" onClick={onClose}>Cancelar</button><button type="button" className="button primary" disabled={saving} onClick={() => void submit()}>{saving ? 'Salvando...' : initial ? 'Salvar' : 'Criar categoria'}</button></div>
    </div>
  </div>, document.body)
}

/** Seletor de categoria com a opção "Nova categoria…" no fim. */
export function CategorySelect({ kind, value, onChange, extra = [] }: { kind: TransactionKind; value: string; onChange: (v: string) => void; extra?: string[] }) {
  const { list } = useCategories()
  const [creating, setCreating] = useState(false)
  const opts = [...new Set([...list(kind), ...extra, value].filter(Boolean))]
  return <>
    <select value={value} onChange={e => (e.target.value === '__new__' ? setCreating(true) : onChange(e.target.value))}>
      {opts.map(c => <option key={c}>{c}</option>)}
      <option value="__new__">＋ Nova categoria…</option>
    </select>
    {creating && <CategoryModal kind={kind} lockKind onClose={() => setCreating(false)} onSaved={c => onChange(c.name)}/>}
  </>
}
