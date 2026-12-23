-- Registro de acesso: data, hora e IP de cada pedido à conta. O Marco Civil da Internet (Lei 12.965/2014, art. 15)
-- manda a empresa guardar por 6 meses, em sigilo. Passou disso, some sozinho.
-- Não tem e-mail nem ligação com a tabela de contas: se a pessoa excluir a conta, sobra só um código sem dono pelo prazo da lei.
create table public.access_log (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  action text not null,
  ip text not null,
  at timestamptz not null default now()
);
create index access_log_at on public.access_log (at);
alter table public.access_log enable row level security;
revoke all on public.access_log from anon, authenticated, service_role;
grant insert on public.access_log to service_role;

create function public.trim_access_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.access_log where at < now() - interval '6 months';
  return null;
end $$;
revoke execute on function public.trim_access_log() from public, anon, authenticated, service_role;
create trigger access_log_trim after insert on public.access_log for each statement execute function public.trim_access_log();
