import { describe, expect, it } from 'vitest'
import { decodeText, installmentIn, isCardBill, parseCsv, parseOfx, readStatementFile, toImportRows } from '../src/lib/importers'
import { matchRows } from '../src/lib/dedupe'
import { dateInInvoice } from '../src/lib/cards'
import { card, tx } from './helpers'
import type { Transaction } from '../src/types'

/* Os formatos abaixo imitam o desenho das colunas de cada banco; os dados são inventados. */
const BANKS: Record<string, [string, [string, number, string][]]> = {
  'Nubank (conta)': ['Data,Valor,Identificador,Descrição\n01/12/2026,-93.15,abc-1,Compra no débito - MERCADO\n05/12/2026,2500.00,abc-2,Transferência recebida pelo Pix - EMPRESA', [['2026-12-01', -93.15, 'Compra no débito - MERCADO'], ['2026-12-05', 2500, 'Transferência recebida pelo Pix - EMPRESA']]],
  'Nubank (cartão)': ['date,title,amount\n2026-12-01,Padaria,12.50\n2026-12-02,"Loja, a boa - Parcela 2/3",100.00', [['2026-12-01', 12.5, 'Padaria'], ['2026-12-02', 100, 'Loja, a boa - Parcela 2/3']]],
  'Inter': ['Extrato Conta Corrente\nConta ;123456\nPeríodo ;01/12/2026 a 31/12/2026\nSaldo ;1.000,00\n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n03/12/2026;Pix enviado;Joao;-1.250,00;500,00\n04/12/2026;Compra no debito;Posto;-80,55;419,45', [['2026-12-03', -1250, 'Joao'], ['2026-12-04', -80.55, 'Posto']]],
  'Bradesco (crédito e débito separados)': ['Extrato de: Ag: 1 | Conta: 2\nData;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n01/12/2026;SALDO ANTERIOR;;;;1.000,00\n02/12/2026;PIX RECEBIDO;11;300,00;;1.300,00\n03/12/2026;CONTA DE LUZ;12;;150,20;1.149,80', [['2026-12-02', 300, 'PIX RECEBIDO'], ['2026-12-03', -150.2, 'CONTA DE LUZ']]],
  'Banco do Brasil': ['"Data","Dependencia Origem","Histórico","Data do Balancete","Número do documento","Valor",\n"01/12/2026","","Saldo Anterior","","0","500.00",\n"02/12/2026","","Compra com Cartão","","9","-45.90",', [['2026-12-02', -45.9, 'Compra com Cartão']]],
  'C6': ['Data Lançamento,Data Contábil,Título,Descrição,Entrada(R$),Saída(R$),Saldo do Dia(R$)\n02/12/2026,02/12/2026,Pix enviado,Maria,0.00,70.00,10.00', [['2026-12-02', -70, 'Maria']]],
  'com D e C no valor': ['Data;Histórico;Valor\n02/12/2026;TARIFA;12,90 D\n03/12/2026;DEPOSITO;100,00 C', [['2026-12-02', -12.9, 'TARIFA'], ['2026-12-03', 100, 'DEPOSITO']]],
  'sem cabeçalho': ['02/12/2026;Farmácia;-30,00\n03/12/2026;Salário;3.000,00', [['2026-12-02', -30, 'Farmácia'], ['2026-12-03', 3000, 'Salário']]],
}

describe('extrato CSV', () => {
  for (const [bank, [csv, want]] of Object.entries(BANKS)) it(bank, () => expect(parseCsv(csv).map(r => [r.date, r.amount, r.description])).toEqual(want))
  it('ignora linhas com data impossível', () => expect(parseCsv('Data;Descrição;Valor\n99/99/2026;X;-1,00\n01/12/2026;Y;-2,00')).toHaveLength(1))
  it('guarda o identificador do banco', () => expect(parseCsv(BANKS['Nubank (conta)'][0])[0].ref).toBe('abc-1'))
  it('lê arquivo antigo em Latin-1', () => expect(decodeText(new Uint8Array([0x50, 0xe3, 0x6f]).buffer)).toBe('Pão'))
  it.each([[[0x25, 0x50, 0x44, 0x46], /PDF/], [[0x50, 0x4b, 3, 4], /Excel/]])('explica quando o arquivo não serve', async (bytes, msg) => {
    await expect(readStatementFile(new File([new Uint8Array(bytes as number[])], 'x.csv'), 'bank', 'Automática')).rejects.toThrow(msg as RegExp)
  })
})

const ofx = (rows: [string, string, string, string][]) => `OFXHEADER:100\n<OFX><BANKACCTFROM><ACCTID>777</BANKACCTFROM><BANKTRANLIST>${rows.map(([d, v, id, m]) => `<STMTTRN><TRNTYPE>OTHER<DTPOSTED>${d}120000[-3:BRT]<TRNAMT>${v}<FITID>${id}<MEMO>${m}</STMTTRN>`).join('\n')}</BANKTRANLIST></OFX>`

