# Finora — gestão financeira pessoal

Dashboard financeiro em React + TypeScript + Vite, com Supabase (banco, login anônimo e armazenamento das fotos).

## O que ele faz
- **Foto do comprovante → lançamento automático.** Tire a foto do cupom, nota fiscal, comprovante da maquininha ou do Pix. O sistema lê **onde foi gasto, valor, data, hora, forma de pagamento e categoria**; você confere e salva. A foto fica guardada junto do lançamento (aba **Comprovantes**).
- **Importação de extrato e fatura** (CSV ou OFX de qualquer banco: Nubank, Inter, Itaú, Bradesco, Santander, BB, Caixa…), com tela de revisão: marcar/desmarcar linhas, editar data, descrição, tipo e categoria, e aplicar tipo/categoria em massa.
- **Dashboard**: saldo em conta agora, receitas, despesas (com valor a pagar), lucro e meta do mês; gráficos de receitas × despesas (12 meses), comparativo mensal, despesas e entradas por categoria, e “onde você mais gasta”.
- **Visão mensal ou anual**, com navegação entre meses.
- **Movimentações** em abas — Entradas, Despesas no débito/Pix, Despesas no crédito — separadas em **fixas** e **variáveis**, com marcação de pago/recebido.
- **Perfis financeiros** (ex.: Pessoal, Empresa, Conta conjunta), cada um com emoji, saldo inicial, meta e lançamentos próprios.
- **Metas** com progresso e depósitos.
- **Relatório / PDF do mês** (botão “Gerar PDF” usa a impressão do navegador → “Salvar como PDF”).
- Botão flutuante de câmera no celular para lançar um gasto em segundos.

## Instalação
```bash
npm install
cp .env.example .env   # preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
npm run dev
```

## Banco de dados (Supabase)
1. **SQL Editor** → execute `supabase/schema.sql` (pode rodar de novo; ele atualiza a versão anterior sem apagar dados).
   Cria perfis, lançamentos, metas, o bucket privado `receipts` e as regras de segurança (RLS) — cada usuário só vê os próprios dados.
2. **Authentication → Sign In / Providers** → ative **Allow anonymous sign-ins** (o app não tem tela de login; cada navegador recebe uma conta anônima).

## Leitura dos comprovantes por IA (recomendado)
A foto é analisada pela Edge Function `supabase/functions/analyze-receipt`, que usa o Claude (Anthropic) com visão.

```bash
npm i -g supabase            # ou use npx supabase
supabase login
supabase link --project-ref SEU-PROJETO
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
supabase functions deploy analyze-receipt
```
A chave da Anthropic fica **só no servidor** (segredo da função), nunca no navegador. Crie a chave em console.anthropic.com.

**Sem a função publicada**, o app continua funcionando: ele lê o texto da foto no próprio navegador (OCR com Tesseract) e tenta achar total, data, hora e estabelecimento. É gratuito, porém menos preciso — confira os campos antes de salvar.

## Publicação (GitHub Pages)
O workflow `.github/workflows/deploy.yml` publica a cada push na `main`, usando os segredos `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` do repositório.

**Importante:** a chave `anon` é própria para uso no frontend quando o RLS está configurado. Nunca coloque a `service_role` no navegador.
