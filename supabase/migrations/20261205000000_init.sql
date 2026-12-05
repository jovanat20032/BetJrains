-- BetJrains initial schema (PROJECT_CONTEXT.md §9 + osoba-4-backend.md tasks 2–3).
-- Writes happen ONLY through Edge Functions (service role). anon may only call the read RPCs below.

create extension if not exists pgcrypto;

-- Current track version (single row). Edge Functions read track.json; this row lets SQL filter by it.
-- Bump together with shared/track.json: update app_config set track_version = <n>;
create table public.app_config (
  id            boolean primary key default true check (id),
  track_version int not null default 0
);
insert into public.app_config (id, track_version) values (true, 0) on conflict do nothing;

create table public.players (
  id         uuid primary key,                      -- generated on the phone, kept in localStorage
  nickname   text not null check (char_length(nickname) between 2 and 16),
  agent      text not null check (agent in ('claude-code','chatgpt','copilot','gemini','junie')),
  hidden     boolean not null default false,        -- admin: hide a player (abusive nickname) from the board
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.run_tickets (
  ticket     uuid primary key default gen_random_uuid(),
  player_id  uuid not null references public.players(id) on delete cascade,
  agent      text not null check (agent in ('claude-code','chatgpt','copilot','gemini','junie')), -- fixed at start-run
  issued_at  timestamptz not null default now(),
  used       boolean not null default false,
  used_at    timestamptz
);
create index run_tickets_player_idx on public.run_tickets (player_id, issued_at desc);

create table public.runs (
  id             uuid primary key default gen_random_uuid(),
  ticket         uuid unique references public.run_tickets(ticket) on delete set null, -- idempotent submit
  player_id      uuid not null references public.players(id) on delete cascade,
  agent          text not null check (agent in ('claude-code','chatgpt','copilot','gemini','junie')),
  theme_id       text not null,
  track_version  int  not null,
  time_ms        int  not null,
  coins          int  not null,
  score_ms       int  not null,
  ghost          jsonb not null,
  valid          boolean not null default true,
  invalid_reason text,
  created_at     timestamptz not null default now()
);
create index runs_leaderboard_idx on public.runs (track_version, score_ms) where valid;
create index runs_player_idx on public.runs (player_id, track_version) where valid;

-- ---------------------------------------------------------------- RLS
alter table public.app_config  enable row level security;
alter table public.players     enable row level security;
alter table public.run_tickets enable row level security;
alter table public.runs        enable row level security;
-- No policies for anon/authenticated => no direct reads or writes. service_role bypasses RLS.
revoke all on public.app_config, public.players, public.run_tickets, public.runs from anon, authenticated;

-- ---------------------------------------------------------------- Leaderboard (never returns ghost)
-- Best valid run per (visible) player for the current track_version.
-- score_ms ASC, created_at ASC (earlier wins ties).
create or replace function public.get_leaderboard(p_limit int default 10)
returns table (
  rank       bigint,
  run_id     uuid,
  player_id  uuid,
  nickname   text,
  agent      text,
  time_ms    int,
  coins      int,
  score_ms   int,
  created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  with v as (select track_version from app_config where id),
  best as (
    select distinct on (r.player_id)
      r.id, r.player_id, r.agent, r.time_ms, r.coins, r.score_ms, r.created_at
    from runs r, v
    where r.valid and r.track_version = v.track_version
    order by r.player_id, r.score_ms asc, r.created_at asc
  )
  select
    row_number() over (order by b.score_ms asc, b.created_at asc) as rank,
    b.id, b.player_id, p.nickname, b.agent, b.time_ms, b.coins, b.score_ms, b.created_at
  from best b
  join players p on p.id = b.player_id and not p.hidden
  order by b.score_ms asc, b.created_at asc
  limit greatest(1, least(coalesce(p_limit, 10), 1000));
$$;

-- One ghost by run id (for /screen idle replay of #1). Only valid runs of the current track.
create or replace function public.get_run_ghost(p_run_id uuid)
returns table (
  run_id   uuid,
  nickname text,
  agent    text,
  time_ms  int,
  coins    int,
  score_ms int,
  samples  jsonb
)
language sql stable security definer set search_path = public as $$
  select r.id, p.nickname, r.agent, r.time_ms, r.coins, r.score_ms, r.ghost
  from runs r
  join players p on p.id = r.player_id
  where r.id = p_run_id
    and r.valid
    and not p.hidden
    and r.track_version = (select track_version from app_config where id);
$$;

revoke all on function public.get_leaderboard(int), public.get_run_ghost(uuid) from public;
grant execute on function public.get_leaderboard(int), public.get_run_ghost(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- Atomic ticket claim (used by submit-run)
-- Marks the ticket used and returns it; returns nothing if missing / wrong player / already used.
create or replace function public.claim_ticket(p_ticket uuid, p_player_id uuid)
returns table (ticket uuid, agent text, issued_at timestamptz)
language sql volatile security definer set search_path = public as $$
  update run_tickets t
     set used = true, used_at = now()
   where t.ticket = p_ticket and t.player_id = p_player_id and not t.used
  returning t.ticket, t.agent, t.issued_at;
$$;
revoke all on function public.claim_ticket(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_ticket(uuid, uuid) to service_role;

-- ---------------------------------------------------------------- Realtime
-- Postgres Changes on runs is a secondary leaderboard trigger (primary: broadcast from submit-run).
alter publication supabase_realtime add table public.runs;
