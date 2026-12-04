-- =====================================================================
--  007 CHRISTMAS AWARDS — Supabase schema, security policies & RPCs
--  Run this whole file once in Supabase → SQL Editor → New query → Run.
--  It is idempotent: running it again is safe.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. TABLES
-- ---------------------------------------------------------------------

-- One row per anonymous submission. No guest identity is stored.
create table if not exists public.nominations (
  id              uuid primary key,                      -- client-generated submission ID
  sparkle_outfit  text check (sparkle_outfit is null or char_length(sparkle_outfit) between 2 and 60),
  high_roller     text check (high_roller    is null or char_length(high_roller)    between 2 and 60),
  bond_prop       text check (bond_prop      is null or char_length(bond_prop)      between 2 and 60),
  created_at      timestamptz not null default now(),
  constraint nominations_at_least_one
    check (coalesce(sparkle_outfit, high_roller, bond_prop) is not null)
);
create index if not exists nominations_created_at_idx on public.nominations (created_at);

-- Single-row settings table (open/closed switch + private salt for rate limiting).
create table if not exists public.app_settings (
  id                int primary key default 1 check (id = 1),
  nominations_open  boolean not null default true,
  rate_salt         text not null default md5(random()::text || clock_timestamp()::text),
  updated_at        timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- Who is allowed into the admin dashboard (Supabase Auth user IDs).
create table if not exists public.admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  email       text,
  created_at  timestamptz not null default now()
);

-- Manual name merges. Original nomination rows are never modified:
-- a normalised variant ("john  smith" → "john smith") maps to a canonical display name.
create table if not exists public.name_merges (
  variant_key     text primary key check (char_length(variant_key) between 1 and 80),
  canonical_name  text not null check (char_length(canonical_name) between 1 and 80),
  created_at      timestamptz not null default now(),
  created_by      uuid default auth.uid()
);

-- Anti-spam log. Deliberately NOT linked to nominations, so submissions stay anonymous.
-- Stores only a salted hash of the requester IP for a short time.
create table if not exists public.submission_log (
  ip_hash     text not null,
  created_at  timestamptz not null default now()
);
create index if not exists submission_log_idx on public.submission_log (ip_hash, created_at);

-- ---------------------------------------------------------------------
-- 2. ROW LEVEL SECURITY — deny by default
-- ---------------------------------------------------------------------
alter table public.nominations    enable row level security;
alter table public.app_settings   enable row level security;
alter table public.admins         enable row level security;
alter table public.name_merges    enable row level security;
alter table public.submission_log enable row level security;

-- The public (anon) role gets NO direct table access at all.
revoke all on public.nominations, public.app_settings, public.admins,
              public.name_merges, public.submission_log from anon;
-- Signed-in users only get what the policies below allow (and only if they are admins).
revoke all on public.nominations, public.app_settings, public.admins,
              public.name_merges, public.submission_log from authenticated;
grant select                          on public.nominations  to authenticated;
grant select, update (nominations_open, updated_at) on public.app_settings to authenticated;
grant select                          on public.admins       to authenticated;
grant select, insert, update, delete  on public.name_merges  to authenticated;

-- Helper: is the current signed-in user an admin?
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;

drop policy if exists "admins read nominations" on public.nominations;
create policy "admins read nominations" on public.nominations
  for select to authenticated using (public.is_admin());

drop policy if exists "admins read settings" on public.app_settings;
create policy "admins read settings" on public.app_settings
  for select to authenticated using (public.is_admin());

drop policy if exists "admins update settings" on public.app_settings;
create policy "admins update settings" on public.app_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins see own admin row" on public.admins;
create policy "admins see own admin row" on public.admins
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "admins manage merges" on public.name_merges;
create policy "admins manage merges" on public.name_merges
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- submission_log: no policies → nobody except the SECURITY DEFINER function can touch it.

-- ---------------------------------------------------------------------
-- 3. PUBLIC RPCs (the ONLY things the public website can call)
-- ---------------------------------------------------------------------

-- Is the ballot open? Returns a boolean only — never any results.
create or replace function public.nominations_open()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select nominations_open from public.app_settings where id = 1), false);
$$;

