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

-- 5. Share links: read-only snapshots you choose to share. Turning a link off deletes its row.
create table if not exists public.shares (
  id         text primary key check (length(id) >= 12),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('collection', 'set', 'want')),
  scope      text,
  title      text not null,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.shares enable row level security;
drop policy if exists "shares: owner manages" on public.shares;
create policy "shares: owner manages" on public.shares for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.shares to authenticated;
grant select on public.shares to service_role;
-- Friends can open one share by its link id, and nothing else: no table access for anon, just this lookup.
create or replace function public.get_share(share_id text) returns json
  language sql stable security definer set search_path = public as $$
  select json_build_object('kind', kind, 'title', title, 'data', data, 'updated_at', updated_at) from public.shares where id = share_id;
$$;
revoke all on function public.get_share(text) from public;
grant execute on function public.get_share(text) to anon, authenticated;

-- 6. Market prices for every card, every day, kept for 12 months. Written by the GitHub Action.
--    One row per set per day; data maps card number to its prices in AUD cents, e.g. {"58": {"n": 512, "r": 890}}
--    (n normal, h holo, r reverse holo, f 1st edition, w W promo). Packing a set into one row keeps a year to ~100 MB.
create table if not exists public.market_prices (
  set_id text not null,
  day    date not null,
  data   jsonb not null,
  primary key (set_id, day)
);
alter table public.market_prices enable row level security;
drop policy if exists "market prices: anyone can read" on public.market_prices;
create policy "market prices: anyone can read" on public.market_prices for select to anon, authenticated using (true);
grant select on public.market_prices to anon, authenticated;
grant select, insert, update, delete on public.market_prices to service_role;
-- One card's daily prices, so the app doesn't download a whole set's year to draw one chart.
create or replace function public.card_history(p_set text, p_card text)
  returns table (day date, p jsonb) language sql stable set search_path = public as $$
  select day, data -> p_card from public.market_prices where set_id = p_set and data ? p_card order by day;
$$;
grant execute on function public.card_history(text, text) to anon, authenticated;
