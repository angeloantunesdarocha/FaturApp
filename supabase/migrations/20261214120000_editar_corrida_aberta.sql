create or replace function public.fatur_sync_painel(p_token uuid,p_owner uuid,p_items jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare account uuid; item record;
begin
  select s.user_id into account from public.app_get_session(p_token) s limit 1;
  if account is null or account is distinct from p_owner then raise exception 'Sessão inválida'; end if;
  if jsonb_typeof(p_items) is distinct from 'object' or octet_length(p_items::text)>256000 then raise exception 'Lote inválido'; end if;
  -- Serialize writes for this account. Apply offline edits before closing their shift.
  if p_items <> '{}'::jsonb then
    perform pg_advisory_xact_lock(hashtextextended(account::text, 0));
  end if;
  for item in select * from jsonb_each(p_items) order by (key like 'closed.%'),key loop
    if item.key !~ '^(car|goals|(row|closed)\.[a-zA-Z0-9-]{1,64})$' or jsonb_typeof(item.value)<>'object' or octet_length(item.value::text)>2048 then raise exception 'Item inválido'; end if;
    insert into private.fatur_painel as prior(owner_id,item_key,payload) values(account,item.key,item.value)
    on conflict(owner_id,item_key) do update set payload=excluded.payload where excluded.item_key in ('car','goals') or (
      excluded.item_key like 'row.%'
      and excluded.payload->>'revision' ~ '^[a-zA-Z0-9-]{1,64}$'
      and coalesce(prior.payload->>'revision','') in (excluded.payload->>'parent',excluded.payload->>'base')
      and prior.payload->>'id'=excluded.payload->>'id'
      and prior.payload->>'batch'=excluded.payload->>'batch'
      and prior.payload->>'date'=excluded.payload->>'date'
      and prior.payload->>'at'=excluded.payload->>'at'
      and not exists (select 1 from private.fatur_painel closed
        where closed.owner_id=account and closed.item_key='closed.'||(prior.payload->>'batch'))
    );
  end loop;
  return (select coalesce(jsonb_object_agg(item_key,payload),'{}'::jsonb) from private.fatur_painel where owner_id=account);
end $$;
revoke all on function public.fatur_sync_painel(uuid,uuid,jsonb) from public;
grant execute on function public.fatur_sync_painel(uuid,uuid,jsonb) to anon,authenticated,service_role;
