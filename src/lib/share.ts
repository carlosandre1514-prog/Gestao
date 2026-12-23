import { BRAND } from '../brand'

/** Abre o "compartilhar" do celular (Drive, WhatsApp, e-mail...) ou baixa o arquivo quando ele não existe. */
export async function shareOrDownload(file: File) {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
  const touch = matchMedia('(pointer: coarse)').matches
  if (touch && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: BRAND.name }); return } catch (e) { if ((e as Error).name === 'AbortError') throw e }
  }
  const url = URL.createObjectURL(file)
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
