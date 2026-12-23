-- Assinaturas do app.
-- O servidor não vê nenhum lançamento, saldo ou foto do cliente: só a conta (e-mail), o plano e os pagamentos do plano.
-- Ninguém acessa estas tabelas direto pela internet: só as funções do servidor, com a chave secreta.

-- Cada ida para a tela de pagamento. É o que liga um pagamento à conta certa.
create table public.checkouts (
  id text primary key,                                    -- código no provedor de pagamento
  user_id uuid not null references auth.users (id) on delete cascade,
  plan text not null,
  months int not null check (months between 1 and 24),
  method text not null check (method in ('card', 'pix')),
  value numeric(10, 2) not null check (value >= 0),
  url text not null,
  subscription_id text unique,                            -- assinatura que nasceu deste pagamento (só cartão)
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index checkouts_user on public.checkouts (user_id, created_at desc);

-- Situação atual de cada conta.
create table public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null,
  price numeric(10, 2) not null default 0,                -- quanto esta pessoa paga: quem assinou antes de um reajuste continua no preço dela
  checkout_id text not null references public.checkouts (id) on delete cascade,
  paid_until date,                                        -- último dia pago
  provider_id text,                                       -- assinatura no provedor; vazio no pagamento único (Pix)
  renews boolean not null default false,                  -- cobra sozinho no próximo vencimento
  since timestamptz not null default now(),               -- começo deste contrato (conta os 7 dias para desistir)
  pay_url text,                                           -- cobrança que não passou: link para pagar
  replaced_id text,                                       -- assinatura antiga que ainda falta encerrar no provedor
  updated_at timestamptz not null default now()
);
create index subscriptions_replaced on public.subscriptions (replaced_id) where replaced_id is not null;

create table public.payments (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  checkout_id text not null references public.checkouts (id) on delete cascade,
  value numeric(10, 2) not null,
  starts_on date not null,
  ends_on date not null check (ends_on > starts_on),
  status text not null default 'paid' check (status in ('paid', 'disputed', 'refunded')),
  paid_at timestamptz not null default now()
);
create index payments_user on public.payments (user_id);
create index payments_checkout on public.payments (checkout_id);

-- Avisos já recebidos: o provedor pode repetir o mesmo aviso, e ele só pode valer uma vez.
create table public.payment_events (
  id text primary key,
  event text not null,
  payment_id text,
  result text not null,
  received_at timestamptz not null default now()
);

alter table public.checkouts enable row level security;
alter table public.subscriptions enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
revoke all on public.checkouts, public.subscriptions, public.payments, public.payment_events from anon, authenticated;
grant select, insert, update on public.checkouts, public.subscriptions to service_role;
grant select on public.payments, public.payment_events to service_role;

/*
 * Aplica um aviso de pagamento. Tudo passa por aqui: os avisos do provedor e os que o próprio servidor cria.
 * O dia pago até quando é sempre recalculado a partir dos pagamentos válidos: não existe soma que possa acumular erro.
 * Devolve: aplicado, repetido, ignorado ou "sem dono" (pagamento que não bate com nenhuma conta).
 */
