-- Spotter: progress tracking
-- Goal weight, a log of weigh-ins, and faster meal lookups for diet trends.
-- Safe to run more than once.

alter table public.profiles
  add column if not exists goal_weight_kg numeric(5, 1) check (goal_weight_kg between 30 and 300);

create table if not exists public.weight_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  weight_kg numeric(5, 1) not null check (weight_kg between 30 and 300),
  logged_on date not null default current_date,
  created_at timestamptz not null default now(),
  unique (user_id, logged_on)
);

create index if not exists weight_logs_user_logged_idx
  on public.weight_logs (user_id, logged_on desc);

alter table public.weight_logs enable row level security;
drop policy if exists "own rows" on public.weight_logs;
create policy "own rows" on public.weight_logs
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create index if not exists meal_logs_user_eaten_idx
  on public.meal_logs (user_id, eaten_at desc);
