-- Google rating for the website, read once a day.
create table if not exists public.cp_google (
  id boolean primary key default true check (id),
  api_key text, place_id text, rating numeric(2,1), count int, checked_at timestamptz, last_error text
);
insert into public.cp_google (id, rating, count, checked_at) values (true, 5.0, 18, now()) on conflict do nothing;
alter table public.cp_google enable row level security;
revoke all on public.cp_google from anon, authenticated;
grant all on public.cp_google to service_role;

create or replace function public.cp_google_daily() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://uvkkfkaqlhvmyacxwoey.supabase.co/functions/v1/crashpads-reviews',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', (select secret from public.cp_push_config where id)),
    body := '{"action":"check"}'::jsonb, timeout_milliseconds := 20000);
end $$;
revoke all on function public.cp_google_daily() from public, anon, authenticated;
select cron.schedule('crashpads-google-reviews', '20 13 * * *', 'select public.cp_google_daily()');
