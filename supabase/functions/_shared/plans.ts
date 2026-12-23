/** Preços e prazos do plano. O app, a página de venda e o servidor leem DAQUI: mudou, publique os três. */
export type PlanId = 'mensal' | 'anual'
export type PayMethod = 'card' | 'pix'
export interface Plan { name: string; price: number; months: number; cycle: 'MONTHLY' | 'YEARLY'; /** Pix é pagamento único: não renova sozinho. */ methods: PayMethod[] }

export const PLANS: Record<PlanId, Plan> = {
  mensal: { name: 'Mensal', price: 29.9, months: 1, cycle: 'MONTHLY', methods: ['card'] },
  anual: { name: 'Anual', price: 299, months: 12, cycle: 'YEARLY', methods: ['card', 'pix'] },
}
/** Dias de teste, sem cadastro e sem cartão, contados do primeiro lançamento. */
export const TRIAL_DAYS = 14
/** Dias em que o app continua liberado depois do vencimento, enquanto o pagamento não passa. */
export const GRACE_DAYS = 5
/** Prazo para desistir e receber tudo de volta (Código de Defesa do Consumidor, art. 49). */
export const REFUND_DAYS = 7
/** Dia em que as vendas começaram (AAAA-MM-DD): quem já usava o app antes ganha o teste inteiro a partir dele. */
export const SALES_SINCE: string | null = null
