import { describe, expect, it } from 'vitest'
import { categorySuggester, guessCategory } from '../src/lib/categories'
import { tx } from './helpers'

describe('categoria automática', () => {
  it.each([
    ['MERCADO LIVRE *LOJA', 'Compras'], ['SUPERMERCADO BOM PREÇO', 'Mercado'], ['IMPOSTO DE RENDA', 'Outros'], ['AUTO POSTO AVENIDA', 'Combustível'], ['Recurso administrativo', 'Outros'],
    ['Panificadora São José', 'Alimentação'], ['CONTA DE ÁGUA', 'Contas'], ['Farmácia Central', 'Saúde'], ['Netflix.com', 'Assinaturas'], ['competição de vôlei', 'Outros'], ['PET SHOP AMIGO', 'Pets'], ['Condomínio Ed. Sol', 'Moradia'],
  ])('%s → %s', (text, cat) => expect(guessCategory(text)).toBe(cat))
  it('receitas', () => { expect(guessCategory('Pagamento de salário', 'income')).toBe('Salário'); expect(guessCategory('PIX RECEBIDO', 'income')).toBe('Transferência') })
  it('aprende com o que a pessoa já classificou, e a escolha mais recente vale', () => {
    const s = categorySuggester([tx({ merchant: 'Padaria do Zé', category: 'Lazer', occurred_on: '2026-12-01' }), tx({ merchant: 'Padaria do Zé', category: 'Mercado', occurred_on: '2026-10-01' })])
    expect(s(['PADARIA DO ZE'])).toBe('Lazer'); expect(s(['Padaria nova'])).toBe('Alimentação')
  })
})
