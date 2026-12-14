-- Zencoryx Kalshi Demo schema. Apply in Supabase project zencoryx-kalshi-demo.
-- All market fields mirror the official Kalshi Trade API v2 Market object:
-- https://docs.kalshi.com/api-reference/market/get-markets

create table if not exists public.topics (
  slug text primary key,
  label text not null,
  description text not null default ''
);
insert into public.topics(slug,label,description) values
  ('gas-prices','Gas Prices','Markets classified by this project as about gasoline / diesel prices. Classification is heuristic (keywords) - see docs/sources.html.'),
  ('elections','Elections','Markets classified by this project as about elections and officeholders.'),
  ('culture','Culture','Movies, music, awards and entertainment markets.'),
  ('crypto','Crypto','Bitcoin, Ethereum and other crypto markets.'),
  ('golf','Golf','PGA / golf tournament markets.')
on conflict (slug) do nothing;

create table if not exists public.markets (
  ticker text primary key,
  event_ticker text,
  series_ticker text,
  title text,
  subtitle text,
  topic text references public.topics(slug),
  status text,
  result text,                       -- 'yes' | 'no' | null ; from Kalshi market.result
  yes_bid_dollars numeric,
  yes_ask_dollars numeric,
  no_bid_dollars  numeric,
  no_ask_dollars  numeric,
  last_price_dollars numeric,
  volume_fp numeric,
  volume_24h_fp numeric,
  open_interest_fp numeric,
  notional_value_dollars numeric,    -- used for "highest dollar amount" ranking
  close_time timestamptz,
  settlement_ts timestamptz,
  rules_primary text,
  settlement_sources jsonb not null default '[]',
  raw jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists public.price_ticks (
  id bigint generated always as identity primary key,
  ticker text not null references public.markets(ticker) on delete cascade,
  ts timestamptz not null default now(),
  price numeric not null,            -- mid or last_price_dollars
  yes_bid numeric, yes_ask numeric,
  source text not null check (source in ('live_demo','simulation','candlestick'))
);
create index if not exists price_ticks_ticker_ts_idx on public.price_ticks(ticker, ts desc);

create table if not exists public.alerts (
  id bigint generated always as identity primary key,
  ticker text references public.markets(ticker) on delete cascade,
  topic text,
  delta numeric not null,            -- signed change that triggered the alert
  from_price numeric, to_price numeric,
  is_high_roi boolean not null default false,  -- project ROI model, see docs
  roi_score numeric,
  context_links jsonb not null default '[]',   -- settlement sources / rules links
  ts timestamptz not null default now()
);

create table if not exists public.strategies (
  id text primary key,
  name text not null,
  description text not null default '',
  params jsonb not null default '{}',
  active boolean not null default true
);
insert into public.strategies(id,name,description,params) values
  ('momentum','Momentum follow','Buy YES after an up-swing >= $0.10, buy NO (sell YES) after a down-swing >= $0.10. Paper-trade first.','{"swing":0.10,"side":"follow"}'),
  ('fade','Fade the swing','Take the opposite side of a >= $0.10 swing, betting on mean reversion.','{"swing":0.10,"side":"fade"}'),
  ('longshot_value','Longshot value','Buy low-priced YES contracts (<= $0.15) on high-notional markets; small fixed size.','{"max_price":0.15,"side":"yes"}'),
  ('favorite_hold','Favorite hold','Buy YES >= $0.85 on high-liquidity markets and hold to resolution.','{"min_price":0.85,"side":"yes"}')
on conflict (id) do nothing;

create table if not exists public.trades (
  id bigint generated always as identity primary key,
  strategy_id text references public.strategies(id),
  ticker text not null,
  event_ticker text,
  topic text,
  mode text not null check (mode in ('paper','live_demo')),
  side text not null check (side in ('yes','no')),
  price numeric not null,            -- entry price in dollars
  count_fp numeric not null,         -- contracts
  status text not null default 'open' check (status in ('open','closed','resolved','rejected')),
  category text,                     -- project category: topic x strategy, filled by app
  client_order_id text,
  kalshi_order_id text,
  pnl_dollars numeric,
  resolution text,                   -- settled result yes/no when known
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create table if not exists public.portfolio_snapshots (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  source text not null,              -- 'kalshi_demo' | 'paper'
  balance_dollars numeric,
  portfolio_value_dollars numeric,
  note text
);

create view public.v_trade_performance as
  select coalesce(strategy_id,'unknown') as strategy_id,
         coalesce(topic,'unknown') as topic,
         mode, count(*) as trades,
         coalesce(sum(pnl_dollars),0) as realized_pnl,
         sum(count_fp * price) as capital_deployed
  from public.trades group by 1,2,3;

create view public.v_topic_notional as
  select topic, count(*) as markets,
         coalesce(sum(notional_value_dollars),0) as total_notional,
         coalesce(sum(volume_fp),0) as total_volume
  from public.markets where status='open' group by topic;

-- Row Level Security: public read for dashboard tables, writes via service role only.
alter table public.topics enable row level security;
alter table public.markets enable row level security;
alter table public.price_ticks enable row level security;
alter table public.alerts enable row level security;
alter table public.strategies enable row level security;
alter table public.trades enable row level security;
alter table public.portfolio_snapshots enable row level security;

drop policy if exists "public read" on public.topics;
drop policy if exists "public read" on public.markets;
drop policy if exists "public read" on public.price_ticks;
drop policy if exists "public read" on public.alerts;
drop policy if exists "public read" on public.strategies;
drop policy if exists "public read" on public.trades;
drop policy if exists "public read" on public.portfolio_snapshots;
create policy "public read" on public.topics for select using (true);
create policy "public read" on public.markets for select using (true);
create policy "public read" on public.price_ticks for select using (true);
create policy "public read" on public.alerts for select using (true);
create policy "public read" on public.strategies for select using (true);
create policy "public read" on public.trades for select using (true);
create policy "public read" on public.portfolio_snapshots for select using (true);
