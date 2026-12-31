-- Daily limit on AI requests per person, so testers can't run up the Claude bill.
-- Every edge function that calls Claude first calls use_ai_request(), which
-- counts the request and says whether the person is still under today's limit.
-- To change the limit, edit `daily_limit` below and run this file again.

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  requests integer not null default 0,
  primary key (user_id, day)
);

-- Row-level security on with no policies: the app can't read or change it
-- directly. Only use_ai_request() below (security definer) writes to it.
alter table public.ai_usage enable row level security;

create or replace function public.use_ai_request()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  daily_limit constant integer := 40;
  used integer;
begin
  if auth.uid() is null then
    return false;
  end if;

  insert into public.ai_usage as u (user_id, day, requests)
  values (auth.uid(), (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set requests = u.requests + 1
  returning u.requests into used;

  return used <= daily_limit;
end;
$$;

revoke all on function public.use_ai_request() from public, anon;
grant execute on function public.use_ai_request() to authenticated;
