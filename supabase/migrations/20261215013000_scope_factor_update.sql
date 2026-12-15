create or replace function private.fatur_match(code text,enrolling boolean) returns boolean
language plpgsql set search_path=pg_catalog as $$
declare f private.fatur_factor; step bigint:=floor(extract(epoch from clock_timestamp())/30);
begin
 if code is null or code !~ '^[0-9]{6}$' then return false; end if;
 select * into f from private.fatur_factor where active=not enrolling for update;
 if not found or (enrolling and f.created<now()-interval '10 minutes') then return false; end if;
 for i in -1..1 loop
   if step+i>f.last_step and private.fatur_code(f.seed,step+i)=code then
     update private.fatur_factor set last_step=step+i,active=true
       where singleton=f.singleton and active=f.active and last_step=f.last_step;
     return found;
   end if;
 end loop;
 return false;
end $$;
revoke all on function private.fatur_match(text,boolean) from public,anon,authenticated;