-- Clean + validate one nominee name. Returns NULL for blank input.
create or replace function public._clean_nominee(p text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare v text;
begin
  if p is null then return null; end if;
  v := btrim(regexp_replace(p, '\s+', ' ', 'g'));
  if v = '' then return null; end if;
  if char_length(v) < 2 or char_length(v) > 60 then
    raise exception 'invalid_name_length' using errcode = 'P0001';
  end if;
  -- No markup, code-ish symbols, control characters or links.
  if v ~ '[<>{}\[\]\\|^~`$=@#%*_+;:/"]' or v ~ '[[:cntrl:]]' or v ~* '(https?|www\.)' then
    raise exception 'invalid_name_chars' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- Submit nominations. Idempotent on the submission ID, so a retry after a
-- network glitch can never create a duplicate row.
create or replace function public.submit_nominations(
  p_id              uuid,
  p_sparkle_outfit  text default null,
  p_high_roller     text default null,
  p_bond_prop       text default null,
  p_website         text default null   -- honeypot: humans never fill this in
)
returns json
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_sparkle  text;
  v_roller   text;
  v_prop     text;
  v_open     boolean;
  v_salt     text;
  v_ip       text;
  v_hash     text;
  v_recent   int;
  v_total    int;
  v_inserted int;
  -- Tunable anti-spam limits. Generous, because many guests share the venue Wi-Fi IP.
  c_per_ip_limit  constant int := 120;          -- submissions per IP ...
  c_window        constant interval := '5 minutes'; -- ... per this window
  c_global_cap    constant int := 3000;         -- hard ceiling for the whole event
begin
  if p_id is null then
    raise exception 'missing_id' using errcode = 'P0001';
  end if;

  -- Honeypot tripped: pretend success, store nothing.
  if coalesce(btrim(p_website), '') <> '' then
    return json_build_object('status', 'ok');
  end if;

  select nominations_open, rate_salt into v_open, v_salt from public.app_settings where id = 1;
  if not coalesce(v_open, false) then
    raise exception 'nominations_closed' using errcode = 'P0001';
  end if;

  v_sparkle := public._clean_nominee(p_sparkle_outfit);
  v_roller  := public._clean_nominee(p_high_roller);
  v_prop    := public._clean_nominee(p_bond_prop);
  if coalesce(v_sparkle, v_roller, v_prop) is null then
    raise exception 'empty_ballot' using errcode = 'P0001';
  end if;

  -- Already received this exact submission ID? Report success, change nothing.
  if exists (select 1 from public.nominations where id = p_id) then
    return json_build_object('status', 'duplicate');
  end if;

  -- Rate limiting by salted IP hash (IP itself is never stored).
  v_ip := split_part(coalesce(
            nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for',
            'unknown'), ',', 1);
  v_hash := md5(v_salt || btrim(v_ip));
  delete from public.submission_log where created_at < now() - interval '1 hour';
  select count(*) into v_recent from public.submission_log
    where ip_hash = v_hash and created_at > now() - c_window;
  if v_recent >= c_per_ip_limit then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select count(*) into v_total from public.nominations;
  if v_total >= c_global_cap then
    raise exception 'capacity_reached' using errcode = 'P0001';
  end if;

  insert into public.nominations (id, sparkle_outfit, high_roller, bond_prop)
  values (p_id, v_sparkle, v_roller, v_prop)
  on conflict (id) do nothing;
  get diagnostics v_inserted = row_count;

  insert into public.submission_log (ip_hash) values (v_hash);

  return json_build_object('status', case when v_inserted = 1 then 'ok' else 'duplicate' end);
end;
$$;

-- Lock down function execution: revoke the default PUBLIC grant, then allow only what is needed.
revoke all on function public.submit_nominations(uuid, text, text, text, text) from public;
revoke all on function public.nominations_open() from public;
revoke all on function public._clean_nominee(text) from public;
revoke all on function public.is_admin() from public;
revoke all on function public.submit_nominations(uuid, text, text, text, text) from anon, authenticated;
revoke all on function public.nominations_open() from anon, authenticated;
revoke all on function public._clean_nominee(text) from anon, authenticated;
revoke all on function public.is_admin() from anon, authenticated;

grant execute on function public.submit_nominations(uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.nominations_open() to anon, authenticated;
grant execute on function public.is_admin() to authenticated;

-- ---------------------------------------------------------------------
-- 4. ADD AN ADMINISTRATOR
-- ---------------------------------------------------------------------
-- 1) Supabase → Authentication → Users → "Add user" → "Create new user"
--    (enter email + strong password, tick "Auto Confirm User").
-- 2) Then run (replace the email):
--
--   insert into public.admins (user_id, email)
--   select id, email from auth.users where email = 'organiser@example.com'
--   on conflict (user_id) do nothing;
--
-- To revoke: delete from public.admins where email = 'organiser@example.com';

-- ---------------------------------------------------------------------
-- 5. HANDY MAINTENANCE QUERIES (run manually when needed)
-- ---------------------------------------------------------------------
-- Close / open nominations:   update public.app_settings set nominations_open = false where id = 1;
-- Wipe ALL nominations:       truncate public.nominations, public.submission_log; delete from public.name_merges;
