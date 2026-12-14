-- Supabase SQL schema for Kachuful Scorekeeper.
-- Run this in your Supabase SQL Editor.

create table if not exists public.host_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.saved_players (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 24),
  normalized_name text generated always as (lower(trim(name))) stored,
  created_at timestamptz not null default now(),
  unique(host_id, normalized_name)
);

-- Automatically create a host profile on first OTP sign-in
create or replace function public.handle_new_host()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.host_profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_host();

alter table public.host_profiles enable row level security;
alter table public.saved_players enable row level security;

drop policy if exists "host reads own profile" on public.host_profiles;
create policy "host reads own profile"
  on public.host_profiles for select
  using (auth.uid() = id);

drop policy if exists "host manages own saved players" on public.saved_players;
create policy "host manages own saved players"
  on public.saved_players for all
  using (auth.uid() = host_id)
  with check (auth.uid() = host_id);

-- Intentionally NO permanent games, rounds, bids, or score-history tables:
-- Active games stay in temporary session/local state and are cleared on End Game.
