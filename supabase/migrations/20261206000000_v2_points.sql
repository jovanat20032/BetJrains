-- v2 gameplay (DEC-011): ranking by points (higher is better) and crashed runs.
-- Old runs were scored by corrected time and are not comparable, so they are removed (agreed by osoba 4).
-- Players are kept.

delete from public.runs;
delete from public.run_tickets;

alter table public.runs add column points  int     not null default 0;
alter table public.runs add column crashed boolean not null default false;

drop index if exists public.runs_leaderboard_idx;
create index runs_leaderboard_idx on public.runs (track_version, points desc) where valid;

-- Return types change, so drop and recreate (grants are re-applied below).
drop function if exists public.get_leaderboard(int);
drop function if exists public.get_run_ghost(uuid);

-- Best valid run per (visible) player for the current track_version.
-- points DESC, created_at ASC (earlier wins ties). Never returns the ghost column.
create function public.get_leaderboard(p_limit int default 10)
returns table (
  rank       bigint,
  run_id     uuid,
  player_id  uuid,
  nickname   text,
  agent      text,
  time_ms    int,
  coins      int,
  score_ms   int,
  points     int,
  crashed    boolean,
  created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  with v as (select track_version from app_config where id),
  best as (
    select distinct on (r.player_id)
      r.id, r.player_id, r.agent, r.time_ms, r.coins, r.score_ms, r.points, r.crashed, r.created_at
    from runs r, v
    where r.valid and r.track_version = v.track_version
    order by r.player_id, r.points desc, r.created_at asc
  )
  select
    row_number() over (order by b.points desc, b.created_at asc) as rank,
    b.id, b.player_id, p.nickname, b.agent, b.time_ms, b.coins, b.score_ms, b.points, b.crashed, b.created_at
  from best b
  join players p on p.id = b.player_id and not p.hidden
  order by b.points desc, b.created_at asc
  limit greatest(1, least(coalesce(p_limit, 10), 1000));
$$;

-- One ghost by run id (for the race ghost and /screen idle replay of #1). Only valid runs of the current track.
create function public.get_run_ghost(p_run_id uuid)
returns table (
  run_id   uuid,
  nickname text,
  agent    text,
  time_ms  int,
  coins    int,
  score_ms int,
  points   int,
  crashed  boolean,
  samples  jsonb
)
language sql stable security definer set search_path = public as $$
  select r.id, p.nickname, r.agent, r.time_ms, r.coins, r.score_ms, r.points, r.crashed, r.ghost
  from runs r
  join players p on p.id = r.player_id
  where r.id = p_run_id
    and r.valid
    and not p.hidden
    and r.track_version = (select track_version from app_config where id);
$$;

revoke all on function public.get_leaderboard(int), public.get_run_ghost(uuid) from public;
grant execute on function public.get_leaderboard(int), public.get_run_ghost(uuid) to anon, authenticated, service_role;
