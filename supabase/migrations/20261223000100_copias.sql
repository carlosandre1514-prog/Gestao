-- Cópia na nuvem (opcional, ligada pela pessoa). Os arquivos chegam aqui já criptografados no aparelho dela:
-- nem quem administra o servidor consegue abrir. Cada conta tem uma pasta com o próprio código.
insert into storage.buckets (id, name, public, file_size_limit) values ('copias', 'copias', false, 20971520)
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

/* Pode gravar? Plano em dia (com os 5 dias de tolerância) e até 2 GB por conta. */
create function public.can_store() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.subscriptions where user_id = (select auth.uid()) and paid_until >= (now() at time zone 'America/Sao_Paulo')::date - 5)
    and (select coalesce(sum((metadata ->> 'size')::bigint), 0) < 2147483648 from storage.objects where bucket_id = 'copias' and name like (select auth.uid())::text || '/%')
$$;
revoke execute on function public.can_store() from public, anon;
grant execute on function public.can_store() to authenticated;

-- Ler e apagar o que é seu, sempre: mesmo com o plano terminado a pessoa busca os dados dela.
create policy "copias: ler as próprias" on storage.objects for select to authenticated
  using (bucket_id = 'copias' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "copias: apagar as próprias" on storage.objects for delete to authenticated
  using (bucket_id = 'copias' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Gravar: só na própria pasta e com o plano em dia.
create policy "copias: gravar" on storage.objects for insert to authenticated
  with check (bucket_id = 'copias' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.can_store()));
create policy "copias: atualizar" on storage.objects for update to authenticated
  using (bucket_id = 'copias' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'copias' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.can_store()));
