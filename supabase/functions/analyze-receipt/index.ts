// Edge Function: recebe a foto de um comprovante e devolve estabelecimento, valor, data, hora e categoria.
// Deploy:  supabase functions deploy analyze-receipt
// Segredo: supabase secrets set ANTHROPIC_API_KEY=...
import Anthropic from 'npm:@anthropic-ai/sdk@^1.23.0'

const CATEGORIES = [
  'Alimentação', 'Mercado', 'Transporte', 'Combustível', 'Moradia', 'Contas', 'Saúde', 'Educação',
  'Lazer', 'Assinaturas', 'Compras', 'Vestuário', 'Pets', 'Viagem', 'Serviços', 'Outros',
]

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['is_receipt', 'merchant', 'amount', 'date', 'time', 'category', 'payment_method', 'description', 'confidence'],
  properties: {
    is_receipt: { type: 'boolean', description: 'true se a imagem for um comprovante, nota fiscal, cupom ou recibo de pagamento' },
    merchant: { type: 'string', description: 'Nome do estabelecimento ou recebedor (onde foi gasto). Vazio se não legível.' },
    amount: { type: 'number', description: 'Valor TOTAL pago em reais, ex.: 45.9. Use 0 se não legível.' },
    date: { type: 'string', description: 'Data da compra no formato AAAA-MM-DD. Vazio se não legível.' },
    time: { type: 'string', description: 'Hora da compra no formato HH:MM (24h). Vazio se não legível.' },
    category: { type: 'string', enum: CATEGORIES },
    payment_method: { type: 'string', enum: ['debit', 'credit', 'pix', 'cash', 'unknown'] },
    description: { type: 'string', description: 'Descrição curta do que foi comprado, em português (até 60 caracteres).' },
    confidence: { type: 'string', enum: ['alta', 'media', 'baixa'] },
  },
} as const

const SYSTEM = `Você lê fotos de comprovantes brasileiros (cupom fiscal, NFC-e, comprovante de cartão/maquininha, comprovante de Pix, recibos) e extrai os dados da compra.
Regras:
- "amount" é o valor TOTAL efetivamente pago (após descontos), não subtotais nem troco.
- Valores brasileiros usam vírgula decimal: "1.234,56" = 1234.56.
- Datas brasileiras são DD/MM/AAAA; converta para AAAA-MM-DD.
- "merchant" é o nome fantasia do estabelecimento (ou o recebedor, no Pix). Prefira o nome fantasia ao razão social quando os dois aparecem.
- "payment_method": crédito → credit, débito → debit, Pix → pix, dinheiro → cash; se não estiver escrito, unknown.
- Nunca invente: se um campo não estiver legível, deixe vazio (ou 0 para valor) e baixe a confiança.`

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const MEDIA = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
type Media = (typeof MEDIA)[number]

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'ANTHROPIC_API_KEY não configurada na função.' }, 501)

  let body: { image?: string; media_type?: string }
  try { body = await req.json() } catch { return json({ error: 'JSON inválido' }, 400) }
  const image = body.image ?? ''
  const mediaType = (MEDIA as readonly string[]).includes(body.media_type ?? '') ? body.media_type as Media : 'image/jpeg'
  if (!image || image.length > 7_000_000) return json({ error: 'Envie uma imagem em base64 de até ~5 MB.' }, 400)

  const client = new Anthropic()
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { format: { type: 'json_schema', schema } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
          { type: 'text', text: `Extraia os dados deste comprovante. Hoje é ${new Date().toISOString().slice(0, 10)}.` },
        ],
      }],
    })
    if (response.stop_reason === 'refusal') return json({ error: 'A análise foi recusada para esta imagem.' }, 422)
    const text = response.content.find(b => b.type === 'text')
    if (!text || text.type !== 'text') return json({ error: 'Resposta vazia do modelo.' }, 502)
    return json({ engine: 'claude', ...JSON.parse(text.text) })
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'Muitas análises seguidas. Tente de novo em instantes.' }, 429)
    if (err instanceof Anthropic.AuthenticationError) return json({ error: 'Chave da Anthropic inválida.' }, 500)
    if (err instanceof Anthropic.APIError) return json({ error: `Erro na análise (${err.status}).` }, 502)
    return json({ error: 'Falha inesperada ao analisar o comprovante.' }, 500)
  }
})
