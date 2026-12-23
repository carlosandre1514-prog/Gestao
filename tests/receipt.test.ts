import { describe, expect, it } from 'vitest'
import { mod11, validCnpj } from '../src/lib/cnpj'
import { keyFromQr, parseDigitalReceipt, receiptConfidence, repairItems, validKey } from '../src/lib/receiptScan'
import { cleanText } from '../src/lib/scanImage'

const today = '2026-12-23'
const read = (text: string, qr?: string) => parseDigitalReceipt(text, { today, qr })
/** Chave de acesso de mentira com dígito verificador certo. */
const KEY = (() => { const base = '3526121234567800019565001000123456100123456'; for (let d = 0; d < 10; d++) if (validKey(base + d)) return base + d; return '' })()

const NFCE = `SUPERMERCADO BOM PRECO
BOM PRECO COMERCIO DE ALIMENTOS LTDA
CNPJ: 12.345.678/0001-95 IE: 123456789
AV. BRASIL, 1500 - CENTRO
SAO PAULO - SP
DOCUMENTO AUXILIAR DA NOTA FISCAL
DE CONSUMIDOR ELETRONICA
CODIGO DESCRICAO QTD UN VL UNIT VL TOTAL
001 7891000100103 ARROZ TIPO 1 5KG
1 UN X 24,90 24,90
002 7894900011517 REFRIG COLA 2L
2 UN X 9,49 18,98
003 BANANA PRATA KG
0,850 KG X 6,99 5,94
004 7891149103102 CAFE PILAO 500G
1 UN X 18,79 18,79
005 7896004000015 LEITE INTEGRAL 1L
6 UN X 4,59 27,54
QTD. TOTAL DE ITENS 5
VALOR TOTAL R$ 96,15
DESCONTO R$ 3,00
VALOR A PAGAR R$ 93,15
FORMA DE PAGAMENTO VALOR PAGO
CARTAO DE DEBITO 93,15
NFC-e n 000123456 Serie 001
Emissao: 19/12/2026 18:32:10`

describe('nota fiscal de mercado', () => {
  it('lê todos os dados de um cupom limpo', () => {
    const r = read(NFCE)
    expect(r).toMatchObject({ merchant: 'SUPERMERCADO BOM PRECO', legal_name: 'BOM PRECO COMERCIO DE ALIMENTOS LTDA', cnpj: '12.345.678/0001-95', date: '2026-12-19', time: '18:32', total: 93.15, discount: 3, subtotal: 96.15, payment_method: 'debit', doc_number: '000123456' })
    expect(r.items.map(i => [i.description, i.qty, i.unit, i.unit_price, i.total])).toEqual([['ARROZ TIPO 1 5KG', 1, 'UN', 24.9, 24.9], ['REFRIG COLA 2L', 2, 'UN', 9.49, 18.98], ['BANANA PRATA KG', 0.85, 'KG', 6.99, 5.94], ['CAFE PILAO 500G', 1, 'UN', 18.79, 18.79], ['LEITE INTEGRAL 1L', 6, 'UN', 4.59, 27.54]])
    expect(receiptConfidence(r)).toBe('alta')
  })
  it('papel amassado: acerta o total por votação, conserta os itens e o ano', () => {
    const r = read(NFCE.replace('VALOR TOTAL R$ 96,15', 'VALOR TOTAL R$ 26,15').replace('VALOR A PAGAR', 'vatoR À PAGAR').replace('DEBITO 93,15', 'DEBITO 03,15')
      .replace('9,49 18,98', '9,49 18,9?').replace('0,850 KG X 6,99 5,94', '9,856 KG X 6,99 5,9').replace('18,79 18,79', '18,79 28,7?').replace('4,59 27,54', '4,59').replace('19/12/2026', '19/12/2076'))
    expect(r.total).toBe(93.15); expect(r.date).toBe('2026-12-19')
    expect(r.items.map(i => i.total)).toEqual([24.9, 18.98, 5.94, 18.79, 27.54]); expect(r.items[2].qty).toBe(0.85)
  })
  it('sujeira acima do nome não vira nome da loja', () => { expect(read(`ERAS NETOS FAERS\na a A A o\n27 CS MSc Oca\nxx\nyy\nzz\n${NFCE}`).merchant).toBe('SUPERMERCADO BOM PRECO') })
  it('pagamento em dinheiro com troco', () => {
    const r = read('PADARIA CENTRAL\nCNPJ 12.345.678/0001-95\nPAO FRANCES 1 UN X 7,50 7,50\nCAFE 1 UN X 5,00 5,00\nTOTAL R$ 12,50\nDINHEIRO 20,00\nTROCO 7,50\n10/11/26 07:15')
    expect(r).toMatchObject({ total: 12.5, change: 7.5, amount_paid: 20, payment_method: 'cash', date: '2026-11-10', time: '07:15' })
  })
  it('tributos aproximados não são o total', () => { expect(read('LOJA X\nTOTAL R$ 50,00\nVALOR APROX TRIBUTOS R$ 71,20\nTRIBUTOS TOTAIS LEI 12741 R$ 71,20').total).toBe(50) })
  it('valor de mil reais e valor na linha de baixo', () => {
    expect(read('LOJA DE MOVEIS\nVALOR TOTAL R$ 1.249,90').total).toBe(1249.9)
    expect(read('LOJA DE MOVEIS\nVALOR A PAGAR R$\n1.249,90').total).toBe(1249.9)
  })
})

