-- Kalshi demo dashboard schema (apply in Supabase SQL editor / migration). RLS on, no public writes.
create table if not exists markets(ticker text primary key, event_ticker text, topic text, title text, status text, result text, last_price numeric, volume_24h numeric, updated_at timestamptz default now());
create table if not exists price_ticks(id bigint generated always as identity primary key, ticker text references markets(ticker), price numeric not null, ts timestamptz default now());
create table if not exists alerts(id bigint generated always as identity primary key, ticker text, delta numeric, direction text, model_pick boolean default false, cause_url text, ts timestamptz default now());
create table if not exists sim_trades(id bigint generated always as identity primary key, ticker text, strategy text, side text, entry numeric, exit numeric, qty int, pnl numeric, category text, status text default 'open', opened_at timestamptz default now(), closed_at timestamptz);
create table if not exists resolutions(ticker text primary key, result text check(result in ('yes','no')), settled_at timestamptz);
alter table markets enable row level security; alter table price_ticks enable row level security;
alter table alerts enable row level security; alter table sim_trades enable row level security; alter table resolutions enable row level security;
