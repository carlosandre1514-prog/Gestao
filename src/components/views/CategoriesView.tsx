import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import type { Category, TransactionKind } from '../../types'
import { buildColorMap, EXPENSE_CATEGORIES, INCOME_CATEGORIES, OTHER_COLOR } from '../../lib/categories'
import { plural } from '../../lib/finance'
import { useFin } from '../../lib/financeContext'
import { useFeedback } from '../ui/Feedback'
import CategoryModal from '../CategoryModal'

export default function CategoriesView() {
  const { items, categories: custom, deleteCategory } = useFin()
  const { ask, act } = useFeedback()
  const [editing, setEditing] = useState<{ cat?: Category | null; kind: TransactionKind } | null>(null)
  const count = (name: string, kind: TransactionKind) => items.filter(t => t.kind === kind && t.category === name).length

  async function remove(c: Category) {
    const n = count(c.name, c.kind)
    if (await ask({ title: `Excluir a categoria ${c.name}?`, body: n ? `${plural(n, 'lançamento continua', 'lançamentos continuam')} com esse nome, mas nos gráficos aparecem em "Outras".` : undefined, choices: [{ id: 'ok', label: 'Excluir categoria', tone: 'danger' }] })) await act('Categoria excluída.', deleteCategory(c))
  }
  const block = (kind: TransactionKind) => {
    const mine = custom.filter(c => c.kind === kind)
    const defaults = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
    const auto = buildColorMap([...defaults].sort((a, b) => count(b, kind) - count(a, kind)).filter(n => count(n, kind) > 0), mine)
    return <article className="panel glass cat-block">
      <div className="panel-heading"><div><div><h2>{kind === 'income' ? 'Categorias de receita' : 'Categorias de despesa'}</h2><p>{mine.length ? plural(mine.length, 'criada por você', 'criadas por você') : 'Nenhuma criada por você ainda'}</p></div></div>
        <button className="button secondary" onClick={() => setEditing({ kind })}><Plus size={15}/> Nova</button></div>
      {mine.length > 0 && <div className="cat-list">{mine.map(c => <div className="cat-item" key={c.id}>
        <i style={{ background: c.color }}/><div><strong>{c.name}</strong><span>{plural(count(c.name, kind), 'lançamento', 'lançamentos')} neste perfil</span></div>
        <button className="icon-button" onClick={() => setEditing({ cat: c, kind })} aria-label={`Editar ${c.name}`}><Pencil size={15}/></button>
        <button className="icon-button" onClick={() => void remove(c)} aria-label={`Excluir ${c.name}`}><Trash2 size={15}/></button>
      </div>)}</div>}
      <span className="field-label">Padrão do app</span>
      <div className="cat-chips">{defaults.map(n => <span key={n} className="cat-chip"><i style={{ background: auto.get(n) ?? OTHER_COLOR }}/>{n}</span>)}</div>
    </article>
  }
  return <section className="cat-grid">
    {block('expense')}
    {block('income')}
    <p className="muted small cat-note">As categorias padrão recebem cores automáticas conforme o uso; as que ficam cinza aparecem como "Outras" nos gráficos. As suas sempre aparecem com a cor que você escolheu.</p>
    {editing && <CategoryModal initial={editing.cat} kind={editing.kind} onClose={() => setEditing(null)}/>}
  </section>
}
