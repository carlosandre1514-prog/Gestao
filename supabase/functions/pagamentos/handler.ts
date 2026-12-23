import { settleReplaced, type Server } from '../_shared/server.ts'

interface Notice { id?: string; event?: string; payment?: Record<string, unknown>; subscription?: { id?: string } }

/** Compara sem revelar, pelo tempo de resposta, quantas letras estavam certas. */
async function same(a: string, b: string) {
  const [x, y] = await Promise.all([a, b].map(async v => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))))
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0
}
const PAYMENT_FIELDS = ['id', 'status', 'dueDate', 'value', 'subscription', 'checkoutSession', 'invoiceUrl']

/** Avisos do Asaas. Só 200 conta como entregue; qualquer outra resposta faz ele tentar de novo mais tarde. */
export async function pagamentos(req: Request, s: Server): Promise<Response> {
  if (req.method !== 'POST') return new Response(null, { status: 405 })
  if (!(await same(req.headers.get('asaas-access-token') ?? '', s.env.ASAAS_WEBHOOK_TOKEN))) return new Response(null, { status: 401 })
  const n = await req.json().catch(() => null) as Notice | null
  if (!n?.id || !n.event) return new Response('sem evento', { status: 200 }) // teste de conexão do painel
  try {
    // guarda só o necessário: nada de nome, CPF ou cartão
    const payment = n.payment && Object.fromEntries(PAYMENT_FIELDS.map(f => [f, n.payment![f] ?? null]))
    const result = await s.apply(n.id, n.event, { ...(payment && { payment }), ...(n.subscription?.id && { subscription: { id: n.subscription.id } }) })
    if (result === 'sem dono') console.error(`Pagamento sem conta correspondente: ${String(n.payment?.id)}`)
    await settleReplaced(s).catch(e => console.error(e))
    return new Response(result, { status: 200 })
  } catch (e) { console.error(e); return new Response(null, { status: 500 }) }
}
