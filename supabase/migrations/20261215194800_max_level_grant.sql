-- Owner grant: max level. The client lifts the local career to level 99 when this is set.
alter table public.account_unlocks add column max_level boolean not null default false;

insert into public.account_unlocks (user_id, all_guns, max_level)
select id, true, true from public.profiles where username = 'Benz0'
on conflict (user_id) do update set all_guns = true, max_level = true;

-- Server-side profile level (shown on the menu and the leaderboard): 1 + xp / 1000, so 98000 XP is level 99.
update public.profiles
   set xp = greatest(xp, 98000),
       level = greatest(level, 99)
 where username = 'Benz0';
