-- Apply once, transactionally. Enrollment is restricted to the database owner.
create table private.fatur_factor (
 singleton boolean primary key default true check(singleton),
 seed bytea not null, active boolean not null default false,
 last_step bigint not null default -1, created timestamptz not null default now()
);
create table private.fatur_limits (
 bucket bytea primary key, started timestamptz not null, attempts int not null
);
create index fatur_limit_expiry on private.fatur_limits(started);
create table private.fatur_events (
 hour_start timestamptz not null, event text not null, hits bigint not null,
 primary key(hour_start,event)
);
alter table private.fatur_factor enable row level security;
alter table private.fatur_limits enable row level security;
alter table private.fatur_events enable row level security;
revoke all on private.fatur_factor,private.fatur_limits,private.fatur_events from public,anon,authenticated;
create function private.fatur_event(kind text) returns void language sql set search_path=pg_catalog as $$
 insert into private.fatur_events as e values(date_trunc('hour',now()),kind,1)
 on conflict(hour_start,event) do update set hits=e.hits+1;
$$;
create function private.fatur_allow(label text, maximum int) returns boolean language plpgsql
set search_path=pg_catalog as $$
declare n int;
begin
 insert into private.fatur_limits as l values(sha256(convert_to(label,'UTF8')),now(),1)
 on conflict(bucket) do update set
 attempts=case when l.started<=now()-interval '15 minutes' then 1 else least(maximum+1,l.attempts+1) end,
 started=case when l.started<=now()-interval '15 minutes' then now() else l.started end
 returning attempts into n;
 if random()<0.02 then
   delete from private.fatur_limits where bucket in (select bucket from private.fatur_limits where started<now()-interval '1 day' limit 200 for update skip locked);
   delete from private.fatur_events where hour_start<now()-interval '30 days';
 end if;
 return n<=maximum;
end $$;

create or replace function public.app_login(p_login text,p_password text)
returns table(user_id uuid,login text,role text,session_token uuid)
language plpgsql security definer set search_path=pg_catalog as $$
declare account public.app_users%rowtype; issued uuid; k text:='password:'||lower(trim(p_login));
begin
 if p_login is null or length(trim(p_login)) not between 1 and 120 or p_password is null then return; end if;
 if not private.fatur_allow(k,8) then
   perform private.fatur_event('password_limited'); return;
 end if;
 select a.* into account from public.app_users a where lower(a.login)=lower(trim(p_login));
 if account.id is null or nullif(account.password_hash,'') is null then
   perform private.fatur_event('password_failed'); return;
 end if;
 if extensions.crypt(p_password,account.password_hash) is distinct from account.password_hash then
   perform private.fatur_event('password_failed'); return;
 end if;
 delete from private.fatur_limits where bucket=sha256(convert_to(k,'UTF8'));
 insert into public.app_sessions(user_id) values(account.id) returning token into issued;
 return query select account.id,account.login,account.role,issued;
end $$;
revoke all on function public.app_login(text,text) from public;
grant execute on function public.app_login(text,text) to anon,authenticated;

-- RFC 6238. The secret is never returned by a public function.
create function private.fatur_code(seed bytea,step bigint) returns text
language plpgsql strict set search_path=pg_catalog,extensions as $$
declare mac bytea:=hmac(int8send(step),seed,'sha1'); off int:=get_byte(mac,19)&15;
begin
 return lpad((((get_byte(mac,off)&127)*16777216+get_byte(mac,off+1)*65536+
 get_byte(mac,off+2)*256+get_byte(mac,off+3))%1000000)::text,6,'0');
end $$;
create function private.fatur_setup() returns text language plpgsql set search_path=pg_catalog,extensions as $$
declare secret bytea:=gen_random_bytes(20); bits text:=''; result text:='';
begin
 insert into private.fatur_factor(seed) values(secret) on conflict(singleton)
 do update set seed=excluded.seed,created=now() where not private.fatur_factor.active;
 if not found then raise exception 'Segundo fator já ativo'; end if;
 for i in 0..19 loop bits:=bits||(get_byte(secret,i)::bit(8))::text; end loop;
 for i in 0..31 loop
 result:=result||substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',1+substr(bits,i*5+1,5)::bit(5)::int,1);
 end loop;
 return result;
