import { GRACE_DAYS, PLANS, TRIAL_DAYS, type PlanId } from '../../supabase/functions/_shared/plans.ts'
import { fmtDate, money, plural } from './finance'
import type { Access } from './license'

const planName = (id: string) => (id in PLANS ? PLANS[id as PlanId].name.toLowerCase() : id)
const KEPT = 'Tudo o que você lançou continua aqui: dá para ver, exportar e fazer backup. Para voltar a lançar, escolha um plano.'

/** Título e explicação da situação atual, sem palavra de banco. */
export function statusText(a: Access): { title: string; text: string; tone: 'ok' | 'warn' | 'plain' } {
  switch (a.state) {
    case 'trial': return !a.ends ? { title: `Teste grátis de ${TRIAL_DAYS} dias`, text: 'Começa no seu primeiro lançamento. Sem cartão e sem cadastro.', tone: 'plain' }
      : { title: a.left === 0 ? 'Último dia do teste grátis' : a.left === 1 ? 'Falta 1 dia de teste grátis' : `Faltam ${a.left} dias de teste grátis`, text: `Vai até ${fmtDate(a.ends)}. Nada é cobrado sozinho: depois disso você decide se quer assinar.`, tone: a.left <= 3 ? 'warn' : 'plain' }
    case 'active': {
      const { plan, until, renews, price } = a.license
      return renews ? { title: `Plano ${planName(plan)} ativo`, text: `Renova em ${fmtDate(until)}, por ${money(price)}.`, tone: 'ok' }
        : { title: `Plano ${planName(plan)} ativo até ${fmtDate(until)}`, text: 'Não renova sozinho. Perto da data, o app avisa.', tone: 'ok' }
    }
    case 'late': return a.license.renews ? { title: 'A renovação ainda não passou', text: `O plano venceu em ${fmtDate(a.license.until)}. O app continua liberado até ${fmtDate(a.ends)} para você resolver com calma.`, tone: 'warn' }
      : { title: 'Seu plano terminou', text: `Venceu em ${fmtDate(a.license.until)}. O app continua liberado por ${GRACE_DAYS} dias, até ${fmtDate(a.ends)}.`, tone: 'warn' }
    case 'stale': return { title: 'Falta confirmar sua assinatura', text: 'O app está há mais de um mês sem falar com o servidor. Conecte-se à internet e toque em Confirmar.', tone: 'warn' }
    case 'ended': return { title: a.license ? 'Seu plano terminou' : 'Seu teste grátis terminou', text: KEPT, tone: 'warn' }
    default: return { title: 'Assinatura', text: '', tone: 'plain' }
  }
}

/** Aviso no alto das telas: só quando a pessoa precisa saber. Nos dias tranquilos do teste não aparece nada. */
export function planNotice(a: Access, home: boolean): { text: string; action: string; tone: 'neutral' | 'error' } | null {
  if (a.state === 'ended') return { text: `${statusText(a).title}. Seus dados continuam aqui, só para consulta.`, action: 'Ver planos', tone: 'neutral' }
  if (a.state === 'stale') return { text: 'Falta confirmar sua assinatura pela internet.', action: 'Confirmar', tone: 'neutral' }
  if (a.state === 'late') return { text: `${statusText(a).title}. Uso liberado até ${fmtDate(a.ends)}.`, action: a.license.renews ? 'Resolver' : 'Ver planos', tone: a.license.renews ? 'error' : 'neutral' }
  if (!home) return null
  if (a.state === 'trial' && a.ends && a.left <= 3) return { text: `${statusText(a).title}.`, action: 'Ver planos', tone: 'neutral' }
  // cobrança de um ano inteiro não pode ser surpresa
  if (a.state === 'active' && a.license.renews && a.left <= 7 && (PLANS[a.license.plan as PlanId]?.months ?? 1) > 1) return { text: `Seu plano ${planName(a.license.plan)} renova ${a.left === 0 ? 'hoje' : `em ${plural(a.left, 'dia', 'dias')}`}, por ${money(a.license.price)}.`, action: 'Ver', tone: 'neutral' }
  if (a.state === 'active' && !a.license.renews && a.left <= 7) return { text: a.left === 0 ? 'Seu plano termina hoje.' : `Seu plano termina em ${plural(a.left, 'dia', 'dias')}.`, action: 'Renovar', tone: 'neutral' }
  return null
}
/** Resumo ao lado de "Assinatura" no menu. */
export const planTag = (a: Access) => (a.state === 'trial' && a.ends ? (a.left ? plural(a.left, 'dia de teste', 'dias de teste') : 'último dia') : a.state === 'ended' ? 'terminou' : a.state === 'late' || a.state === 'stale' ? 'resolver' : '')
/** Motivo que aparece se a pessoa tentar gravar com o app só para consulta. */
export const lockText = (a: Access) => (a.state === 'stale' ? 'Conecte-se à internet e confirme sua assinatura para voltar a lançar.' : `${statusText(a).title}. Para voltar a lançar, escolha um plano em Assinatura.`)