create function public.apply_payment_event(e jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  kind text := e ->> 'event';
  p jsonb := coalesce(e -> 'payment', '{}'::jsonb);
  sub_id text := nullif(p ->> 'subscription', '');
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  chk public.checkouts;
  cur public.subscriptions;
  pay public.payments;
  holder uuid;
  starts date;
  outcome text := 'ignorado';
begin
  insert into public.payment_events (id, event, payment_id, result)
    values (e ->> 'id', kind, p ->> 'id', 'aplicando') on conflict (id) do nothing;
  if not found then return 'repetido'; end if;

  select * into chk from public.checkouts where id = p ->> 'checkoutSession';
  if chk.id is null and sub_id is not null then select * into chk from public.checkouts where subscription_id = sub_id; end if;
  select * into pay from public.payments where id = p ->> 'id';
  holder := coalesce(pay.user_id, chk.user_id);
  -- um aviso de cada vez por conta
  if holder is not null then
    perform pg_advisory_xact_lock(hashtextextended(holder::text, 0));
    select * into pay from public.payments where id = p ->> 'id';
    select * into cur from public.subscriptions where user_id = holder;
  end if;

  if kind in ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED') then
    if pay.id is not null then
      -- o mesmo pagamento avisado de novo (confirmado e, depois, recebido) ou contestação resolvida a favor da loja
      update public.payments set status = 'paid' where id = pay.id and status = 'disputed';
      outcome := 'aplicado';
    elsif chk.id is null then
      outcome := 'sem dono';
    else
      if chk.paid_at is null then
        -- primeiro pagamento deste contrato: dias que ainda restavam do anterior não se perdem
        starts := greatest(case when sub_id is null then today else coalesce((p ->> 'dueDate')::date, today) end, cur.paid_until);
        update public.checkouts set paid_at = now(), subscription_id = sub_id where id = chk.id;
        insert into public.subscriptions (user_id, plan, price, checkout_id, provider_id, renews)
          values (holder, chk.plan, chk.value, chk.id, sub_id, sub_id is not null)
        on conflict (user_id) do update set
          plan = excluded.plan, price = excluded.price, checkout_id = excluded.checkout_id, provider_id = excluded.provider_id, renews = excluded.renews, since = now(), pay_url = null,
          replaced_id = case when public.subscriptions.renews and public.subscriptions.provider_id is distinct from excluded.provider_id then public.subscriptions.provider_id else public.subscriptions.replaced_id end;
      elsif chk.id = cur.checkout_id then
        starts := coalesce((p ->> 'dueDate')::date, today); -- renovação: conta do vencimento, mesmo que tenha sido paga com atraso
        update public.subscriptions set pay_url = null, price = coalesce((p ->> 'value')::numeric, price) where user_id = holder;
      else
        -- assinatura já trocada que cobrou mais uma vez: a pessoa pagou, então o tempo é dela, e a antiga precisa parar
        starts := greatest(coalesce((p ->> 'dueDate')::date, today), cur.paid_until);
        update public.subscriptions set replaced_id = sub_id where user_id = holder;
      end if;
      insert into public.payments (id, user_id, checkout_id, value, starts_on, ends_on)
        values (p ->> 'id', holder, chk.id, coalesce((p ->> 'value')::numeric, chk.value), starts, (starts + make_interval(months => chk.months))::date);
      outcome := 'aplicado';
    end if;

  elsif kind in ('PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE') and pay.id is not null then
    update public.payments set status = case when kind = 'PAYMENT_REFUNDED' then 'refunded' else 'disputed' end where id = pay.id and status <> 'refunded';
    -- contestou no cartão: não cobra mais
    if kind <> 'PAYMENT_REFUNDED' and cur.renews and pay.checkout_id = cur.checkout_id then
      update public.subscriptions set renews = false, replaced_id = provider_id where user_id = holder;
    end if;
    outcome := 'aplicado';

  elsif kind in ('PAYMENT_OVERDUE', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_DELETED') and chk.id is not null and chk.id = cur.checkout_id and pay.id is null then
    -- a renovação não passou: guarda o link para a pessoa pagar (e apaga se a cobrança for removida)
    update public.subscriptions set pay_url = case when kind <> 'PAYMENT_DELETED' and p ->> 'invoiceUrl' like 'https://%' then p ->> 'invoiceUrl' end where user_id = holder;
    outcome := 'aplicado';

  elsif kind in ('SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED') then
    update public.subscriptions set renews = false, pay_url = null, updated_at = now() where provider_id = e -> 'subscription' ->> 'id';
    if found then outcome := 'aplicado'; end if;
  end if;

  if holder is not null then
    update public.subscriptions set updated_at = now(),
      paid_until = (select max(ends_on) from public.payments where user_id = holder and status = 'paid') where user_id = holder;
  end if;
  update public.payment_events set result = outcome where id = e ->> 'id';
  return outcome;
end $$;
revoke execute on function public.apply_payment_event(jsonb) from public, anon, authenticated;
grant execute on function public.apply_payment_event(jsonb) to service_role;

/*
 * Acesso de cortesia: para você, para quem testa e para parceiros. A pessoa precisa ter entrado no app uma vez com o e-mail.
 * No editor de SQL do painel:  select public.give_access('pessoa@exemplo.com', '2099-12-31');
 * Para tirar, use uma data que já passou.
 */
create function public.give_access(mail text, until date) returns text
language plpgsql security definer set search_path = '' as $$
declare
  holder uuid := (select id from auth.users where email = lower(trim(mail)));
  code text := 'cortesia:' || holder;
begin
  if holder is null then return 'Não há conta com este e-mail: peça para a pessoa entrar no app primeiro.'; end if;
  if exists (select 1 from public.subscriptions where user_id = holder and renews) then return 'Esta conta tem uma assinatura que renova sozinha. Cancele a cobrança antes de dar a cortesia.'; end if;
  insert into public.checkouts (id, user_id, plan, months, method, value, url, paid_at) values (code, holder, 'cortesia', 1, 'pix', 0, '', now()) on conflict (id) do nothing;
  insert into public.payments (id, user_id, checkout_id, value, starts_on, ends_on) values (code, holder, code, 0, until - 1, until)
    on conflict (id) do update set starts_on = excluded.starts_on, ends_on = excluded.ends_on;
  insert into public.subscriptions (user_id, plan, checkout_id, paid_until) values (holder, 'cortesia', code, until)
    on conflict (user_id) do update set plan = excluded.plan, price = 0, checkout_id = excluded.checkout_id, provider_id = null, pay_url = null, updated_at = now(),
      paid_until = (select max(ends_on) from public.payments where user_id = holder and status = 'paid');
  return 'Pronto: ' || lower(trim(mail)) || ' tem acesso até ' || to_char(until, 'DD/MM/YYYY') || '.';
end $$;
revoke execute on function public.give_access(text, date) from public, anon, authenticated, service_role;
