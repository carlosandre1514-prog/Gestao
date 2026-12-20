import { guessCategory } from './categories'
import { parseDigitalReceipt, receiptConfidence } from './receiptScan'
import type { DigitalReceipt } from '../types'

export interface ScanResult {
  receipt: DigitalReceipt
  category: string
  confidence: 'alta' | 'media' | 'baixa'
}

/** Reduz a foto (máx. 1800px, JPEG) para ocupar pouco espaço no aparelho. */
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
export async function analyzeReceipt(image: Blob, onProgress?: (msg: string) => void): Promise<ScanResult> {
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
    const receipt = parseDigitalReceipt(data.text)
    const itemsText = receipt.items.map(i => i.description).join(' ')
    const byStore = guessCategory(`${receipt.merchant} ${receipt.legal_name}`)
    return { receipt, confidence: receiptConfidence(receipt), category: byStore !== 'Outros' ? byStore : guessCategory(itemsText) }
  } finally {
    await worker.terminate()
  }
}
