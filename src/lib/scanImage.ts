/** Preparação da foto antes da leitura: recorta o papel, corrige a iluminação e descobre se ela está deitada. */
export interface Gray { px: Uint8ClampedArray; w: number; h: number }

export function toGray(rgba: Uint8ClampedArray, w: number, h: number): Gray {
  const px = new Uint8ClampedArray(w * h)
  for (let i = 0, j = 0; j < px.length; i += 4, j++) px[j] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]
  return { px, w, h }
}

/**
 * Deixa a claridade igual em toda a foto: mede o quanto o papel está claro em cada pedacinho
 * e divide cada ponto por isso. Some com sombra da mão, dobra, papel amassado e foto escura.
 */
export function flatten({ px, w, h }: Gray, cells = 56): Gray {
  const size = Math.max(10, Math.round(Math.max(w, h) / cells)), cw = Math.ceil(w / size), ch = Math.ceil(h / size)
  const paper = new Float32Array(cw * ch), hist = new Uint32Array(256)
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    hist.fill(0)
    let n = 0
    for (let y = cy * size; y < Math.min(h, (cy + 1) * size); y += 2) for (let x = cx * size; x < Math.min(w, (cx + 1) * size); x += 2) { hist[px[y * w + x]]++; n++ }
    // tom do papel no bloco: o que só 20% dos pontos superam (a tinta das letras fica de fora)
    let v = 255
    for (let left = n * 0.2; v > 0 && (left -= hist[v]) > 0; v--);
    paper[cy * cw + cx] = Math.max(24, v)
  }
  const soft = new Float32Array(paper.length)
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    let s = 0, n = 0
    for (let j = Math.max(0, y - 1); j <= Math.min(ch - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(cw - 1, x + 1); i++) { const k = i === x && j === y ? 4 : 1; s += paper[j * cw + i] * k; n += k }
    soft[y * cw + x] = s / n
  }
  const out = new Uint8ClampedArray(px.length)
  for (let y = 0; y < h; y++) {
    const gy = Math.max(0, Math.min(ch - 1, y / size - 0.5)), y0 = Math.floor(gy), y1 = Math.min(ch - 1, y0 + 1), fy = gy - y0
    for (let x = 0; x < w; x++) {
      const gx = Math.max(0, Math.min(cw - 1, x / size - 0.5)), x0 = Math.floor(gx), x1 = Math.min(cw - 1, x0 + 1), fx = gx - x0
      const bg = (soft[y0 * cw + x0] * (1 - fx) + soft[y0 * cw + x1] * fx) * (1 - fy) + (soft[y1 * cw + x0] * (1 - fx) + soft[y1 * cw + x1] * fx) * fy
      const v = px[y * w + x] / bg
      out[y * w + x] = v >= 0.92 ? 255 : (v - 0.25) * 380
    }
  }
  return { px: out, w, h }
}

/** Limiar que melhor separa claro de escuro (método de Otsu). */
export function otsu({ px }: Gray) {
  const hist = new Uint32Array(256)
  for (const v of px) hist[v]++
  let total = 0, sum = 0
  for (let i = 0; i < 256; i++) { total += hist[i]; sum += i * hist[i] }
  let below = 0, sumB = 0, best = 0, at = 128
  for (let t = 0; t < 256; t++) {
    below += hist[t]; if (!below) continue
    const above = total - below; if (!above) break
    sumB += t * hist[t]
    const between = below * above * (sumB / below - (sum - sumB) / above) ** 2
    if (between > best) { best = between; at = t }
  }
  return at
}

export interface Box { x: number; y: number; w: number; h: number }
/** Onde está o papel numa miniatura da foto: a maior mancha clara. Devolve null se ela já ocupa boa parte da foto ou não parece um papel. */
export function findPaper(g: Gray): Box | null {
  const { px, w, h } = g, cut = otsu(g), seen = new Uint8Array(px.length), stack = new Int32Array(px.length)
  let best: Box | null = null, area = 0
  for (let start = 0; start < px.length; start++) {
    if (seen[start] || px[start] <= cut) continue
    let top = 0, n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0
    stack[top++] = start; seen[start] = 1
    while (top) {
      const p = stack[--top], x = p % w, y = (p - x) / w
      n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && !seen[q] && px[q] > cut) { seen[q] = 1; stack[top++] = q }
    }
    if (n > area) { area = n; best = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } }
  }
  // só recorta quando o papel está longe: com sombra por cima, a parte escura ficaria de fora do recorte
  if (!best || area < px.length * 0.04 || area < best.w * best.h * 0.5 || best.w * best.h > px.length * 0.38) return null
  const mx = Math.round(best.w * 0.12) + 2, my = Math.round(best.h * 0.12) + 2, x = Math.max(0, best.x - mx), y = Math.max(0, best.y - my)
  return { x, y, w: Math.min(w, best.x + best.w + mx) - x, h: Math.min(h, best.y + best.h + my) - y }
}

