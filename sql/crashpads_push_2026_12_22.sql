-- Phone alerts for new crashpad applications.
create table if not exists public.cp_push_subs (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique, p256dh text not null, auth text not null,
  email text, device text, created_at timestamptz not null default now(),
  last_ok timestamptz, last_error text
);
create table if not exists public.cp_push_config (
  id boolean primary key default true check (id),
  vapid_public text, vapid_private text,
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into public.cp_push_config (id) values (true) on conflict do nothing;
alter table public.cp_push_subs enable row level security;
alter table public.cp_push_config enable row level security;
-- Server only: no policies, and no client grants at all.
revoke all on public.cp_push_subs, public.cp_push_config from anon, authenticated;
grant all on public.cp_push_subs, public.cp_push_config to service_role;

alter table public.cp_leads add column if not exists reminders int not null default 0;
alter table public.cp_leads add column if not exists reminded_at timestamptz;

create or replace function public.cp_push_call(p_body jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://uvkkfkaqlhvmyacxwoey.supabase.co/functions/v1/crashpads-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', (select secret from public.cp_push_config where id)),
    body := p_body);
exception when others then
  raise warning 'crashpads push: %', sqlerrm;  -- An alert problem must never lose an application.
end $$;
revoke all on function public.cp_push_call(jsonb) from public, anon, authenticated;

create or replace function public.cp_push_new_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'New' then
    perform public.cp_push_call(jsonb_build_object('action', 'lead', 'lead_id', new.id));
  end if;
  return new;
end $$;
revoke all on function public.cp_push_new_lead() from public, anon, authenticated;
drop trigger if exists cp_leads_push on public.cp_leads;
create trigger cp_leads_push after insert on public.cp_leads for each row execute function public.cp_push_new_lead();

-- Still "New" after an hour: nudge, then every 3 hours, 7 AM to 10 PM Arizona time, six at most.
create or replace function public.cp_push_remind() returns void
language plpgsql security definer set search_path = '' as $$
declare ids uuid[];
begin
  if extract(hour from now() at time zone 'America/Phoenix') not between 7 and 21 then return; end if;
  with due as (
    update public.cp_leads set reminders = reminders + 1, reminded_at = now()
    where status = 'New' and received_at > now() - interval '4 days' and reminders < 6
      and ((reminders = 0 and received_at < now() - interval '1 hour') or (reminders > 0 and reminded_at < now() - interval '3 hours'))
    returning id)
  select array_agg(id) into ids from due;
  if ids is not null then
    perform public.cp_push_call(jsonb_build_object('action', 'remind', 'lead_ids', to_jsonb(ids)));
  end if;
end $$;
revoke all on function public.cp_push_remind() from public, anon, authenticated;
select cron.schedule('crashpads-lead-reminders', '*/10 * * * *', 'select public.cp_push_remind()');
