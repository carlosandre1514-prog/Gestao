# Ligar as vendas

Sem nada disto configurado, o app sai completo, liberado e sem conta. Estes passos ligam teste grátis, planos, cobrança e cópia na nuvem.

## O que cada peça faz

| Peça | Papel |
| --- | --- |
| `functions/_shared/plans.ts` | Preços, dias de teste, tolerância e devolução. O app, a página de venda e o servidor leem daqui. |
| `functions/conta` | O app pergunta aqui a situação, assina, cancela, pede devolução e exclui a conta. |
| `functions/pagamentos` | Recebe os avisos do Asaas. |
| `migrations/` | Tabelas, regras de acesso e a pasta das cópias criptografadas. |
| `templates/codigo.html` | E-mail com o código de entrada. |

## 1. Contas

1. **Supabase**: crie um projeto só para o app, região São Paulo. Para vender, use o plano pago: o gratuito pausa depois de uma semana sem uso.
2. **Asaas de testes (sandbox)**: crie a conta em `sandbox.asaas.com`. A conta de verdade só entra no passo 6.
3. **E-mail**: um serviço de envio (SMTP) com o seu domínio. O envio que vem no Supabase é só para teste e limita os e-mails por hora.

## 2. Chaves

```bash
node scripts/chaves.mjs
```

Cria `supabase/.env` (fica só no seu computador) e mostra a chave pública. Preencha `APP_URL` e `ASAAS_API_KEY`.

## 3. Servidor

```bash
npx supabase login
npx supabase link --project-ref CODIGO_DO_PROJETO
npx supabase db push
npx supabase secrets set --env-file supabase/.env
npx supabase functions deploy conta pagamentos
npx supabase config push
```

`config push` envia o e-mail do código e a validade dele. Se perguntar, confira a lista antes de aceitar. Depois, no painel, em Authentication, configure o SMTP.

## 4. Aviso de pagamento (webhook)

No Asaas, em Integrações, Webhooks, crie um:

- Endereço: `https://CODIGO_DO_PROJETO.supabase.co/functions/v1/pagamentos`
- Token de autenticação: o `ASAAS_WEBHOOK_TOKEN` do `supabase/.env`
- Tipo de envio: sequencial
- Eventos de cobrança: confirmada, recebida, vencida, removida, estornada, captura do cartão recusada, chargeback solicitado e em disputa
- Eventos de assinatura: removida e inativada

## 5. App

Na hospedagem, defina e publique:

| Variável | Valor |
| --- | --- |
| `VITE_API_URL` | `https://CODIGO_DO_PROJETO.supabase.co` |
| `VITE_API_KEY` | a chave publicável (`sb_publishable_...`) |
| `VITE_LICENSE_KEY` | a chave pública do passo 2 |
| `BASE_PATH` | `/` quando o app tiver domínio próprio |

Preencha também `src/empresa.json`: a lei pede razão social, CNPJ, endereço e e-mail à vista. Sem isso a publicação com vendas ligadas falha de propósito.

## 6. Teste antes de vender

Com o sandbox, confira um por um:

1. Entrar com o e-mail e receber o código.
2. Assinar o mensal com um cartão de teste do Asaas: o app volta e mostra "Plano mensal ativo".
3. No painel do Asaas, a assinatura aparece sem data de fim.
4. Pagar o anual no Pix (o sandbox deixa simular o pagamento).
5. Trocar do mensal para o anual: a assinatura antiga some do painel.
6. Cancelar com devolução e ver o estorno no painel.
7. Ligar a cópia na nuvem no celular e abrir no computador com o código.
8. Excluir a conta.

Para vender de verdade: troque `ASAAS_URL` e `ASAAS_API_KEY`, crie o webhook também na conta de produção, rode `npx supabase secrets set --env-file supabase/.env`, coloque o dia do lançamento em `SALES_SINCE` (quem já usa ganha o teste inteiro) e publique o app e as funções de novo.

## Dia a dia

No painel do Supabase, em SQL Editor:

```sql
-- Acesso de cortesia (você, quem testa, parceiros). A pessoa precisa ter entrado no app uma vez.
select public.give_access('pessoa@exemplo.com', '2099-12-31');
```

```sql
-- Quantos têm plano em dia
select plan, count(*) as pessoas from public.subscriptions where paid_until >= current_date group by plan;
```

```sql
-- Recebido por mês
select to_char(paid_at, 'YYYY-MM') as mes, count(*) as pagamentos, sum(value) as total from public.payments where status = 'paid' and value > 0 group by 1 order by 1 desc;
```

```sql
-- Renovação que não passou: vale mandar um e-mail
select u.email, s.paid_until, s.pay_url from public.subscriptions s join auth.users u on u.id = s.user_id where s.pay_url is not null;
```

```sql
-- Pagamento que não bateu com nenhuma conta
select * from public.payment_events where result = 'sem dono' order by received_at desc;
```

- **Mudar preço ou prazo**: edite `plans.ts`, publique o app e rode `npx supabase functions deploy conta pagamentos`. Quem já assina continua no preço antigo.
- **Fila pausada no Asaas**: depois de 15 falhas seguidas ele para de avisar. Corrija e reative no painel. Os avisos ficam guardados por 14 dias, e o app também confere direto quando um plano vence.
- **Devolução depois dos 7 dias**: faça pelo painel do Asaas. O acesso é retirado sozinho quando o aviso chega.
- **Código da cópia perdido**: não há como recuperar, e é isso que garante a privacidade. A pessoa apaga a cópia e começa outra.

## Testes

`npm test` roda as regras de cobrança e da cópia num Postgres de verdade, com Asaas e armazenamento simulados.
