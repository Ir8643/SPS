-- Per-account unlock grants set by the game's owner. Players can read their own row
-- but never write it (no insert/update policies), so nobody can grant themselves guns.
create table public.account_unlocks (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  all_guns boolean not null default false
);

alter table public.account_unlocks enable row level security;

create policy "Players read their own unlocks" on public.account_unlocks
  for select using ((select auth.uid()) = user_id);

-- The owner's account gets every gun.
insert into public.account_unlocks (user_id, all_guns)
select id, true from public.profiles where username = 'Benz0'
on conflict (user_id) do update set all_guns = excluded.all_guns;