/** Quais pontos são tinta de letra: riscos compridos (borda do papel, linha da mesa) ficam de fora. */
function inkOf(g: Gray) {
  const { px, w, h } = g, cut = Math.min(210, otsu(g)), long = Math.max(24, Math.round(Math.max(w, h) / 24)), ink = new Uint8Array(px.length)
  for (let i = 0; i < px.length; i++) ink[i] = px[i] < cut ? 1 : 0
  const drop: number[] = []
  const scan = (lines: number, len: number, at: (l: number, i: number) => number) => {
    for (let l = 0; l < lines; l++) for (let i = 0; i < len; i++) {
      if (!ink[at(l, i)]) continue
      const from = i
      while (i < len && ink[at(l, i)]) i++
      if (i - from > long) for (let k = from; k < i; k++) drop.push(at(l, k))
    }
  }
  scan(h, w, (y, x) => y * w + x); scan(w, h, (x, y) => y * w + x)
  for (const i of drop) ink[i] = 0
  return ink
}

/** Quanto falta (em graus, até 16) para as linhas de texto ficarem retas: o ângulo que mais separa linhas cheias de vazias. */
export function findAngle(g: Gray) {
  const { w, h } = g, ink = inkOf(g), xs: number[] = [], ys: number[] = []
  for (let i = 0; i < ink.length; i++) if (ink[i]) { xs.push((i % w) - w / 2); ys.push(Math.floor(i / w) - h / 2) }
  const n = xs.length, step = Math.max(1, Math.floor(n / 30000)), size = Math.ceil(Math.hypot(w, h)) + 2, bins = new Float32Array(size)
  if (n < 200) return 0
  const energy = (deg: number) => {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180)
    bins.fill(0)
    for (let i = 0; i < n; i += step) bins[Math.floor(ys[i] * c + xs[i] * s + size / 2)]++
    let e = 0
    for (let i = 1; i < size; i++) e += (bins[i] - bins[i - 1]) ** 2
    return e
  }
  let angle = 0, top = energy(0)
  // com a foto deitada o ângulo é o mesmo, só que medido de lado
  for (const base of [0, 90]) {
    let at = base, best = energy(base)
    const look = (deg: number) => { const e = energy(deg); if (e > best) { best = e; at = deg } }
    for (let d = 1; d <= 16; d++) { look(base + d); look(base - d) }
    const near = at
    for (let d = 0.25; d < 1; d += 0.25) { look(near + d); look(near - d) }
    if (best > top) { top = best; angle = at - base }
  }
  return angle
}

/** A foto está deitada? Com o texto de pé, o vão entre uma linha e outra é bem maior que o vão entre as letras. */
export function isSideways(g: Gray) {
  const { w, h } = g, ink = inkOf(g)
  const gap = (lines: number, len: number, at: (l: number, i: number) => number) => {
    let total = 0, n = 0
    for (let l = 0; l < lines; l++) for (let i = 0, last = -1; i < len; i++) if (ink[at(l, i)]) { if (last >= 0 && i - last > 1 && i - last < 40) { total += i - last; n++ } last = i }
    return n > 50 ? total / n : 0
  }
  return gap(w, h, (x, y) => y * w + x) < gap(h, w, (y, x) => y * w + x)
}

/** Palavra lida, com a confiança que o leitor deu para ela (0 a 100). */
export interface Word { text: string; confidence: number }
/** Monta o texto sem a "sujeira" (mesa, dobra, borda do papel), que o leitor devolve com confiança muito baixa. */
export function cleanText(lines: { confidence: number; words: Word[] }[]) {
  const junk = (x: Word) => x.confidence < 45 && x.text.length <= 4 && !/^\d+(kg|g|gr|l|lt|ml|un|m)$/i.test(x.text)
  return lines.map(l => {
    let a = 0, b = l.words.length
    while (a < b && junk(l.words[a])) a++
    while (b > a && junk(l.words[b - 1])) b--
    const words = l.words.slice(a, b)
    const sure = words.reduce((s, x) => s + x.confidence * x.text.length, 0) / Math.max(1, words.reduce((s, x) => s + x.text.length, 0))
    return sure >= 30 ? words.map(x => x.text).join(' ') : ''
  }).filter(Boolean).join('\n')
}
