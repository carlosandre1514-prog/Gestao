import type { Transaction } from '../types'
import { normText } from './finance'

export const EXPENSE_CATEGORIES = [
  'Alimentação', 'Mercado', 'Transporte', 'Combustível', 'Moradia', 'Contas', 'Saúde', 'Educação',
  'Lazer', 'Assinaturas', 'Compras', 'Vestuário', 'Pets', 'Viagem', 'Serviços', 'Outros',
]
export const INCOME_CATEGORIES = ['Salário', 'Freelance', 'Vendas', 'Projeto', 'Investimentos', 'Reembolso', 'Transferência', 'Outros']

export const METHOD_LABEL = { debit: 'Débito', credit: 'Crédito', pix: 'Pix', cash: 'Dinheiro' } as const

/** Séries fixas (paleta validada para daltonismo no fundo escuro). */
export const SERIES = { income: '#338ced', expense: '#e76624', profit: '#00a888' }

/**
 * Cores de categoria: as 7 categorias mais usadas no perfil (todo o histórico) recebem cores fixas,
 * na ordem abaixo — assim a cor acompanha a categoria ao trocar de mês. As demais viram "Outras" (cinza).
 */
export const CATEGORY_SLOTS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef']
export const OTHER_COLOR = '#7c7489'

/** Cores para escolher ao criar uma categoria (todas legíveis no fundo escuro). */
export const CATEGORY_PALETTE: { color: string; name: string }[] = [
  { color: '#338ced', name: 'Azul' }, { color: '#3e63dd', name: 'Anil' }, { color: '#12a5b8', name: 'Ciano' }, { color: '#00a888', name: 'Água-marinha' },
  { color: '#0aac23', name: 'Verde' }, { color: '#7cb342', name: 'Verde-oliva' }, { color: '#c8b400', name: 'Mostarda' }, { color: '#ffc53d', name: 'Amarelo' },
  { color: '#d28e05', name: 'Âmbar' }, { color: '#e76624', name: 'Laranja' }, { color: '#e5484d', name: 'Vermelho' }, { color: '#b23a48', name: 'Vinho' },
  { color: '#e24d8b', name: 'Rosa' }, { color: '#ff8fa3', name: 'Rosa-claro' }, { color: '#d6409f', name: 'Magenta' }, { color: '#9887ef', name: 'Lavanda' },
  { color: '#7b5cd6', name: 'Violeta' }, { color: '#a1663f', name: 'Marrom' }, { color: '#c9a27c', name: 'Areia' }, { color: '#9aa4b2', name: 'Cinza-azulado' },
]

