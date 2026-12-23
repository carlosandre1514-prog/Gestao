# Ligar as vendas

Sem nada disto configurado, o app sai completo, liberado e sem conta. Estes passos ligam teste grátis, planos, cobrança, cópia na nuvem e as páginas de venda.

## O que cada peça faz

| Peça | Papel |
| --- | --- |
| `functions/_shared/plans.ts` | Preços, dias de teste, tolerância e devolução. O app, a página de venda e o servidor leem daqui. |
| `functions/conta` | O app pergunta aqui a situação, assina, cancela, pede devolução e exclui a conta. |
| `functions/pagamentos` | Recebe os avisos do Asaas. |
| `migrations/` | Tabelas da assinatura, regras da cópia criptografada e o registro de acesso (data, hora e IP por 6 meses, como manda o Marco Civil). |
| `templates/codigo.html` | E-mail com o código de entrada. |
| `../site/` | Página de venda (`/conheca/`), termos de uso (`/termos/`) e privacidade (`/privacidade/`). |
| `../src/empresa.json` | Razão social, CNPJ, endereço e e-mail de atendimento. |

## 1. Contas

1. **Supabase**: crie um projeto só para o app, região São Paulo. Para vender, use o plano pago: o gratuito pausa depois de uma semana sem uso.
2. **Asaas de testes (sandbox)**: crie a conta em `sandbox.asaas.com`. A conta de verdade só entra no passo 6.
3. **E-mail**: um serviço de envio (SMTP) com o seu domínio. O envio que vem no Supabase é só para teste e limita os e-mails por hora.
4. **Domínio e hospedagem**: decida antes do primeiro cliente, porque os lançamentos ficam presos ao endereço do app. Mudou o endereço, o app abre vazio e a pessoa precisa trazer o backup. O GitHub Pages não aceita serviço pago; a Cloudflare Pages, a Netlify e outras aceitam e já leem o arquivo `public/_headers`.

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

`config push` envia o e-mail do código e a validade dele. Se perguntar, confira a lista antes de aceitar. Depois, no painel, em Authentication:

- configure o SMTP;
- em Audit Logs, desligue "Write audit logs to the database". O registro de acesso daqui já cumpre a lei e se apaga sozinho; aquele ficaria para sempre, com o e-mail da pessoa.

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
| `SITE_URL` | endereço completo do app, como `https://app.seudominio.com.br/` (para o Google e para a prévia no WhatsApp) |

Preencha também `src/empresa.json`: a lei pede razão social, CNPJ, endereço e e-mail à vista. Sem isso a publicação com vendas ligadas falha de propósito.

A página de venda fica em `/conheca/`. No provedor do domínio, aponte o endereço principal (`seudominio.com.br`) para ela.

Para ver as páginas antes de ligar as vendas: `SITE=1 npm run dev` e abra `/Gestao/conheca/`. Elas saem com uma faixa de prévia e escondidas do Google.

Antes de publicar, um advogado deve revisar os termos e a privacidade. O texto está em `site/pages.ts`; ao mudar, atualize a data `UPDATED`.

Mudou o visual do app, o nome ou a marca (`src/brand.json`)? `npm run telas` tira de novo as fotos da página de venda.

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
9. Abrir `/conheca/`, `/termos/` e `/privacidade/` e conferir preço e dados da empresa.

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

```sql
-- E-mails de quem assina, para avisar mudança de preço ou de termos (30 dias antes)
select u.email, s.plan, s.price, s.paid_until from public.subscriptions s join auth.users u on u.id = s.user_id where s.renews order by s.paid_until;
```

- **Nota fiscal**: o Asaas emite sozinho para cada assinatura (Assinaturas, abrir a assinatura, "Emitir nota fiscal de serviço"). Precisa de conta PJ e do código de serviço da sua cidade: peça ao contador.
- **Mudar preço ou prazo**: edite `plans.ts`, publique o app e rode `npx supabase functions deploy conta pagamentos`. Vale para quem assinar dali em diante. Quem já assina continua no preço antigo, e o app mostra o preço de cada um.
- **Reajustar quem já assina**: avise por e-mail 30 dias antes, como dizem os termos. Depois mude o valor de cada assinatura no Asaas, inclusive da cobrança pendente. Em assinatura no cartão isso pede a "tokenização" habilitada na conta: confirme com o suporte deles. Por fim, para o app mostrar o valor novo antes da cobrança:

```sql
-- Preço novo na tela de quem já assina (troque o plano e o valor)
update public.subscriptions set price = 34.90, updated_at = now() where plan = 'mensal' and renews;
```

- **Fila pausada no Asaas**: depois de 15 falhas seguidas ele para de avisar. Corrija e reative no painel. Os avisos ficam guardados por 14 dias, e o app também confere direto quando um plano vence.
- **Devolução depois dos 7 dias**: faça pelo painel do Asaas. O acesso é retirado sozinho quando o aviso chega.
- **Código da cópia perdido**: não há como recuperar, e é isso que garante a privacidade. A pessoa apaga a cópia e começa outra.
- **Pedido da Justiça sobre acessos**: a tabela `access_log` guarda o código da conta, o que foi pedido, o IP, a data e a hora dos últimos 6 meses. Só o SQL Editor consegue ler.

## Testes

`npm test` roda as regras de cobrança e da cópia num Postgres de verdade, com Asaas e armazenamento simulados.
