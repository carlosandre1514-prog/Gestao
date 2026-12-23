import type { Card, Recurrence, Transaction } from '../types'
import { METHOD_LABEL } from './categories'
import { addDays, dayIn, fmtDate, isScheduled, shiftMonth, todayLocal } from './finance'
import { invoiceDue, openInvoice } from './cards'
import type { DueItem } from './due'

/* ───────────── Planilha (CSV) ───────────── */
/** Aspas quando preciso e proteção contra fórmula: um texto começando com "=" não pode virar comando no Excel. */
const cell = (v: string | number | null | undefined) => {
  let s = String(v ?? '')
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(items: Transaction[], cards: Card[] = [], today = todayLocal()) {
  const cardName = new Map(cards.map(c => [c.id, c.name]))
  const head = ['Data', 'Hora', 'Tipo', 'Descrição', 'Local', 'Categoria', 'Forma', 'Cartão', 'Parcela', 'Fixa', 'Situação', 'Valor']
  const rows = [...items].sort((a, b) => a.occurred_on.localeCompare(b.occurred_on)).map(t => [
    fmtDate(t.occurred_on), t.occurred_time?.slice(0, 5), t.kind === 'income' ? 'Receita' : 'Despesa', t.description, t.merchant, t.category,
    t.kind === 'income' ? '' : METHOD_LABEL[t.method], cardName.get(t.card_id ?? ''), t.installment ? `${t.installment.n} de ${t.installment.of}` : '',
    t.is_fixed ? 'Sim' : 'Não', isScheduled(t, today) ? 'Agendado' : t.is_paid ? (t.kind === 'income' ? 'Recebido' : 'Pago') : (t.kind === 'income' ? 'A receber' : 'A pagar'),
  ].map(cell).concat(((t.kind === 'income' ? 1 : -1) * Number(t.amount)).toFixed(2).replace('.', ',')))
  // o caractere inicial (BOM) faz o Excel em português abrir os acentos certos
  return `\uFEFF${[head, ...rows].map(r => r.join(';')).join('\r\n')}\r\n`
}

/* ───────────── Agenda do celular (.ics) ───────────── */
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/([;,])/g, '\\$1').replace(/\n/g, '\\n')
const ymd = (iso: string) => iso.replace(/-/g, '')
/** Linhas do formato iCalendar têm no máximo 75 bytes; o resto continua na linha de baixo. */
function fold(line: string) {
  const out: string[] = []
  let cur = '', size = 0
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length
    if (size + b > 73) { out.push(cur); cur = ' '; size = 1 }
    cur += ch; size += b
  }
  return [...out, cur].join('\r\n')
}
/** Dia 29, 30 ou 31: usa o último dia que existir no mês. */
const byDay = (day: number) => (day <= 28 ? `BYMONTHDAY=${day}` : `BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1`)

/** Vencimentos para a agenda do celular, com aviso às 9h da véspera. Contas fixas e faturas se repetem sozinhas. */
export function toIcs(rules: Recurrence[], cards: Card[], dues: DueItem[], today: string, brand = 'Finora') {
  const stamp = `${ymd(today)}T120000Z`
  const event = (uid: string, title: string, date: string, rrule?: string) => [
    'BEGIN:VEVENT', `UID:${uid}@finora`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(addDays(date, 1))}`,
    `SUMMARY:${esc(title)}`, ...(rrule ? [`RRULE:${rrule}`] : []), 'TRANSP:TRANSPARENT',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title)}`, 'TRIGGER:-PT15H', 'END:VALARM', 'END:VEVENT',
  ]
  const lines: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${brand}//Vencimentos//PT-BR`, 'CALSCALE:GREGORIAN', `X-WR-CALNAME:Contas do ${brand}`]
  for (const r of rules) {
    if (r.kind !== 'expense' || r.card_id || (r.end && r.end < today.slice(0, 7))) continue
    let first = r.start
    while (dayIn(first, r.day) < today) first = shiftMonth(first, Math.max(1, r.every))
    if (r.end && first > r.end) continue
    const until = r.end ? `;UNTIL=${ymd(dayIn(r.end, 31))}` : ''
    lines.push(...event(r.id, `${r.auto_paid ? 'Débito automático:' : 'Pagar'} ${r.description}`, dayIn(first, r.day), `FREQ=MONTHLY;INTERVAL=${r.every};${byDay(r.day)}${until}`))
  }
  for (const c of cards) lines.push(...event(`card-${c.id}`, `Fatura ${c.name}`, nextDue(c, today), `FREQ=MONTHLY;${byDay(c.due_day)}`))
  for (const d of dues) if (d.tx && !d.tx.recurrence_id && d.date >= today) lines.push(...event(d.tx.id, `Pagar ${d.title}`, d.date))
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
function nextDue(c: Card, today: string) {
  const open = openInvoice(c, today)
  const prev = invoiceDue(c, shiftMonth(open, -1))
  return prev >= today ? prev : invoiceDue(c, open)
}
