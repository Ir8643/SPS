-- Called by the game server (service role) after each match.
-- Level curve: every 1000 XP is a level.
create or replace function public.award_xp(p_user uuid, p_xp int)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
     set xp = xp + greatest(p_xp, 0),
         level = 1 + (xp + greatest(p_xp, 0)) / 1000
   where id = p_user;
$$;

revoke all on function public.award_xp(uuid, int) from public, anon, authenticated;
grant execute on function public.award_xp(uuid, int) to service_role;

-- Leaderboard of signed-in players across all matches.
create or replace view public.leaderboard
with (security_invoker = true) as
select p.id, p.username, p.level, p.xp,
       coalesce(sum(mp.kills), 0)::int as kills,
       coalesce(sum(mp.deaths), 0)::int as deaths,
       count(mp.match_id)::int as matches
  from public.profiles p
  left join public.match_players mp on mp.player_id = p.id
 group by p.id;

grant select on public.leaderboard to anon, authenticated;
