-- Persist each run's visual plane selection and carry it through ghost playback.
alter table public.run_tickets
  add column plane_id text not null default 'claude-plane'
    check (plane_id in ('claude-plane', 'chatgpt-spitfire', 'copilot-concord', 'gemini-plane', 'junie-ufo'));

alter table public.runs
  add column plane_id text
    check (plane_id in ('claude-plane', 'chatgpt-spitfire', 'copilot-concord', 'gemini-plane', 'junie-ufo'));

drop function if exists public.get_run_ghost(uuid);
create function public.get_run_ghost(p_run_id uuid)
returns table (
  run_id   uuid,
  nickname text,
  agent    text,
  plane_id text,
  time_ms  int,
  coins    int,
  score_ms int,
  points   int,
  crashed  boolean,
  samples  jsonb
)
language sql stable security definer set search_path = public as $$
  select r.id, p.nickname, r.agent, r.plane_id, r.time_ms, r.coins, r.score_ms, r.points, r.crashed, r.ghost
  from runs r
  join players p on p.id = r.player_id
  where r.id = p_run_id
    and r.valid
    and not p.hidden
    and r.track_version = (select track_version from app_config where id);
$$;

revoke all on function public.get_run_ghost(uuid) from public;
grant execute on function public.get_run_ghost(uuid) to anon, authenticated, service_role;

drop function if exists public.claim_ticket(uuid, uuid);
create function public.claim_ticket(p_ticket uuid, p_player_id uuid)
returns table (ticket uuid, agent text, plane_id text, issued_at timestamptz)
language sql volatile security definer set search_path = public as $$
  update run_tickets t
     set used = true, used_at = now()
   where t.ticket = p_ticket and t.player_id = p_player_id and not t.used
  returning t.ticket, t.agent, t.plane_id, t.issued_at;
$$;

revoke all on function public.claim_ticket(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_ticket(uuid, uuid) to service_role;