describe('maquininha e Pix', () => {
  it('via do cartão parcelado', () => {
    const r = read('CIELO\nVIA CLIENTE\nRESTAURANTE SABOR MINEIRO\n12.345.678/0001-95\nVISA CREDITO\n************1234\nPARCELADO LOJA 3X\nVALOR: 150,00\n05/12/26 12:45\nAUT: 123456 DOC: 987654')
    expect(r).toMatchObject({ merchant: 'RESTAURANTE SABOR MINEIRO', total: 150, payment_method: 'credit', payment_detail: 'VISA · final 1234 · 3x', date: '2026-12-05', time: '12:45', doc_type: 'Comprovante de cartão', items: [] })
  })
  it('Pix com data por extenso e nome do recebedor', () => {
    const r = read('Comprovante de\ntransferência\n19 DEZ 2026 - 18:32:10\nValor R$ 45,90\nTipo de transferência Pix\nDestino\nNome Padaria Central Ltda\nCNPJ 12.345.678/0001-95\nInstituição BANCO X\nOrigem\nNome Fulano de Tal')
    expect(r).toMatchObject({ merchant: 'Padaria Central Ltda', total: 45.9, date: '2026-12-19', time: '18:32', payment_method: 'pix' })
  })
  it('Pix com "para" na mesma linha', () => {
    const r = read('Pix enviado\nvalor da transação R$ 1.200,00\npara JOSE DA SILVA REFORMAS\nrealizado em 02/12/2026 às 09h05')
    expect(r).toMatchObject({ merchant: 'JOSE DA SILVA REFORMAS', total: 1200, date: '2026-12-02', time: '09:05' })
  })
})

describe('datas e chave de acesso', () => {
  it('comprovante nunca é do futuro', () => { expect(read('LOJA\nTOTAL 10,00\n25/12/2026').date).toBe('2025-12-25'); expect(read('LOJA\nTOTAL 10,00\n24/12/2026').date).toBe('2026-12-24') })
  it('CNPJ com letras (empresas abertas desde 31/07/2026) e CNPJ lido errado', () => {
    expect(['12.ABC.345/01DE-35', '12abc34501de35', '12.345.678/0001-95'].map(validCnpj)).toEqual([true, true, true])
    expect(['12.ABC.345/01DE-36', '12.345.678/0001-90', '00.000.000/0000-00', '', '123'].map(validCnpj)).toEqual([false, false, false, false, false])
    const cupom = NFCE.replaceAll('12.345.678/0001-95', '12.ABC.345/01DE-35')
    expect(read(cupom)).toMatchObject({ merchant: 'SUPERMERCADO BOM PRECO', cnpj: '12.ABC.345/01DE-35', total: 93.15 })
    expect(read(NFCE.replaceAll('0001-95', '0001-90')).cnpj).toBe('')
    const base = '352612' + '12ABC34501DE35' + '65001000123456100123456', key = base + mod11(base)
    expect(key).toHaveLength(44); expect(validKey(key)).toBe(true); expect(validKey(key.replace('ABC', 'ABD'))).toBe(false)
    expect(read(`LOJA NOVA\nTOTAL R$ 10,00\nChave de acesso\n${key.replace(/(.{4})/g, '$1 ')}`)).toMatchObject({ access_key: key, cnpj: '12.ABC.345/01DE-35' })
    expect(keyFromQr(`https://www.nfce.fazenda.sp.gov.br/qrcode?p=${key}|2|1|1|ABCDEF`)).toBe(key)
  })
  it('dígito verificador da chave', () => { expect(KEY).toHaveLength(44); expect(validKey(KEY)).toBe(true); expect(validKey(KEY.replace('3526', '3527'))).toBe(false); expect(validKey('123')).toBe(false) })
  it('QR Code da nota corrige CNPJ, número e mês', () => {
    const qr = `https://www.nfce.fazenda.sp.gov.br/qrcode?p=${KEY}|2|1|1|ABC`
    expect(keyFromQr(qr)).toBe(KEY)
    expect(read(NFCE.replace('0001-95', '0001-20').replace('19/12/2026', '19/11/2026'), qr)).toMatchObject({ cnpj: '12.345.678/0001-95', date: '2026-12-19', doc_number: '123456', access_key: KEY })
  })
})

describe('conserto de itens e limpeza do texto', () => {
  const it2 = (qty: number, unit_price: number, total: number, unit = 'UN') => ({ description: 'X', qty, unit, unit_price, total })
  it('não mexe quando a conta não fecha', () => { const list = [it2(1, 10, 10), it2(2, 5, 9)]; expect(repairItems(list, 33)).toBe(list) })
  it('quantidade em unidade tem que ser inteira', () => { const list = [it2(1, 10, 10), it2(3, 4, 5)]; expect(repairItems(list, 17)).toBe(list) })
  it('descarta palavras sem confiança nas pontas e linhas que são só ruído', () => {
    const w = (text: string, confidence: number) => ({ text, confidence })
    expect(cleanText([{ confidence: 20, words: [w('Desen', 9), w('tee', 19)] }, { confidence: 45, words: [w('2', 0), w('SUPERMERCADO', 91), w('BOM', 96), w('..', 0)] }, { confidence: 81, words: [w('ARROZ', 96), w('5KG', 30)] }])).toBe('SUPERMERCADO BOM\nARROZ 5KG')
  })
})
