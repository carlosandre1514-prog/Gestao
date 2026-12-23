import type { DigitalReceipt } from '../types'
import { parseDigitalReceipt, receiptConfidence, receiptScore } from './receiptScan'
import { cleanText, findAngle, findPaper, flatten, isSideways, toGray, type Box, type Word } from './scanImage'

export interface ScanResult { receipt: DigitalReceipt; confidence: 'alta' | 'media' | 'baixa' }

/** Reduz a foto (cerca de 2,4 megapixels, JPEG) para ocupar pouco espaço no aparelho sem perder as letras. */
export async function compressImage(file: Blob, maxPixels = 2.4e6): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, Math.sqrt(maxPixels / (bitmap.width * bitmap.height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Falha ao processar a imagem.'))), 'image/jpeg', 0.85))
}

type Turn = 0 | 90 | 180 | 270
/** Desenha um pedaço da foto, no tamanho e na rotação pedidos (`tilt` = graus a mais para deixar as linhas retas). */
function draw(photo: ImageBitmap, box: Box, scale: number, turn: Turn = 0, tilt = 0) {
  const w = Math.max(1, Math.round(box.w * scale)), h = Math.max(1, Math.round(box.h * scale)), rad = ((turn + tilt) * Math.PI) / 180
  const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * cos + h * sin); canvas.height = Math.round(h * cos + w * sin)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(rad)
  ctx.drawImage(photo, box.x, box.y, box.w, box.h, -w / 2, -h / 2, w, h)
  return { canvas, ctx }
}
const grayOf = ({ canvas, ctx }: ReturnType<typeof draw>) => toGray(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)

/** Tamanho bom para o leitor: letras com 25 a 30 pontos, sem passar do que um celular simples aguenta. */
const readingScale = (box: Box) => Math.min(2, 1150 / Math.min(box.w, box.h), Math.sqrt(3.2e6 / (box.w * box.h)))

async function prepare(photo: ImageBitmap, box: Box, turn: Turn, tilt: number): Promise<Blob> {
  const drawn = draw(photo, box, readingScale(box), turn, tilt), clean = flatten(grayOf(drawn))
  const img = drawn.ctx.createImageData(clean.w, clean.h)
  for (let i = 0, j = 0; j < clean.px.length; i += 4, j++) { img.data[i] = img.data[i + 1] = img.data[i + 2] = clean.px[j]; img.data[i + 3] = 255 }
  drawn.ctx.putImageData(img, 0, 0)
  return new Promise((res, rej) => drawn.canvas.toBlob(b => (b ? res(b) : rej(new Error('Falha ao preparar a imagem.'))), 'image/png'))
}

/**
 * Lê o comprovante no próprio aparelho (OCR com Tesseract). Nenhuma imagem sai do celular:
 * o leitor e o dicionário de português vêm junto com o app (pasta /ocr) e funcionam offline.
 * Se a primeira leitura sair fraca, tenta a foto inteira e virada antes de desistir.
 */
export async function analyzeReceipt(image: Blob, onProgress?: (msg: string) => void, signal?: AbortSignal): Promise<ScanResult> {
  onProgress?.('Preparando o leitor...')
  let fail: (e: Error) => void = () => {}
  const stopped = new Promise<never>((_, reject) => { fail = reject })
  stopped.catch(() => {})
  signal?.addEventListener('abort', () => fail(new Error('Leitura cancelada.')))
  const offline = () => fail(new Error(navigator.onLine ? 'O leitor não abriu. Tente de novo ou preencha à mão.' : 'O leitor ainda não foi baixado neste aparelho. Conecte-se à internet uma vez ou preencha à mão.'))

  const { createWorker } = await import('tesseract.js')
  const base = `${import.meta.env.BASE_URL}ocr`
  let label = 'Lendo o comprovante...'
  const starting = createWorker('por', 1, {
    // cacheMethod none: os arquivos já ficam guardados com o app, sem uma segunda cópia ocupando espaço
    workerPath: `${base}/worker.min.js`, corePath: base, langPath: base, workerBlobURL: false, cacheMethod: 'none',
    errorHandler: offline,
    logger: m => { if (m.status === 'recognizing text') onProgress?.(`${label} ${Math.round(m.progress * 100)}%`) },
  })
  starting.catch(offline)
  const photo = await createImageBitmap(image)
  try {
    const worker = await Promise.race([starting, stopped])
    const full: Box = { x: 0, y: 0, w: photo.width, h: photo.height }
    const mini = 220 / Math.max(full.w, full.h), found = findPaper(grayOf(draw(photo, full, mini)))
    const paper: Box = found ? { x: found.x / mini, y: found.y / mini, w: Math.min(full.w - found.x / mini, found.w / mini), h: Math.min(full.h - found.y / mini, found.h / mini) } : full
    const thumb = (tilt: number) => flatten(grayOf(draw(photo, paper, Math.min(1, 900 / Math.max(paper.w, paper.h)), 0, tilt)))
    const angle = findAngle(thumb(0)), sideways = isSideways(thumb(angle))

    let best: { receipt: DigitalReceipt; score: number } | null = null
    const read = async (box: Box, turn: Turn) => {
      const { data } = await Promise.race([worker.recognize(await prepare(photo, box, turn, angle), {}, { text: true, blocks: true }), stopped])
      const lines = (data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines as { confidence: number; words: Word[] }[]))
      const receipt = parseDigitalReceipt(lines.length ? cleanText(lines) : data.text), score = receiptScore(receipt) * 12 + data.confidence
      if (!best || score > best.score) best = { receipt, score }
      return receipt.total > 0 && !!receipt.date && data.confidence >= 55
    }
    const tries: [Box, Turn][] = sideways ? [[paper, 270], [paper, 90], [paper, 0]] : [[paper, 0], ...(found ? [[full, 0] as [Box, Turn]] : []), [paper, 180], [paper, 90]]
    for (const [i, [box, turn]] of tries.entries()) {
      if (i > 0) label = 'Tentando de outro jeito...'
      if (await read(box, turn) || (i >= 1 && best!.score >= 95)) break
    }
    return { receipt: best!.receipt, confidence: receiptConfidence(best!.receipt) }
  } finally {
    photo.close()
    void starting.then(w => w.terminate()).catch(() => {})
  }
}
