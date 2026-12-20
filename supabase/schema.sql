-- Finora: esquema completo. Execute no SQL Editor do Supabase (pode rodar de novo, é idempotente).
create extension if not exists pgcrypto;

-- ───────────── Perfis financeiros (ex.: Pessoal, Profissional, Conta conjunta) ─────────────
create table if not exists public.finance_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  emoji text not null default '💼',
  opening_balance numeric(14,2) not null default 0,
  monthly_goal numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists finance_profiles_user_idx on public.finance_profiles(user_id);

-- ───────────── Lançamentos ─────────────
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('income', 'expense')),
  description text not null check (char_length(trim(description)) > 0),
  amount numeric(14,2) not null check (amount > 0),
  category text not null,
  occurred_on date not null default current_date,
  created_at timestamptz not null default now()
);

alter table public.transactions add column if not exists profile_id uuid references public.finance_profiles(id) on delete cascade;
alter table public.transactions add column if not exists method text not null default 'debit';
alter table public.transactions add column if not exists is_fixed boolean not null default false;
alter table public.transactions add column if not exists is_paid boolean not null default true;
alter table public.transactions add column if not exists occurred_time time;
alter table public.transactions add column if not exists merchant text;
alter table public.transactions add column if not exists receipt_path text;
alter table public.transactions add column if not exists source text not null default 'manual';

alter table public.transactions drop constraint if exists transactions_method_check;
alter table public.transactions add constraint transactions_method_check check (method in ('debit', 'credit', 'pix', 'cash'));
alter table public.transactions drop constraint if exists transactions_source_check;
alter table public.transactions add constraint transactions_source_check check (source in ('manual', 'import', 'receipt'));

create index if not exists transactions_user_date_idx on public.transactions(user_id, occurred_on desc);
create index if not exists transactions_profile_date_idx on public.transactions(profile_id, occurred_on desc);

-- ───────────── Metas ─────────────
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_id uuid not null references public.finance_profiles(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  target numeric(14,2) not null check (target > 0),
  saved numeric(14,2) not null default 0 check (saved >= 0),
  deadline date,
  created_at timestamptz not null default now()
);
create index if not exists goals_profile_idx on public.goals(profile_id);

-- ───────────── RLS: cada usuário só enxerga o que é dele ─────────────
alter table public.finance_profiles enable row level security;
alter table public.transactions enable row level security;
alter table public.goals enable row level security;

do $$
declare t text;
begin
  foreach t in array array['finance_profiles', 'transactions', 'goals'] loop
    execute format('drop policy if exists "own rows select" on public.%I', t);
    execute format('drop policy if exists "own rows insert" on public.%I', t);
    execute format('drop policy if exists "own rows update" on public.%I', t);
    execute format('drop policy if exists "own rows delete" on public.%I', t);
    execute format('create policy "own rows select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Políticas antigas da primeira versão (substituídas pelas acima).
drop policy if exists "Users can read own transactions" on public.transactions;
drop policy if exists "Users can insert own transactions" on public.transactions;
drop policy if exists "Users can update own transactions" on public.transactions;
drop policy if exists "Users can delete own transactions" on public.transactions;

-- ───────────── Fotos dos comprovantes (Storage privado) ─────────────
-- Cada arquivo fica em receipts/<user_id>/<arquivo>.jpg
insert into storage.buckets (id, name, public)
values ('receipts', 'receipts', false)
on conflict (id) do nothing;

drop policy if exists "receipts own select" on storage.objects;
drop policy if exists "receipts own insert" on storage.objects;
drop policy if exists "receipts own delete" on storage.objects;
create policy "receipts own select" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "receipts own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "receipts own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Não existe seed: o dashboard começa zerado até o usuário cadastrar lançamentos.
