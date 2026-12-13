create table private.fatur_painel (
  owner_id uuid not null references public.app_users(id) on delete cascade,
  item_key text not null,
  payload jsonb not null,
  primary key(owner_id,item_key)
);
alter table private.fatur_painel enable row level security;
revoke all on private.fatur_painel from public,anon,authenticated;

create function public.fatur_sync_painel(p_token uuid,p_owner uuid,p_items jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare account uuid; item record;
begin
  select s.user_id into account from public.app_get_session(p_token) s limit 1;
  if account is null or account is distinct from p_owner then raise exception 'Sessão inválida'; end if;
  if jsonb_typeof(p_items) is distinct from 'object' or octet_length(p_items::text)>256000 then raise exception 'Lote inválido'; end if;
  for item in select * from jsonb_each(p_items) order by key loop
    if item.key !~ '^(car|goals|(row|closed)\.[a-zA-Z0-9-]{1,64})$' or jsonb_typeof(item.value)<>'object' or octet_length(item.value::text)>2048 then raise exception 'Item inválido'; end if;
    insert into private.fatur_painel(owner_id,item_key,payload) values(account,item.key,item.value)
    on conflict(owner_id,item_key) do update set payload=excluded.payload where excluded.item_key in ('car','goals');
  end loop;
  return (select coalesce(jsonb_object_agg(item_key,payload),'{}'::jsonb) from private.fatur_painel where owner_id=account);
end $$;
revoke all on function public.fatur_sync_painel(uuid,uuid,jsonb) from public;
grant execute on function public.fatur_sync_painel(uuid,uuid,jsonb) to anon,authenticated,service_role;