const rgb = (hex: string) => { const n = parseInt(hex.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
function colorDistance(a: string, b: string) { const [x, y] = [rgb(a), rgb(b)]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) }

/**
 * Mapa categoria → cor. Categorias criadas por você usam a cor que você escolheu;
 * as padrão mais usadas (todo o histórico) recebem as cores fixas, sem repetir as suas.
 */
export function buildColorMap(ranked: string[], custom: { name: string; color: string }[] = []) {
  const map = new Map<string, string>()
  for (const c of custom) map.set(c.name, c.color)
  // cores automáticas parecidas com as que você escolheu ficam de fora, para não confundir no gráfico
  const free = CATEGORY_SLOTS.filter(slot => !custom.some(c => colorDistance(c.color, slot) < 70))
  ranked.filter(n => !map.has(n)).slice(0, free.length).forEach((name, i) => map.set(name, free[i]))
  return map
}

/** Junta categorias sem cor fixa em "Outras". */
export function withColors<T extends { name: string; value: number; pct: number }>(list: T[], colors: Map<string, string>) {
  const colored = list.filter(c => colors.has(c.name)).map(c => ({ ...c, color: colors.get(c.name)! }))
  const rest = list.filter(c => !colors.has(c.name))
  if (rest.length) colored.push({ ...rest[0], name: 'Outras', value: rest.reduce((a, b) => a + b.value, 0), pct: rest.reduce((a, b) => a + b.pct, 0), color: OTHER_COLOR })
  return colored
}

/** Sugere categoria a partir do texto (estabelecimento/descrição), já sem acentos e em minúsculas. A primeira regra que bater vale. */
const RULES: [RegExp, string][] = [
  [/mercado ?(livre|pago)|amazon|magalu|magazine|americanas|shopee|aliexpress|kabum|casas bahia/, 'Compras'],
  [/ifood|rappi|restaur|lanch|pizz|burg|padaria|panific|\bcafe|\bbar\b|sushi|\bacai\b|mc ?donald|\bbk\b|outback|subway|sorvet|confeitaria|churrasc|espet/, 'Alimentação'],
  [/mercado|mercearia|supermerc|hiperm|atacad|\bassai\b|carrefour|\bextra\b|pao de acucar|hortifruti|sacolao|acougue/, 'Mercado'],
  [/petshop|\bpet\b|\bracao\b|veterin|petz|cobasi/, 'Pets'],
  [/\buber\b|\b99 ?(pop|app|taxi|tecnologia)|\btaxi|\bmetro\b|onibus|bilhete unico|estaciona|pedagio|sem parar|\bviacao\b/, 'Transporte'],
  [/\bposto\b|\bshell\b|ipiranga|petrobras|combust|gasolina|etanol|auto posto/, 'Combustível'],
  [/aluguel|condomin|\biptu\b|imobiliaria/, 'Moradia'],
  [/energia|\benel\b|\bcemig\b|\blight\b|\bcopel\b|sabesp|saneamento|\bagua\b|\bluz\b|internet|\bvivo\b|\bclaro\b|\btim\b|\boi\b|\bnet\b|celular|\bgas\b|telefonica/, 'Contas'],
  [/farma|\bdrog|\braia\b|pacheco|hospital|clinica|\bmedic|odonto|dentista|laborat|unimed|academia/, 'Saúde'],
  [/escola|faculd|universid|\bcurso|udemy|alura|livrar|papelaria/, 'Educação'],
  [/netflix|spotify|\bprime\b|disney|\bhbo\b|\bmax\b|youtube|apple com|\bgoogle\b|icloud|figma|adobe|chatgpt|openai|anthropic|\bclaude\b|streaming|assinatura/, 'Assinaturas'],
  [/cinema|\bcine\b|ingresso|\bshow\b|teatro|\bsteam\b|playstation|\bxbox\b/, 'Lazer'],
  [/renner|riachuelo|\bc a\b|\bzara\b|shein|\bnike\b|adidas|centauro|calcados|vestuario/, 'Vestuário'],
  [/hotel|pousada|airbnb|\blatam\b|\bgol\b|\bazul\b|booking|decolar/, 'Viagem'],
]
export function guessCategory(raw: string, kind: 'income' | 'expense' = 'expense') {
  const text = normText(raw)
  if (kind === 'income') return /salario|folha/.test(text) ? 'Salário' : /\brend|invest|\bcdb\b|tesouro|dividend/.test(text) ? 'Investimentos' : /estorno|reembol/.test(text) ? 'Reembolso' : /\bpix\b|transf|\bted\b|\bdoc\b/.test(text) ? 'Transferência' : 'Outros'
  for (const [re, cat] of RULES) if (re.test(text)) return cat
  return 'Outros'
}

/** Aprende com o histórico: se você sempre põe "Padaria do Zé" em Lazer, a próxima já vem em Lazer. */
export function categorySuggester(items: Pick<Transaction, 'kind' | 'description' | 'merchant' | 'category' | 'occurred_on'>[]) {
  const seen = new Map<string, string>()
  for (const t of [...items].sort((a, b) => a.occurred_on.localeCompare(b.occurred_on))) if (t.category !== 'Outros') for (const s of [t.description, t.merchant]) if (s && normText(s).length > 2) seen.set(`${t.kind}:${normText(s)}`, t.category)
  return (texts: (string | null | undefined)[], kind: 'income' | 'expense' = 'expense') => {
    for (const s of texts) { const hit = s && seen.get(`${kind}:${normText(s)}`); if (hit) return hit }
    return guessCategory(texts.filter(Boolean).join(' '), kind)
  }
}
export type Suggest = ReturnType<typeof categorySuggester>
