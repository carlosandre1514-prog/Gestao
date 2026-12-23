import type { DigitalReceipt } from '../../types'
import { BRAND } from '../../brand'
import { fmtDate } from '../../lib/finance'

const brl = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qtyFmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
const PAY: Record<string, string> = { debit: 'Cartão de débito', credit: 'Cartão de crédito', pix: 'Pix', cash: 'Dinheiro', unknown: 'Não informado' }

/**
 * Comprovante digital: reconstrói o papel do cupom com os dados lidos da foto.
 * O rodapé deixa claro que é uma reprodução para controle pessoal, não o documento fiscal.
 */
export default function DigitalReceiptView({ r, compact = false, createdAt }: { r: DigitalReceipt; compact?: boolean; createdAt?: string }) {
  const itemsSum = r.items.reduce((s, i) => s + i.total, 0)
  const key = r.access_key.replace(/(\d{4})(?=\d)/g, '$1 ')
  return <div className={`paper ${compact ? 'compact' : ''}`} role="document" aria-label={`Comprovante digital de ${r.merchant || 'compra'}`}>
    <div className="paper-body">
      <header className="paper-head">
        <strong className="paper-merchant">{r.merchant || 'ESTABELECIMENTO'}</strong>
        {r.legal_name && <span>{r.legal_name}</span>}
        {r.cnpj && <span>CNPJ {r.cnpj}</span>}
        {r.address && <span>{r.address}</span>}
      </header>
      <div className="paper-rule"/>
      <div className="paper-title">{r.doc_type}</div>
      <div className="paper-row small"><span>{r.date ? fmtDate(r.date) : '--/--/----'} {r.time || ''}</span>{r.doc_number && !compact && <span>Nº {r.doc_number}</span>}</div>
      <div className="paper-rule"/>

      {r.items.length > 0 && <>
        <div className="paper-row head"><span>ITEM / DESCRIÇÃO</span><span>VALOR</span></div>
        <ol className="paper-items">{r.items.map((it, i) => <li key={i}>
          <div className="paper-row"><span className="desc">{String(i + 1).padStart(3, '0')} {it.description}</span></div>
          <div className="paper-row sub"><span>{qtyFmt(it.qty)} {it.unit} x {brl(it.unit_price)}</span><span>{brl(it.total)}</span></div>
        </li>)}</ol>
        {compact && r.items.length > 4 && <div className="paper-more">+ {r.items.length - 4} item(ns)</div>}
        <div className="paper-row small"><span>Qtd. de itens</span><span>{r.items.length}</span></div>
        <div className="paper-rule"/>
        <div className="paper-row"><span>Subtotal</span><span>{brl(r.subtotal || itemsSum)}</span></div>
      </>}
      {r.discount > 0 && <div className="paper-row"><span>Desconto</span><span>-{brl(r.discount)}</span></div>}
      <div className="paper-row total"><span>TOTAL R$</span><span>{brl(r.total)}</span></div>
      <div className="paper-rule"/>

      <div className="paper-row"><span>Forma de pagamento</span></div>
      <div className="paper-row"><span>{PAY[r.payment_method]}{r.payment_detail ? ` · ${r.payment_detail}` : ''}</span><span>{brl(r.amount_paid || r.total)}</span></div>
      {r.change > 0 && <div className="paper-row"><span>Troco</span><span>{brl(r.change)}</span></div>}

      {!compact && r.access_key && <>
        <div className="paper-rule"/>
        <div className="paper-center small">Chave de acesso</div>
        <div className="paper-center key">{key}</div>
      </>}
      {!compact && <>
        <div className="paper-rule"/>
        <div className="paper-barcode" aria-hidden="true"/>
        <div className="paper-center tiny">Reprodução digital feita pelo {BRAND.name} a partir da foto{createdAt ? ` em ${new Date(createdAt).toLocaleDateString('pt-BR')}` : ''}.<br/>Para controle pessoal. Não substitui o documento fiscal.</div>
      </>}
    </div>
  </div>
}