describe('extrato OFX', () => {
  it('lê data, valor com vírgula ou ponto e texto com &', () => {
    const r = parseOfx(ofx([['20261201', '-93.15', 'A', 'BAR &amp; CIA'], ['20261202', '-1.250,00', 'B', 'ALUGUEL']]))
    expect(r.map(x => [x.date, x.amount, x.description])).toEqual([['2026-12-01', -93.15, 'BAR & CIA'], ['2026-12-02', -1250, 'ALUGUEL']])
  })
  it('banco que repete o identificador não faz sumir lançamento', () => {
    const r = parseOfx(ofx([['20261201', '-4.40', 'X', 'METRO'], ['20261201', '-4.40', 'X', 'METRO']]))
    expect(r).toHaveLength(2); expect(r[0].ref).not.toBe(r[1].ref)
  })
})

describe('fatura do cartão', () => {
  it('compra vem positiva; estorno abate da fatura; o pagamento da anterior vem desmarcado', () => {
    const rows = toImportRows(parseCsv('date,title,amount\n2026-12-01,Padaria,12.50\n2026-12-02,Pagamento recebido,-500.00\n2026-12-03,Estorno,-20.00'), 'card', 'Automática')
    expect(rows.map(r => [r.kind, r.selected])).toEqual([['expense', true], ['income', false], ['income', true]])
    expect(rows[1].note).toMatch(/fatura anterior/)
  })
  it('loja com "pagamentos" no nome é compra; o pagamento da fatura sai desmarcado mesmo sem o sinal de menos', () => {
    const rows = toImportRows(parseCsv('date,title,amount\n2026-12-01,SUMUP PAGAMENTOS LANCHE,12.50\n2026-12-02,PAGAMENTO ON LINE,-500.00\n2026-12-03,Pagamento de fatura,500.00'), 'card', 'Automática')
    expect(rows.map(r => r.selected)).toEqual([true, false, false])
  })
  it('no extrato, o pagamento da fatura só fica de fora para quem lança as compras do cartão', () => {
    const raw = parseCsv('Data;Descrição;Valor\n05/12/2026;PAGAMENTO FATURA CARTAO;-800,00')
    expect(toImportRows(raw, 'bank', 'Automática')[0].selected).toBe(false)
    const [r] = toImportRows(raw, 'bank', 'Automática', undefined, 'none')
    expect(r.selected).toBe(true); expect(r.note).toMatch(/um gasto só/)
  })
  it.each([
    ['Pagamento de fatura', true], ['PAGAMENTO FATURA CARTAO', true], ['PGTO FAT CARTAO C6', true], ['DEBITO AUT. FAT.CARTAO MASTERCARD', true], ['Pagto cartão crédito', true], ['PAGAMENTO FATURA CARTAO AMAZON', true],
    ['PAGAMENTO FATURA VIVO', false], ['DEB AUT FATURA ENEL', false], ['PAGTO CARTORIO 2 OFICIO', false], ['PAG*CARTUCHOS EXPRESS', false], ['COMPRA CARTAO DEB MC 05/12 PADARIA', false], ['Pagamento com cartão de débito', false],
  ])('pagamento da fatura do cartão no extrato: %s → %s', (text, want) => expect(isCardBill(text)).toBe(want))
  it('entende a parcela escrita de vários jeitos, sem confundir com data', () => {
    expect(['Loja - Parcela 3/10', 'LOJA X 03/10', 'LOJA (2/12)', 'PARC 1 DE 6 LOJA', 'Loja parc. 2/3'].map(installmentIn)).toEqual([{ n: 3, of: 10 }, { n: 3, of: 10 }, { n: 2, of: 12 }, { n: 1, of: 6 }, { n: 2, of: 3 }])
    expect(['UBER 24/7', 'COMPRA 12/12/2026', 'POSTO KM 101', 'LOJA 1/1', 'PIZZARIA 5/4'].map(installmentIn)).toEqual([undefined, undefined, undefined, undefined, undefined])
  })
  it('banco que exporta as compras negativas', () => {
    const rows = toImportRows(parseCsv('Data;Descrição;Valor\n01/12/2026;A;-10,00\n01/12/2026;B;-20,00\n01/12/2026;C;-30,00\n02/12/2026;D;-5,00\n03/12/2026;PAGAMENTO;65,00'), 'card', 'Automática')
    expect(rows.map(r => r.kind)).toEqual(['expense', 'expense', 'expense', 'expense', 'income'])
  })
})

