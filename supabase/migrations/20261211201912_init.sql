-- Player profiles, one per Supabase Auth user.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (char_length(username) between 3 and 20),
  level int not null default 1,
  xp int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Profiles are public" on public.profiles
  for select using (true);

create policy "Players edit their own profile" on public.profiles
  for update using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "Players create their own profile" on public.profiles
  for insert with check ((select auth.uid()) = id);

-- Finished matches. Written only by the game server with the service role key.
create table public.matches (
  id uuid primary key default gen_random_uuid(),
  room_code text not null,
  mode text not null,
  map text not null,
  winner_team smallint,
  started_at timestamptz not null,
  ended_at timestamptz not null default now()
);

create table public.match_players (
  match_id uuid not null references public.matches (id) on delete cascade,
  player_id uuid references public.profiles (id) on delete set null,
  display_name text not null,
  team smallint not null check (team in (0, 1)),
  kills int not null default 0,
  deaths int not null default 0,
  score int not null default 0,
  primary key (match_id, display_name)
);

create index match_players_player_idx on public.match_players (player_id);

alter table public.matches enable row level security;
alter table public.match_players enable row level security;

-- Anyone can read results (leaderboards, match history). No insert/update
-- policies: only the service role, which bypasses RLS, can write.
create policy "Matches are public" on public.matches for select using (true);
create policy "Match players are public" on public.match_players for select using (true);
