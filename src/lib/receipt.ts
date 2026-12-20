import { guessCategory } from './categories'
import { parseAmount, parseDate } from './finance'
import type { PaymentMethod } from '../types'

export interface ReceiptData {
  is_receipt: boolean
  merchant: string
  amount: number
  date: string
  time: string
  category: string
  payment_method: PaymentMethod | 'unknown'
  description: string
  confidence: 'alta' | 'media' | 'baixa'
  engine: 'ocr'
}

/** Reduz a foto (máx. 1600px, JPEG) para enviar rápido pelo celular. */
export async function compressImage(file: File, maxSide = 1800): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Falha ao processar a imagem.'))), 'image/jpeg', 0.85))
}

/** Aumenta o contraste e converte para tons de cinza — melhora bastante a leitura de cupons. */
async function prepareForOcr(image: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(image)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width; canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0); bitmap.close()
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const px = img.data
  let min = 255, max = 0
  const gray = new Uint8ClampedArray(px.length / 4)
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
    gray[j] = g; if (g < min) min = g; if (g > max) max = g
  }
  const range = Math.max(1, max - min)
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const v = Math.min(255, Math.max(0, ((gray[j] - min) / range) * 255 * 1.15 - 10))
    px[i] = px[i + 1] = px[i + 2] = v
  }
  ctx.putImageData(img, 0, 0)
  return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('Falha ao preparar a imagem.'))), 'image/png'))
}

/**
 * Lê o comprovante no próprio aparelho (OCR com Tesseract). Nenhuma imagem sai do celular:
 * o leitor e o dicionário de português vêm junto com o app (pasta /ocr) e funcionam offline.
 */
export async function analyzeReceipt(image: Blob, onProgress?: (msg: string) => void): Promise<ReceiptData> {
  onProgress?.('Preparando o leitor...')
  const { createWorker } = await import('tesseract.js')
  const base = `${import.meta.env.BASE_URL}ocr`
  const worker = await createWorker('por', 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    workerBlobURL: false,
    logger: m => { if (m.status === 'recognizing text') onProgress?.(`Lendo o comprovante... ${Math.round(m.progress * 100)}%`) },
  })
  try {
    const { data } = await worker.recognize(await prepareForOcr(image))
    return parseReceiptText(data.text)
  } finally {
    await worker.terminate()
  }
}

const MONEY = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})(?!\d)/g

/** Heurísticas para cupom fiscal / comprovante de maquininha / Pix. Exportada para testes. */
export function parseReceiptText(text: string): ReceiptData {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const upper = text.toUpperCase()

  // Valor: prioriza linhas com TOTAL / VALOR PAGO; senão, o maior valor monetário do cupom.
  let amount = 0
  const totalLine = [...lines].reverse().find(l => /(VALOR\s+(TOTAL|PAGO|A\s+PAGAR|DA\s+COMPRA|DO\s+PIX|TRANSFERIDO))|(^|\s)TOTAL(\s|:|$)/i.test(l) && /\d+[.,]\d{2}/.test(l) && !/SUB\s?TOTAL|TROCO|ITENS|TRIBUTOS/i.test(l))
  if (totalLine) amount = Math.max(...[...totalLine.matchAll(MONEY)].map(m => parseAmount(m[1])).filter(Number.isFinite), 0)
  if (!amount) {
    const all = [...text.matchAll(MONEY)].map(m => parseAmount(m[1])).filter(n => Number.isFinite(n) && n < 100000)
    amount = all.length ? Math.max(...all) : 0
  }

  const dateMatch = text.match(/(\d{2})[/.-](\d{2})[/.-](\d{4}|\d{2})/)
  const date = (dateMatch && parseDate(dateMatch[0])) || ''
  const timeMatch = text.match(/\b([01]\d|2[0-3])[:h]([0-5]\d)(?::[0-5]\d)?\b/)
  const time = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : ''

  const skip = /CNPJ|CPF|CUPOM|NFC|NOTA FISCAL|DOCUMENTO|EXTRATO|COMPROVANTE|ENDERE|RUA |AV\.|AVENIDA|CEP|TEL|IE:|IM:|DATA|HORA|VIA |^\W*$|^\d/i
  const merchantLine = lines.slice(0, 8).find(l => l.replace(/[^A-Za-zÀ-ú]/g, '').length >= 3 && !skip.test(l))
  const pixTo = text.match(/(?:para|destino|recebedor|favorecido)\s*:?\s*\n?\s*([^\n]{3,50})/i)?.[1]
  const merchant = (pixTo || merchantLine || '').replace(/\s{2,}/g, ' ').trim().slice(0, 60)

  const payment_method: ReceiptData['payment_method'] = /PIX/.test(upper) ? 'pix' : /CR[EÉ]DITO/.test(upper) ? 'credit' : /D[EÉ]BITO/.test(upper) ? 'debit' : /DINHEIRO/.test(upper) ? 'cash' : 'unknown'
  const filled = [amount > 0, !!date, !!merchant].filter(Boolean).length

  return {
    is_receipt: amount > 0,
    merchant, amount, date, time, payment_method,
    category: guessCategory(`${merchant} ${text.slice(0, 400)}`),
    description: merchant ? `Compra em ${merchant}` : 'Compra',
    confidence: filled === 3 ? 'media' : 'baixa',
    engine: 'ocr',
  }
}