end $$;
create function private.fatur_match(code text,enrolling boolean) returns boolean
language plpgsql set search_path=pg_catalog as $$
declare f private.fatur_factor; step bigint:=floor(extract(epoch from clock_timestamp())/30);
begin
 if code is null or code !~ '^[0-9]{6}$' then return false; end if;
 select * into f from private.fatur_factor where active=not enrolling for update;
 if not found or (enrolling and f.created<now()-interval '10 minutes') then return false; end if;
 for i in -1..1 loop
   if step+i>f.last_step and private.fatur_code(f.seed,step+i)=code then
     update private.fatur_factor set last_step=step+i,active=true;
     return true;
   end if;
 end loop;
 return false;
end $$;
create function private.fatur_activate(code text) returns boolean language plpgsql set search_path=pg_catalog as $$
begin
 lock table public.app_sessions in share row exclusive mode;
 if not private.fatur_match(code,true) then return false; end if;
 delete from public.app_sessions where user_id in (select id from public.app_users where role='admin');
 perform private.fatur_event('factor_enabled');
 return true;
end $$;

alter table public.app_sessions add column fatur_pending boolean not null default false;
create function private.fatur_guard() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if exists(select 1 from public.app_users where id=new.user_id and role='admin')
 and exists(select 1 from private.fatur_factor where active) then
   new.fatur_pending:=true;
   new.expires_at:='-infinity';
 end if;
 return new;
end $$;
create trigger fatur_guard before insert on public.app_sessions for each row execute function private.fatur_guard();
create function public.fatur_verify(p_token uuid,p_code text) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare fresh uuid:=gen_random_uuid();
begin
 perform 1 from public.app_sessions s join public.app_users u on s.user_id=u.id
 where s.token=p_token and s.fatur_pending and s.created_at>now()-interval '5 minutes'
 and u.role='admin' for update of s;
 if not found then return null; end if;
 if not private.fatur_allow('admin-otp',5) then perform private.fatur_event('otp_limited'); return null; end if;
 if not private.fatur_match(p_code,false) then perform private.fatur_event('otp_failed'); return null; end if;
 update public.app_sessions set token=fresh,fatur_pending=false,expires_at=now()+interval '8 hours' where token=p_token;
 delete from private.fatur_limits where bucket=sha256(convert_to('admin-otp','UTF8'));
 perform private.fatur_event('otp_verified');
 return fresh;
end $$;
revoke all on function public.fatur_verify(uuid,text) from public;
grant execute on function public.fatur_verify(uuid,text) to anon,authenticated;
revoke all on function private.fatur_event(text),private.fatur_allow(text,int),private.fatur_code(bytea,bigint),
private.fatur_setup(),private.fatur_match(text,boolean),private.fatur_activate(text),private.fatur_guard() from public,anon,authenticated;
alter table private.fatur_painel enable row level security;
revoke all on private.fatur_painel from public,anon,authenticated;

create function public.fatur_pending(p_token uuid) returns boolean language sql
security definer set search_path=pg_catalog as $$
 select exists(select 1 from public.app_sessions where token=p_token
 and fatur_pending and created_at>now()-interval '5 minutes');
$$;
revoke all on function public.fatur_pending(uuid) from public;
grant execute on function public.fatur_pending(uuid) to anon,authenticated;

create function public.fatur_security_summary(p_token uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform private.app_require_admin(p_token);
 return (select jsonb_build_object(
   'enabled',exists(select 1 from private.fatur_factor where active),
   'failed',coalesce(sum(hits) filter(where event='password_failed'),0),
   'limited',coalesce(sum(hits) filter(where event in ('password_limited','otp_limited')),0),
   'otp',coalesce(sum(hits) filter(where event='otp_failed'),0))
   from private.fatur_events where hour_start>=date_trunc('hour',now())-interval '23 hours');
end $$;
revoke all on function public.fatur_security_summary(uuid) from public;
grant execute on function public.fatur_security_summary(uuid) to anon,authenticated;
