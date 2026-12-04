# Finora — primeira versão do frontend

Frontend React + TypeScript + Vite com identidade visual dark glassmorphism roxa e integração preparada para Supabase.

## Requisitos
- Node.js 20+
- Projeto Supabase

## Instalação
```bash
npm install
cp .env.example .env
```
Preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` com os dados do seu projeto Supabase.

```bash
npm run dev
```

## Banco de dados
No Supabase, abra **SQL Editor** e execute `supabase/schema.sql`.

O esquema ativa Row Level Security (RLS) e restringe cada usuário aos próprios registros.

## Comportamento sem configuração
Sem as variáveis Supabase, o frontend mostra um aviso de configuração e não inventa saldos, receitas ou despesas. Com Supabase configurado, o dashboard consulta os dados do usuário autenticado.

## O que já está nesta base
- Layout responsivo com menu lateral.
- Dashboard de receitas, despesas e saldo calculados a partir dos lançamentos.
- Gráfico mensal com dados reais.
- Lista das movimentações recentes.
- Cadastro de receita ou despesa.
- Filtros por mês.
- Estados vazios sem dados fictícios.

## Próximas etapas
1. Configurar URL e chave do Supabase.
2. (feito) Login/cadastro/recuperação de senha. No Supabase, defina Authentication → URL Configuration → Site URL com o endereço do app.
3. Criar gestão de contas, cartões, categorias, orçamentos e metas.
4. Adicionar testes, auditoria e exportação de relatórios.

**Importante:** a chave `anon` é própria para uso no frontend quando RLS está corretamente configurado. Nunca coloque a `service_role` no navegador.