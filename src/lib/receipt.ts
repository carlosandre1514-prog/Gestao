import { supabase } from './supabase'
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
  engine: 'claude' | 'ocr'
}

/** Reduz a foto (máx. 1600px, JPEG) para enviar rápido pelo celular. */
export async function compressImage(file: File, maxSide = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Falha ao processar a imagem.'))), 'image/jpeg', 0.85))
}

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
  r.onerror = () => reject(r.error)
  r.readAsDataURL(blob)
})

/**
 * Analisa o comprovante. Primeiro tenta a IA (Edge Function `analyze-receipt`, com Claude);
 * se ela não estiver publicada/configurada, cai para OCR no próprio navegador (Tesseract).
 */
export async function analyzeReceipt(image: Blob, onProgress?: (msg: string) => void): Promise<ReceiptData> {
  if (supabase) {
    onProgress?.('Lendo o comprovante com IA...')
    const { data, error } = await supabase.functions.invoke('analyze-receipt', { body: { image: await toBase64(image), media_type: 'image/jpeg' } })
    if (!error && data && !data.error) return data as ReceiptData
    console.warn('analyze-receipt indisponível, usando OCR local:', error ?? data?.error)
  }
  return ocrFallback(image, onProgress)
}

async function ocrFallback(image: Blob, onProgress?: (msg: string) => void): Promise<ReceiptData> {
  onProgress?.('Lendo o texto da foto (OCR)...')
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('por', 1, {
    logger: m => { if (m.status === 'recognizing text') onProgress?.(`Lendo o texto da foto... ${Math.round(m.progress * 100)}%`) },
  })
  try {
    const { data } = await worker.recognize(image)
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

export async function uploadReceipt(userId: string, image: Blob) {
  if (!supabase) throw new Error('Supabase não configurado.')
  const path = `${userId}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from('receipts').upload(path, image, { contentType: 'image/jpeg' })
  if (error) throw error
  return path
}

export async function receiptUrl(path: string) {
  if (!supabase) return null
  const { data } = await supabase.storage.from('receipts').createSignedUrl(path, 60 * 10)
  return data?.signedUrl ?? null
}
