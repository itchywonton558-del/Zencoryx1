-- Zencoryx1 Kalshi demo persistence schema.
-- Apply only to a dedicated Supabase project. RLS is enabled; server uses service role.
-- Source: https://supabase.com/docs/guides/database/postgres/row-level-security
create extension if not exists pgcrypto;

create table if not exists public.market_ticks (
  id uuid primary key default gen_random_uuid(),
  ticker text not null,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  yes_price numeric(6,4) not null check (yes_price between 0 and 1),
  volume bigint,
  captured_at timestamptz not null default now(),
  data_tier text not null check (data_tier in ('live','simulated'))
);
create index if not exists market_ticks_ticker_time on public.market_ticks (ticker, captured_at desc);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  ticker text not null,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  from_price numeric(6,4) not null,
  to_price numeric(6,4) not null,
  delta numeric(6,4) not null,
  model_prob numeric(6,4),
  edge numeric(6,4),
  roi numeric(9,4),
  high_roi boolean not null default false,
  catalyst_urls jsonb not null default '[]'::jsonb,
  occurred_at timestamptz not null default now(),
  data_tier text not null check (data_tier in ('live','simulated'))
);
create index if not exists alerts_time on public.alerts (occurred_at desc);

create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  external_order_id text,
  ticker text not null,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  strategy text not null,
  side text not null check (side in ('yes','no')),
  contracts integer not null check (contracts > 0),
  price numeric(6,4) not null check (price between 0 and 1),
  cost numeric(12,2),
  status text not null check (status in ('open','settled','cancelled')),
  result text check (result in ('yes','no')),
  pnl numeric(12,2),
  opened_at timestamptz not null default now(),
  settled_at timestamptz,
  data_tier text not null check (data_tier in ('live','simulated'))
);
create index if not exists trades_topic_strategy on public.trades (topic, strategy, opened_at desc);

create table if not exists public.resolutions (
  ticker text primary key,
  topic text not null check (topic in ('gas','elections','culture','crypto','golf')),
  result text not null check (result in ('yes','no')),
  resolved_at timestamptz not null,
  source_url text,
  verified boolean not null default false,
  data_tier text not null check (data_tier in ('live','simulated'))
);

alter table public.market_ticks enable row level security;
alter table public.alerts enable row level security;
alter table public.trades enable row level security;
alter table public.resolutions enable row level security;
-- No anon policies: use trusted backend with service-role key. Never expose service key to browser.
