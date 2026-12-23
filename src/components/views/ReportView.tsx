import { useMemo } from 'react'
import { FileSpreadsheet, Printer } from 'lucide-react'
import type { Transaction } from '../../types'
import { BRAND } from '../../brand'
import { byCategory, fmtDate, fmtDay, isPending, money, todayLocal, totals } from '../../lib/finance'
import { METHOD_LABEL } from '../../lib/categories'
import { toCsv } from '../../lib/exporters'
import { shareOrDownload } from '../../lib/share'
import { useFin } from '../../lib/financeContext'
import { useFeedback } from '../ui/Feedback'

/* Relatório do período: PDF (pela impressão do aparelho) e planilha. */
export default function ReportView({ items, periodLabel, fileTag }: { items: Transaction[]; periodLabel: string; fileTag: string }) {
  const { profile, cards } = useFin()
  const { toast } = useFeedback()
  const today = todayLocal(), t = totals(items), exp = byCategory(items, 'expense'), inc = byCategory(items, 'income')
  const cardName = useMemo(() => new Map(cards.map(c => [c.id, c.name])), [cards])
  const sorted = useMemo(() => [...items].sort((a, b) => a.occurred_on.localeCompare(b.occurred_on) || (a.occurred_time ?? '').localeCompare(b.occurred_time ?? '')), [items])
  async function sheet() {
    try { await shareOrDownload(new File([toCsv(items, cards)], `${BRAND.name.toLowerCase()}-${fileTag}.csv`, { type: 'text/csv' })) }
    catch (e) { if ((e as Error).name !== 'AbortError') toast({ text: 'Não consegui gerar a planilha.', tone: 'error' }) }
  }
  return <section className="panel glass report">
    <div className="panel-heading spaced no-print"><div><div><h2>Relatório do período</h2><p>Para guardar, conferir ou enviar ao contador</p></div></div><div className="data-actions"><button className="button secondary" onClick={() => void sheet()} disabled={!items.length}><FileSpreadsheet size={16}/> Planilha</button><button className="button primary" onClick={() => window.print()} disabled={!items.length}><Printer size={16}/> Gerar PDF</button></div></div>
    <div className="print-area">
      <header className="report-head"><h1>{profile?.name ?? BRAND.name}: {periodLabel}</h1><p>Gerado em {new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</p></header>
      <div className="report-kpis"><div><span>Receitas</span><b>{money(t.income)}</b></div><div><span>Despesas</span><b>{money(t.expense)}</b></div><div><span>Resultado</span><b className={t.balance < 0 ? 'negative' : 'positive'}>{money(t.balance)}</b></div><div><span>Lançamentos</span><b>{items.length}</b></div></div>
      <div className="report-cols">
        <CatTable title="Despesas por categoria" rows={exp}/>
        <CatTable title="Receitas por categoria" rows={inc}/>
      </div>
      <div className="table-plain"><table className="data-table full"><thead><tr><th>Data</th><th>Descrição</th><th className="col-wide">Onde</th><th className="col-wide">Categoria</th><th className="col-wide">Forma</th><th className="num">Valor</th></tr></thead>
        <tbody>{sorted.map(x => { const how = x.kind === 'income' ? 'Entrada' : cardName.get(x.card_id ?? '') ?? METHOD_LABEL[x.method]; return <tr key={x.id}><td><span className="col-wide">{fmtDate(x.occurred_on)}</span><span className="col-narrow">{fmtDay(x.occurred_on)}</span></td><td>{x.description}{x.installment ? ` (${x.installment.n}/${x.installment.of})` : x.is_fixed ? ' (fixa)' : ''}{isPending(x, today) ? (x.is_paid ? ' (agendado)' : x.kind === 'income' ? ' (a receber)' : ' (a pagar)') : ''}<small className="col-narrow">{[x.merchant, x.category, how].filter(Boolean).join(' · ')}</small></td><td className="col-wide">{x.merchant ?? ''}</td><td className="col-wide">{x.category}</td><td className="col-wide">{how}</td><td className={`num ${x.kind === 'income' ? 'positive' : 'negative'}`}>{x.kind === 'income' ? '+' : '−'} {money(Number(x.amount))}</td></tr> })}{!sorted.length && <tr><td colSpan={6} className="muted">Nenhum lançamento neste período.</td></tr>}</tbody>
      </table></div>
    </div>
  </section>
}
function CatTable({ title, rows }: { title: string; rows: { name: string; value: number; pct: number }[] }) {
  return <table className="data-table"><thead><tr><th>{title}</th><th className="num">Valor</th><th className="num">%</th></tr></thead><tbody>{rows.map(c => <tr key={c.name}><td>{c.name}</td><td className="num">{money(c.value)}</td><td className="num">{c.pct.toFixed(1).replace('.', ',')}%</td></tr>)}{!rows.length && <tr><td colSpan={3} className="muted">Nada no período</td></tr>}</tbody></table>
}
