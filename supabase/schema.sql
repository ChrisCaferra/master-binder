-- Master Binder: cloud tables. Paste into Supabase → SQL Editor → New query → Run.
-- Safe to run more than once.

-- 1. Your collection: one row per signed-in user, the whole collection as JSON.
create table if not exists public.collections (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.collections enable row level security;
drop policy if exists "collections: owner reads"   on public.collections;
drop policy if exists "collections: owner inserts" on public.collections;
drop policy if exists "collections: owner updates" on public.collections;
drop policy if exists "collections: owner deletes" on public.collections;
create policy "collections: owner reads"   on public.collections for select to authenticated using (auth.uid() = user_id);
create policy "collections: owner inserts" on public.collections for insert to authenticated with check (auth.uid() = user_id);
create policy "collections: owner updates" on public.collections for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "collections: owner deletes" on public.collections for delete to authenticated using (auth.uid() = user_id);

-- 2. Daily prices, written by the GitHub Action (service role), read by the app.
create table if not exists public.prices (
  card_id text    not null,
  variant text    not null,
  day     date    not null,
  aud     numeric not null,
  usd     numeric,
  eur     numeric,
  source  text    not null,
  primary key (card_id, variant, day)
);
alter table public.prices enable row level security;
drop policy if exists "prices: signed-in users read" on public.prices;
create policy "prices: signed-in users read" on public.prices for select to authenticated using (true);
-- no insert/update policies: only the service role key (GitHub Action) can write

-- 3. Daily collection value per user, written by the GitHub Action.
create table if not exists public.value_history (
  user_id uuid    not null references auth.users (id) on delete cascade,
  day     date    not null,
  aud     numeric not null,
  cards   integer not null default 0,
  primary key (user_id, day)
);
alter table public.value_history enable row level security;
drop policy if exists "value_history: owner reads" on public.value_history;
create policy "value_history: owner reads" on public.value_history for select to authenticated using (auth.uid() = user_id);

-- 4. Table grants. Newer Supabase projects don't grant new tables to the API roles automatically.
--    RLS above still limits signed-in users to their own rows; anon gets nothing.
grant select, insert, update, delete on public.collections   to authenticated;
grant select                         on public.prices        to authenticated;
grant select                         on public.value_history to authenticated;
grant select, insert, update, delete on public.collections, public.prices, public.value_history to service_role;
