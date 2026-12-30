-- KitaKo — Supabase database setup.
-- Run once in the Supabase dashboard: SQL Editor → New query → paste this whole file → Run.
-- Safe to run again: it creates what is missing and replaces functions, triggers and policies.

create extension if not exists pgcrypto with schema extensions;

-- ============ tables ============
create table if not exists public.businesses (
  id          uuid primary key default gen_random_uuid(),
  username    text not null unique check (username ~ '^[a-z0-9][a-z0-9-]{2,29}$'),
  name        text not null check (length(name) between 1 and 120),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- business password (cashiers enter it to open business mode). No policies: only the functions below read it.
create table if not exists public.business_secrets (
  biz_id     uuid primary key references public.businesses(id) on delete cascade,
  pass_hash  text not null
);

create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  fullname    text not null default '',
  username    text check (username ~ '^[a-zA-Z0-9_.]{3,20}$'),   -- null until a Google sign-up picks one
  email       text not null default '',
  role        text check (role in ('owner', 'cashier')),          -- null until a Google sign-up picks one
  biz_id      uuid references public.businesses(id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index if not exists profiles_username_lower on public.profiles (lower(username));
create index if not exists profiles_biz on public.profiles (biz_id);

-- each business's app data: one row per data type (settings, products, …);
-- sales (txns:YYYY-MM) and stock moves (stockMoves:YYYY-MM) get one row per month
create table if not exists public.business_data (
  biz_id      uuid not null references public.businesses(id) on delete cascade,
  key         text not null check (length(key) <= 40),
  value       jsonb not null,
  version     integer not null default 1,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null,
  primary key (biz_id, key)
);

-- a cashier who asked to join waits here until the owner approves
alter table public.profiles add column if not exists pending_biz uuid references public.businesses(id) on delete set null;
create index if not exists profiles_pending on public.profiles (pending_biz) where pending_biz is not null;

-- proof that someone accepted the Terms and Privacy Policy and passed the 18+ check (the birth date itself is never stored)
create table if not exists public.consents (
  user_id        uuid not null references auth.users(id) on delete cascade,
  version        text not null check (version ~ '^\d{4}-\d{2}-\d{2}$'),
  age_confirmed  boolean not null check (age_confirmed),
  accepted_at    timestamptz not null default now(),
  primary key (user_id, version)
);

-- messages from the contact page. Read them in the Supabase dashboard: Table Editor → contact_messages.
create table if not exists public.contact_messages (
  id           bigint generated always as identity primary key,
  user_id      uuid references auth.users(id) on delete set null,
  topic        text not null,
  reply_email  text not null,
  message      text not null,
  created_at   timestamptz not null default now()
);

-- the API cannot reach this schema; only the functions below use it
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- cashiers who opened business mode, and until when
create table if not exists private.unlocks (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  biz_id      uuid not null references public.businesses(id) on delete cascade,
  expires_at  timestamptz not null
);

-- counts recent attempts, to slow down password guessing and spam
create table if not exists private.attempts (
  key    text primary key,
  n      integer not null,
  since  timestamptz not null
);

-- Senior Citizen / PWD ID numbers, encrypted. The sale itself only keeps a masked number.
create table if not exists private.id_numbers (
  biz_id  uuid not null references public.businesses(id) on delete cascade,
  txn_id  text not null,
  enc     bytea not null,
  primary key (biz_id, txn_id)
);

-- the encryption key is generated here and kept in Supabase Vault, never in the app or this file
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'kitako_id_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'kitako_id_key', 'Encrypts Senior/PWD ID numbers. Losing it makes them unreadable.');
  end if;
end $$;

-- ============ helpers ============
create or replace function public.my_biz() returns uuid
language sql stable security definer set search_path = '' as $$
  select biz_id from public.profiles where id = auth.uid()
$$;

-- the business the caller owns, if any
create or replace function public.my_owned_biz() returns uuid
language sql stable security definer set search_path = '' as $$
  select b.id from public.businesses b join public.profiles p on p.biz_id = b.id
   where p.id = auth.uid() and b.owner_id = p.id
$$;

-- full access: the owner, or a cashier whose business mode is open
create or replace function public.is_full() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_owned_biz() is not null
      or exists (select 1 from private.unlocks u where u.user_id = auth.uid() and u.biz_id = public.my_biz() and u.expires_at > now())
$$;

create or replace function private.require_consent() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.consents where user_id = auth.uid()) then
    raise exception 'Accept the Terms and Privacy Policy first';
  end if;
end $$;

-- true while p_key had fewer than p_max recorded attempts in the current window
create or replace function private.may_try(p_key text, p_max integer, p_window interval) returns boolean
language sql volatile security definer set search_path = '' as $$
  select not exists (select 1 from private.attempts where key = p_key and n >= p_max and since > now() - p_window)
$$;

create or replace function private.record_try(p_key text, p_window interval) returns void
language sql volatile security definer set search_path = '' as $$
  insert into private.attempts as a (key, n, since) values (p_key, 1, now())
  on conflict (key) do update
     set n = case when a.since > now() - p_window then a.n + 1 else 1 end,
         since = case when a.since > now() - p_window then a.since else now() end
$$;

create or replace function private.id_key() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'kitako_id_key'
$$;

-- same rule as maskId() in js/utils.js
create or replace function private.mask_id(p text) returns text
language sql immutable set search_path = '' as $$
  select '••••' || right(p, case when length(p) > 6 then 4 else 2 end)
$$;

-- takes a list of sales, encrypts any readable ID number and returns the list with masked numbers
create or replace function private.seal_ids(p_biz uuid, p_txns jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_txns) <> 'array' then raise exception 'Sales must be a list'; end if;
  insert into private.id_numbers (biz_id, txn_id, enc)
  select distinct on (t->>'id') p_biz, t->>'id', extensions.pgp_sym_encrypt(left(t->'discount'->>'idNo', 60), private.id_key(), 'cipher-algo=aes256')
    from jsonb_array_elements(p_txns) t
   where t->>'id' is not null and coalesce(t->'discount'->>'idNo', '') <> '' and t->'discount'->>'idNo' not like '•%'
  on conflict (biz_id, txn_id) do update set enc = excluded.enc;
  return coalesce((
    select jsonb_agg(case when coalesce(t->'discount'->>'idNo', '') <> '' and t->'discount'->>'idNo' not like '•%'
                          then jsonb_set(t, '{discount,idNo}', to_jsonb(private.mask_id(left(t->'discount'->>'idNo', 60)))) else t end order by o)
      from jsonb_array_elements(p_txns) with ordinality x(t, o)), '[]'::jsonb);
end $$;

-- adds items to the front of a list row, keeping at most p_keep
create or replace function private.prepend(p_biz uuid, p_key text, p_items jsonb, p_keep integer) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.business_data as d (biz_id, key, value, updated_by) values (p_biz, p_key, p_items, auth.uid())
  on conflict (biz_id, key) do update
     set value = (select coalesce(jsonb_agg(e order by o), '[]'::jsonb) from jsonb_array_elements(p_items || d.value) with ordinality x(e, o) where o <= p_keep),
         version = d.version + 1, updated_at = now(), updated_by = auth.uid()
$$;

create or replace function private.notice(p_type text, p_title text, p_msg text) returns jsonb
language sql volatile set search_path = '' as $$
  select jsonb_build_array(jsonb_build_object('id', 'n' || replace(gen_random_uuid()::text, '-', ''), 'type', p_type, 'title', p_title, 'msg', p_msg,
    'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'read', false))
$$;

-- ============ new login → profile row ============
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m  jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  r  text  := m->>'role';
  un text  := m->>'username';
begin
  if r is not null and r not in ('owner', 'cashier') then r := null; end if;
  if un is not null and (un !~ '^[a-zA-Z0-9_.]{3,20}$'
       or exists (select 1 from public.profiles where lower(username) = lower(un))) then un := null; end if;
  insert into public.profiles (id, fullname, username, email, role)
  values (new.id,
          coalesce(nullif(m->>'fullname', ''), nullif(m->>'full_name', ''), nullif(m->>'name', ''), split_part(coalesce(new.email, ''), '@', 1)),
          un, coalesce(new.email, ''), r);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.handle_user_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end $$;
drop trigger if exists on_auth_user_email on auth.users;
create trigger on_auth_user_email after update of email on auth.users
  for each row execute function public.handle_user_email();

-- ============ row level security ============
alter table public.profiles         enable row level security;
alter table public.businesses       enable row level security;
alter table public.business_secrets enable row level security;
alter table public.business_data    enable row level security;
alter table public.consents         enable row level security;
alter table public.contact_messages enable row level security;   -- no policies: only the dashboard reads it
alter table private.unlocks         enable row level security;
alter table private.attempts        enable row level security;
alter table private.id_numbers      enable row level security;

drop policy if exists "consents: read own" on public.consents;
create policy "consents: read own" on public.consents for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "profiles: self and coworkers" on public.profiles;
create policy "profiles: self and coworkers" on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or (biz_id = (select public.my_biz()) and (select public.is_full()))
         or pending_biz = (select public.my_owned_biz()));

drop policy if exists "profiles: edit self, owner edits staff" on public.profiles;
create policy "profiles: edit self, owner edits staff" on public.profiles for update to authenticated
  using (id = (select auth.uid())
         or (biz_id = (select public.my_biz())
             and exists (select 1 from public.businesses b where b.id = biz_id and b.owner_id = (select auth.uid()))))
  with check (true);

drop policy if exists "businesses: members read" on public.businesses;
create policy "businesses: members read" on public.businesses for select to authenticated
  using (id = (select public.my_biz()));

drop policy if exists "businesses: members rename" on public.businesses;
create policy "businesses: members rename" on public.businesses for update to authenticated
  using (id = (select public.my_biz()) and (select public.is_full())) with check (true);

drop policy if exists "data: members read" on public.business_data;
create policy "data: members read" on public.business_data for select to authenticated
  using (biz_id = (select public.my_biz())
         and ((select public.is_full()) or key in ('settings', 'categories', 'products', 'discounts', 'held', 'register', 'meta')));

-- nobody writes this table directly: put_data and record_sale below check who may save what
drop policy if exists "data: members insert" on public.business_data;
drop policy if exists "data: members update" on public.business_data;

-- column-level limits: role, business and email only change through the functions and triggers here
revoke all on public.profiles, public.businesses, public.business_secrets, public.business_data, public.consents, public.contact_messages from anon, authenticated;
revoke all on all tables in schema private from anon, authenticated;
grant select on public.profiles, public.businesses, public.business_data, public.consents to authenticated;
grant update (fullname, username) on public.profiles to authenticated;
grant update (name) on public.businesses to authenticated;

-- ============ functions the app calls ============
-- sign-up: is a username free? (answers only true/false)
create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(trim(p_username)))
$$;

-- log in with a username: returns the email only when the password is right, so nobody can look up other people's emails
drop function if exists public.email_for_login(text);
create or replace function public.login_email(p_username text, p_password text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare k text := 'login:' || left(lower(trim(p_username)), 40); e text;
begin
  if not private.may_try(k, 10, interval '15 minutes') then raise exception 'Too many attempts. Wait 15 minutes, or log in with your email.'; end if;
  select u.email into e from public.profiles p join auth.users u on u.id = p.id
   where lower(p.username) = lower(trim(p_username)) and coalesce(u.encrypted_password, '') <> ''
     and u.encrypted_password = extensions.crypt(p_password, u.encrypted_password);
  if e is null then perform private.record_try(k, interval '15 minutes'); else delete from private.attempts where key = k; end if;
  return e;
end $$;

-- accept the Terms and Privacy Policy. The birth date is only checked, never saved.
create or replace function public.accept_terms(p_version text, p_birthdate date) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Manila')::date;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_birthdate is null or p_birthdate < today - interval '120 years' or p_birthdate > today then raise exception 'Enter your real date of birth'; end if;
  if p_birthdate > today - interval '18 years' then raise exception 'KitaKo is only for people 18 and older'; end if;
  insert into public.consents (user_id, version, age_confirmed) values (auth.uid(), p_version, true) on conflict do nothing;
end $$;

-- Google sign-up (or a sign-up whose username was taken meanwhile): choose role and username
create or replace function public.complete_profile(p_fullname text, p_username text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_role not in ('owner', 'cashier') then raise exception 'Invalid role'; end if;
  update public.profiles
     set fullname = p_fullname, username = p_username, role = coalesce(role, p_role)
   where id = auth.uid() and (role is null or username is null);
  if not found then raise exception 'Profile is already set up'; end if;
end $$;

-- owner: create the business and become its owner
create or replace function public.create_business(p_username text, p_name text, p_password text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b uuid;
begin
  perform private.require_consent();
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'owner' and biz_id is null) then
    raise exception 'Only a business owner without a business can create one';
  end if;
  if length(p_password) < 10 then raise exception 'Business password must be at least 10 characters'; end if;
  insert into public.businesses (username, name, owner_id) values (lower(trim(p_username)), p_name, auth.uid()) returning id into b;
  insert into public.business_secrets (biz_id, pass_hash) values (b, extensions.crypt(p_password, extensions.gen_salt('bf')));
  update public.profiles set biz_id = b where id = auth.uid();
  return b;
end $$;

-- cashier: ask to join a business by its username. Nothing is visible until the owner approves.
drop function if exists public.join_business(text);
create or replace function public.join_business(p_username text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare b uuid; me public.profiles; k text := 'join:' || auth.uid();
begin
  perform private.require_consent();
  select * into me from public.profiles where id = auth.uid() and role = 'cashier' and biz_id is null;
  if not found then raise exception 'Only cashiers without a business can ask to join one'; end if;
  if not private.may_try(k, 20, interval '1 hour') then raise exception 'Too many attempts. Try again in an hour.'; end if;
  perform private.record_try(k, interval '1 hour');
  select id into b from public.businesses where username = lower(trim(p_username));
  if b is null then raise exception 'No business uses that username' using errcode = 'P0002'; end if;
  if me.pending_biz is not distinct from b then return; end if;
  update public.profiles set pending_biz = b where id = auth.uid();
  perform private.prepend(b, 'notifs', private.notice('info', 'New cashier request', left(me.fullname, 80) || ' (' || coalesce(me.username, '') || ') asks to join. Approve or decline in Settings → Business account & staff.'), 300);
end $$;

create or replace function public.cancel_join() returns void
language sql volatile security definer set search_path = '' as $$
  update public.profiles set pending_biz = null where id = auth.uid()
$$;

-- owner: approve or decline a cashier's request
create or replace function public.answer_join(p_user uuid, p_ok boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare b uuid := public.my_owned_biz();
begin
  update public.profiles set biz_id = case when p_ok then b end, pending_biz = null
   where id = p_user and pending_biz = b and role = 'cashier' and biz_id is null;
  if not found then raise exception 'That request is no longer open'; end if;
end $$;

-- business mode: the right business password opens it for 12 hours, or until lock_business
create or replace function public.check_business_password(p_password text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare k text := 'biz:' || auth.uid(); b uuid := public.my_biz();
begin
  if not private.may_try(k, 5, interval '15 minutes') then raise exception 'Too many attempts. Wait 15 minutes, then try again.'; end if;
  if not exists (select 1 from public.business_secrets s where s.biz_id = b and s.pass_hash = extensions.crypt(p_password, s.pass_hash)) then
    perform private.record_try(k, interval '15 minutes');
    return false;
  end if;
  delete from private.attempts where key = k;
  insert into private.unlocks (user_id, biz_id, expires_at) values (auth.uid(), b, now() + interval '12 hours')
  on conflict (user_id) do update set biz_id = excluded.biz_id, expires_at = excluded.expires_at;
  return true;
end $$;

create or replace function public.lock_business() returns void
language sql volatile security definer set search_path = '' as $$
  delete from private.unlocks where user_id = auth.uid()
$$;

create or replace function public.set_business_password(p_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if length(p_password) < 10 then raise exception 'Business password must be at least 10 characters'; end if;
  update public.business_secrets s set pass_hash = extensions.crypt(p_password, extensions.gen_salt('bf'))
    from public.businesses b where b.id = s.biz_id and b.owner_id = auth.uid();
  if not found then raise exception 'Only the business owner can change the business password'; end if;
  delete from private.unlocks where biz_id = public.my_owned_biz();   -- everyone has to enter the new one
end $$;

-- owner: remove a cashier from the business (their login stays; they can ask to join again)
create or replace function public.remove_staff(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles p set biz_id = null
    from public.businesses b
   where p.id = p_user and p.role = 'cashier' and p.biz_id = b.id and b.owner_id = auth.uid();
  if not found then raise exception 'Cashier not found in your business'; end if;
  delete from private.unlocks where user_id = p_user;
end $$;

-- save one data row only if nobody changed it since this device last read it (version check).
-- Returns the new version, or null when another device saved first (the app then merges and retries).
-- Cashiers outside business mode may only save held orders and the cash register, and cannot rewrite past shifts.
create or replace function public.put_data(p_biz uuid, p_key text, p_value jsonb, p_version integer) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare v integer; old jsonb; cur jsonb; nxt jsonb; val jsonb := p_value; allowed boolean := public.is_full();
begin
  if p_biz is null or p_biz is distinct from public.my_biz() then raise exception 'You are not a member of this business'; end if;
  if p_value is null or p_key !~ '^(settings|categories|products|held|discounts|register|notifs|meta|(txns|stockMoves):\d{4}-\d{2})$' then raise exception 'Unknown data'; end if;
  if not allowed and p_key not in ('held', 'register') then raise exception 'Open business mode to change this'; end if;
  if allowed then update private.unlocks set expires_at = now() + interval '12 hours' where user_id = auth.uid(); end if;   -- stays open while in use
  if p_version > 0 then
    select value into old from public.business_data where biz_id = p_biz and key = p_key and version = p_version for update;
    if not found then return null; end if;
  end if;
  if not allowed and p_key = 'register' then
    cur := nullif(old->'current', 'null'::jsonb); nxt := nullif(p_value->'current', 'null'::jsonb);
    if not coalesce(p_value->'history' @> coalesce(old->'history', '[]'::jsonb), false)
       or jsonb_array_length(p_value->'history') > jsonb_array_length(coalesce(old->'history', '[]'::jsonb)) + 1
       or (cur is not null and nxt is not null and (nxt->'id' is distinct from cur->'id' or nxt->'openedAt' is distinct from cur->'openedAt'
             or nxt->'opening' is distinct from cur->'opening' or nxt->'byId' is distinct from cur->'byId' or not coalesce(nxt->'moves' @> (cur->'moves'), false)))
       or (cur is not null and nxt is null and not (p_value->'history' @> jsonb_build_array(jsonb_build_object('id', cur->'id', 'opening', cur->'opening', 'moves', cur->'moves'))))
    then raise exception 'Past shifts and recorded cash movements cannot be changed'; end if;
  end if;
  if p_key like 'txns:%' then val := private.seal_ids(p_biz, val); end if;
  if p_version = 0 then
    insert into public.business_data (biz_id, key, value, version, updated_by) values (p_biz, p_key, val, 1, auth.uid())
    on conflict (biz_id, key) do nothing returning version into v;
    return v;
  end if;
  update public.business_data set value = val, version = version + 1, updated_at = now(), updated_by = auth.uid()
   where biz_id = p_biz and key = p_key returning version into v;
  return v;
end $$;

-- cashier outside business mode: add one sale. Stock, the movement log and the receipt counter change with it.
-- Sending the same sale twice is harmless, so the app can retry after a lost connection.
create or replace function public.record_sale(p_txn jsonb, p_notifs jsonb default '[]'::jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare b uuid := public.my_biz(); me text; at timestamptz; mon text; k text; rc integer; prods jsonb; moves jsonb;
begin
  select fullname into me from public.profiles where id = auth.uid();
  if b is null then raise exception 'You are not a member of this business'; end if;
  if length(p_txn::text) > 100000 or coalesce(p_txn->>'id', '') !~ '^TXN-[A-Z0-9-]{5,40}$' or coalesce(p_txn->>'receipt', '') !~ '^OR-\d{1,9}$'
     or jsonb_typeof(p_txn->'items') is distinct from 'array' or jsonb_array_length(p_txn->'items') not between 1 and 300
     or jsonb_typeof(p_txn->'total') is distinct from 'number' or (p_txn->>'total')::numeric < 0
     or exists (select 1 from jsonb_array_elements(p_txn->'items') i where jsonb_typeof(i->'qty') is distinct from 'number' or (i->>'qty')::numeric <= 0)
  then raise exception 'This sale is not valid'; end if;
  at := (p_txn->>'date')::timestamptz;
  if at is null or at > now() + interval '1 day' or at < now() - interval '7 days' then raise exception 'Check the date and time on this device'; end if;
  mon := to_char(at at time zone 'utc', 'YYYY-MM'); k := 'txns:' || mon;

  -- one sale at a time per business
  select value into prods from public.business_data where biz_id = b and key = 'products' for update;
  if exists (select 1 from public.business_data where biz_id = b and key = k and value @> jsonb_build_array(jsonb_build_object('id', p_txn->'id'))) then return; end if;

  p_txn := private.seal_ids(b, jsonb_build_array(p_txn || jsonb_build_object('cashier', me, 'cashierId', auth.uid())));
  insert into public.business_data as d (biz_id, key, value, updated_by) values (b, k, p_txn, auth.uid())
  on conflict (biz_id, key) do update set value = d.value || p_txn, version = d.version + 1, updated_at = now(), updated_by = auth.uid();
  p_txn := p_txn->0;

  with sold as (select i->>'pid' pid, sum((i->>'qty')::numeric) qty from jsonb_array_elements(p_txn->'items') i group by 1),
       list as (select p, o, qty, (p->>'stock')::numeric prev, greatest(0, (p->>'stock')::numeric - qty) nxt
                  from jsonb_array_elements(coalesce(prods, '[]'::jsonb)) with ordinality x(p, o) left join sold on pid = p->>'id')
  select jsonb_agg(case when qty is null then p else p || jsonb_build_object('stock', nxt, 'updated', p_txn->'date') end order by o),
         jsonb_agg(jsonb_build_object('id', 'sm' || replace(gen_random_uuid()::text, '-', ''), 'pid', p->'id', 'name', p->'name', 'sku', p->'sku', 'type', 'sale',
           'prev', prev, 'change', nxt - prev, 'next', nxt, 'reason', 'Sale ' || (p_txn->>'receipt'), 'at', p_txn->'date') order by o) filter (where qty is not null)
    into prods, moves from list;
  if moves is not null then
    update public.business_data set value = prods, version = version + 1, updated_at = now(), updated_by = auth.uid() where biz_id = b and key = 'products';
    perform private.prepend(b, 'stockMoves:' || mon, moves, 100000);
  end if;

  select coalesce((value->>'receiptCounter')::integer, 1000) into rc from public.business_data where biz_id = b and key = 'meta';
  rc := greatest(rc, least(substr(p_txn->>'receipt', 4)::integer, rc + 1000));
  update public.business_data set value = value || jsonb_build_object('receiptCounter', rc), version = version + 1, updated_at = now(), updated_by = auth.uid()
   where biz_id = b and key = 'meta';
  perform public.add_notifs(p_notifs);
end $$;

-- add notifications without being able to read or remove the others
create or replace function public.add_notifs(p_notifs jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare b uuid := public.my_biz(); add jsonb;
begin
  if b is null then raise exception 'You are not a member of this business'; end if;
  if jsonb_typeof(p_notifs) <> 'array' or jsonb_array_length(p_notifs) > 50 or length(p_notifs::text) > 50000 then raise exception 'Notifications are not valid'; end if;
  select jsonb_agg(jsonb_build_object('id', left(n->>'id', 60), 'type', n->'type', 'title', left(n->>'title', 120), 'msg', left(n->>'msg', 500), 'at', n->'at', 'read', false) order by o)
    into add from jsonb_array_elements(p_notifs) with ordinality x(n, o)
   where n->>'type' in ('low', 'out', 'sale', 'cash', 'info') and n->>'id' is not null;
  if add is not null then perform private.prepend(b, 'notifs', add, 300); end if;
end $$;

-- the sales of one shift: the open one (no id), or a closed one that the caller opened. Business mode can ask for any.
create or replace function public.shift_sales(p_shift text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b uuid := public.my_biz(); reg jsonb; s jsonb; a timestamptz; z timestamptz;
begin
  select value into reg from public.business_data where biz_id = b and key = 'register';
  if p_shift is null then s := nullif(reg->'current', 'null'::jsonb);
  else select h into s from jsonb_array_elements(reg->'history') h where h->>'id' = p_shift and (h->>'byId' = auth.uid()::text or public.is_full()) limit 1; end if;
  if s is null then return '[]'::jsonb; end if;
  a := (s->>'openedAt')::timestamptz; z := coalesce((s->>'closedAt')::timestamptz, now() + interval '1 day');
  return coalesce((select jsonb_agg(t order by t->>'date') from public.business_data d, jsonb_array_elements(d.value) t
    where d.biz_id = b and d.key like 'txns:%' and right(d.key, 7) between to_char(a at time zone 'utc', 'YYYY-MM') and to_char(z at time zone 'utc', 'YYYY-MM')
      and (t->>'date')::timestamptz between a and z), '[]'::jsonb);
end $$;

-- the full Senior/PWD ID number of one sale (owner or business mode)
create or replace function public.reveal_id_number(p_txn text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_full() then raise exception 'Open business mode to see this'; end if;
  return (select extensions.pgp_sym_decrypt(enc, private.id_key()) from private.id_numbers where biz_id = public.my_biz() and txn_id = p_txn);
end $$;

create or replace function public.send_contact_message(p_topic text, p_email text, p_message text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if coalesce(p_email, '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(p_email) > 200 then raise exception 'Enter a valid email address'; end if;
  if length(trim(coalesce(p_message, ''))) not between 10 and 4000 then raise exception 'Write a message of 10 to 4000 characters'; end if;
  if coalesce(p_topic, '') not in ('Privacy request', 'Security problem', 'Account help', 'Other') then raise exception 'Choose a topic'; end if;
  if not private.may_try('contact:' || lower(p_email), 5, interval '1 hour') or not private.may_try('contact', 60, interval '1 hour') then
    raise exception 'Too many messages right now. Try again in an hour.'; end if;
  perform private.record_try('contact:' || lower(p_email), interval '1 hour'); perform private.record_try('contact', interval '1 hour');
  delete from public.contact_messages where created_at < now() - interval '12 months';   -- as promised in the Privacy Policy
  insert into public.contact_messages (user_id, topic, reply_email, message) values (auth.uid(), p_topic, lower(trim(p_email)), trim(p_message));
end $$;

-- erase the caller's login. An owner's business and all its records go with it.
create or replace function public.delete_my_account(p_confirm text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_confirm is distinct from 'DELETE' then raise exception 'Type DELETE to confirm'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ============ one-time upgrade of data saved by older versions ============
update public.business_data set value = private.seal_ids(biz_id, value), version = version + 1
 where key like 'txns:%' and jsonb_path_exists(value, '$[*].discount.idNo ? (@ != "" && !(@ starts with "•"))');
update public.business_data d set version = version + 1,
       value = (select jsonb_agg(h #- '{cart,idNo}' order by o) from jsonb_array_elements(d.value) with ordinality x(h, o))
 where key = 'held' and jsonb_path_exists(value, '$[*].cart.idNo ? (@ != "")');

-- who may call what
revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function
  public.my_biz(), public.my_owned_biz(), public.is_full(), public.handle_new_user(), public.handle_user_email(),
  public.username_available(text), public.login_email(text, text), public.accept_terms(text, date), public.complete_profile(text, text, text),
  public.create_business(text, text, text), public.join_business(text), public.cancel_join(), public.answer_join(uuid, boolean),
  public.check_business_password(text), public.lock_business(), public.set_business_password(text), public.remove_staff(uuid),
  public.put_data(uuid, text, jsonb, integer), public.record_sale(jsonb, jsonb), public.add_notifs(jsonb), public.shift_sales(text),
  public.reveal_id_number(text), public.send_contact_message(text, text, text), public.delete_my_account(text)
from public, anon, authenticated;

grant execute on function public.username_available(text), public.login_email(text, text), public.send_contact_message(text, text, text) to anon, authenticated;
grant execute on function
  public.my_biz(), public.my_owned_biz(), public.is_full(), public.accept_terms(text, date), public.complete_profile(text, text, text),
  public.create_business(text, text, text), public.join_business(text), public.cancel_join(), public.answer_join(uuid, boolean),
  public.check_business_password(text), public.lock_business(), public.set_business_password(text), public.remove_staff(uuid),
  public.put_data(uuid, text, jsonb, integer), public.record_sale(jsonb, jsonb), public.add_notifs(jsonb), public.shift_sales(text),
  public.reveal_id_number(text), public.delete_my_account(text)
to authenticated;