describe('sem duplicar', () => {
  const file = 'Data;Descrição;Valor\n01/12/2026;MERCADO;-93,15\n01/12/2026;ONIBUS;-4,40\n01/12/2026;ONIBUS;-4,40\n02/12/2026;UBER;-40,00'
  const rows = () => toImportRows(parseCsv(file), 'bank', 'Automática')
  const saved = (rs = rows()) => rs.map((r, i): Transaction => tx({ id: `i${i}`, source: 'import', description: r.description, amount: r.amount, kind: r.kind, method: r.method, occurred_on: r.occurred_on, import_ref: r.ref }))
  it('importar o mesmo extrato duas vezes não traz nada', () => expect(matchRows(rows(), saved()).filter(r => r.selected)).toHaveLength(0))
  it('duas passagens iguais no mesmo dia são duas compras', () => {
    const only = saved().slice(0, 2) // só uma das passagens já tinha entrado
    expect(matchRows(rows(), only).filter(r => r.selected).map(r => r.description)).toEqual(['ONIBUS', 'UBER'])
  })
  it('compra que já entrou pela foto fica desmarcada, com aviso', () => {
    const [m] = matchRows(rows(), [tx({ source: 'receipt', amount: 93.15, merchant: 'Bom Preço', occurred_on: '2026-11-30' })])
    expect(m).toMatchObject({ selected: false, match: { type: 'similar', label: 'Bom Preço' } })
  })
  it('pagamento de conta em aberto marca a conta como paga em vez de criar outra', () => {
    const [m] = matchRows(rows(), [tx({ description: 'Feira do mês', amount: 93.15, is_paid: false, is_fixed: true, occurred_on: '2026-12-06' })])
    expect(m).toMatchObject({ selected: true, match: { type: 'settle', label: 'Feira do mês' } })
  })
  it('valor igual em data distante, ou no crédito, não é a mesma compra', () => {
    expect(matchRows(rows(), [tx({ amount: 40, occurred_on: '2026-12-20' }), tx({ amount: 93.15, method: 'credit', occurred_on: '2026-12-01' })]).every(r => r.selected)).toBe(true)
  })
  it('o pagamento da fatura no extrato quita a fatura certa, pelo valor exato e perto do vencimento', () => {
    const c = card(), open = [{ card: c, month: '2026-12', due: '2026-12-10', open: 800 }, { card: c, month: '2027-01', due: '2027-01-10', open: 800 }]
    const r = toImportRows(parseCsv('Data;Descrição;Valor\n09/12/2026;PAGAMENTO FATURA CARTAO;-800,00\n09/12/2026;PAGAMENTO FATURA CARTAO;-650,00\n09/12/2026;PIX JOAO;-800,00'), 'bank', 'Automática')
    const [a, b, d] = matchRows(r, [], { invoices: open })
    expect(a).toMatchObject({ selected: true, note: undefined, match: { type: 'invoice', id: 'c1:2026-12', label: 'fatura Roxinho', date: '2026-12-10' } })
    expect([b.selected, b.match]).toEqual([false, undefined]); expect(b.note).toMatch(/em Cartões/)
    expect([d.selected, d.match]).toEqual([true, undefined]) // valor igual sem falar em fatura não basta
  })
  it('compra igual em outro cartão não é a mesma compra', () => {
    const r = toImportRows(parseCsv('date,title,amount\n2026-12-10,Netflix,55.90'), 'card', 'Automática')
    const other = tx({ amount: 55.9, method: 'credit', card_id: 'c2', invoice_month: '2027-01', is_paid: false, occurred_on: '2026-12-10' })
    const [m] = matchRows(r, [other], { cardId: 'c1', invoiceMonth: '2027-01' })
    expect([m.selected, m.match]).toEqual([true, undefined])
    expect(matchRows(r, [{ ...other, card_id: null, invoice_month: null }], { cardId: 'c1', invoiceMonth: '2027-01' })[0].match?.type).toBe('similar') // sem cartão definido: pode ser
  })
  it('usa o identificador do banco mesmo quando a descrição foi editada', () => {
    const r = toImportRows(parseCsv(BANKS['Nubank (conta)'][0]), 'bank', 'Automática')
    expect(matchRows(r, [tx({ source: 'import', import_ref: 'abc-1', amount: 93.15, description: 'Feira', occurred_on: '2026-12-01' })])[0].match?.type).toBe('same')
  })
  it('importar a mesma fatura parcelada duas vezes não repete, mesmo com a data ajustada para o mês da parcela', () => {
    const c = card(), r = toImportRows(parseCsv('date,title,amount\n2026-10-05,Loja - Parcela 3/10,100.00'), 'card', 'Automática')
    const occurred_on = dateInInvoice('2026-10-05', c, '2027-01')
    const p = tx({ source: 'import', description: r[0].description, amount: 100, method: 'credit', card_id: 'c1', invoice_month: '2027-01', occurred_on, installment: r[0].installment })
    expect(occurred_on).toBe('2026-12-05')
    expect(matchRows(r, [p], { cardId: 'c1', invoiceMonth: '2027-01' })[0]).toMatchObject({ selected: false, match: { type: 'same' } })
    expect(matchRows(r, [p], { cardId: 'c1', invoiceMonth: '2027-02' })[0].match).toBeUndefined() // a fatura seguinte traz outra parcela
  })
  it('na fatura, reconhece a parcela pelo mês da fatura, não pela data', () => {
    const r = toImportRows(parseCsv('date,title,amount\n2026-10-05,Loja - Parcela 3/10,100.00'), 'card', 'Automática')
    const p = tx({ amount: 100, method: 'credit', card_id: 'c1', invoice_month: '2027-01', is_paid: false, occurred_on: '2026-12-05', installment: { n: 3, of: 10 } })
    expect(matchRows(r, [p], { cardId: 'c1', invoiceMonth: '2027-01' })[0]).toMatchObject({ selected: false, match: { type: 'similar' } })
  })
})
