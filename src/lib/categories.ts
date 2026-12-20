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
export function buildColorMap(ranked: string[]) {
  const map = new Map<string, string>()
  ranked.slice(0, CATEGORY_SLOTS.length).forEach((name, i) => map.set(name, CATEGORY_SLOTS[i]))
  return map
}
/** Junta categorias sem cor fixa em "Outras". */
export function withColors<T extends { name: string; value: number; pct: number }>(list: T[], colors: Map<string, string>) {
  const colored = list.filter(c => colors.has(c.name)).map(c => ({ ...c, color: colors.get(c.name)! }))
  const rest = list.filter(c => !colors.has(c.name))
  if (rest.length) colored.push({ ...rest[0], name: 'Outras', value: rest.reduce((a, b) => a + b.value, 0), pct: rest.reduce((a, b) => a + b.pct, 0), color: OTHER_COLOR })
  return colored
}

/** Sugere categoria a partir do texto (estabelecimento/descrição). */
const RULES: [RegExp, string][] = [
  [/ifood|rappi|restaur|lanch|pizz|burger|padaria|cafe|café|bar |sushi|aÇa|acai|açaí|mc ?donald|bk |outback|subway/i, 'Alimentação'],
  [/mercado|supermerc|atacad|assai|assaí|carrefour|extra|pão de açúcar|hortifruti|sacol/i, 'Mercado'],
  [/uber|99 ?(pop|app|taxi|tecnologia)|taxi|táxi|metr[oô]|ônibus|onibus|bilhete|estaciona|pedágio|pedagio|sem parar/i, 'Transporte'],
  [/posto|shell|ipiranga|petrobras|br distrib|combust|gasolina|etanol/i, 'Combustível'],
  [/aluguel|condom|iptu/i, 'Moradia'],
  [/energia|enel|cemig|light|copel|sabesp|água|agua|internet|vivo|claro|tim |oi |net |celular|gás|gas natural/i, 'Contas'],
  [/farm|drog|raia|pacheco|hospital|clínica|clinica|médic|medic|odonto|laborat|unimed/i, 'Saúde'],
  [/escola|faculd|curso|udemy|alura|livrar/i, 'Educação'],
  [/netflix|spotify|prime|disney|hbo|max |youtube|apple\.com|google|icloud|figma|adobe|chatgpt|openai|anthropic|claude/i, 'Assinaturas'],
  [/cinema|ingresso|show|teatro|steam|playstation|xbox/i, 'Lazer'],
  [/renner|riachuelo|c&a|zara|shein|nike|adidas|centauro/i, 'Vestuário'],
  [/amazon|mercado ?livre|magalu|magazine|americanas|shopee|aliexpress|kabum/i, 'Compras'],
  [/pet|ração|racao|veterin/i, 'Pets'],
  [/hotel|airbnb|latam|gol |azul|booking|decolar/i, 'Viagem'],
  [/sal[aá]rio|folha|pagamento de sal/i, 'Salário'],
]
export function guessCategory(text: string, kind: 'income' | 'expense' = 'expense') {
  if (kind === 'income') return /sal[aá]rio|folha/i.test(text) ? 'Salário' : /rend|invest|cdb|tesouro/i.test(text) ? 'Investimentos' : /estorno|reembol/i.test(text) ? 'Reembolso' : /pix|transf|ted|doc/i.test(text) ? 'Transferência' : 'Outros'
  for (const [re, cat] of RULES) if (re.test(text)) return cat
  return 'Outros'
}
