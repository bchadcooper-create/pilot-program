-- Build 11 (Dec 1 2026): server-sent push notifications.
-- Rows land in push_outbox (from triggers or the app), fcf-push drains them
-- to APNs. A trigger pokes fcf-push on every insert so delivery is quick;
-- a 5-minute cron sweeps anything that was missed.
-- Applied via Supabase MCP apply_migration "push_outbox_build11".

create table if not exists push_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  crew boolean not null default true,      -- kudos and comments on my activities
  planner boolean not null default true,   -- weekly meal plan ready
  updated_at timestamptz not null default now()
);
alter table push_prefs enable row level security;
drop policy if exists "own push prefs" on push_prefs;
create policy "own push prefs" on push_prefs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists push_outbox (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,                  -- meal_plan_ready | crew_kudos | crew_comment | test | custom
  title text not null,
  body text not null,
  deep_link text,                      -- tab name the app opens (planner, crew, today ...)
  dedupe_key text,                     -- same key is dropped while a queued/sent row exists
  status text not null default 'queued',  -- queued | sent | failed | skipped
  attempts int not null default 0,
  last_error text,
  send_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists push_outbox_queued_idx on push_outbox (status, send_after) where status = 'queued';
create unique index if not exists push_outbox_dedupe_idx on push_outbox (user_id, dedupe_key) where dedupe_key is not null and status in ('queued','sent');
alter table push_outbox enable row level security;
-- No client policies: only service role reads or writes this table.

-- Enqueue helper. Respects push_prefs and drops duplicates quietly.
create or replace function enqueue_push(p_user uuid, p_kind text, p_title text, p_body text, p_deep_link text default null, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
declare pref record;
begin
  if p_user is null then return; end if;
  select * into pref from push_prefs where user_id = p_user;
  if found then
    if p_kind in ('crew_kudos','crew_comment') and not pref.crew then return; end if;
    if p_kind = 'meal_plan_ready' and not pref.planner then return; end if;
  end if;
  if not exists (select 1 from push_tokens where user_id = p_user and platform = 'apns') then return; end if;
  begin
    insert into push_outbox (user_id, kind, title, body, deep_link, dedupe_key)
    values (p_user, p_kind, left(p_title, 80), left(p_body, 200), p_deep_link, p_dedupe);
  exception when unique_violation then
    null;
  end;
end $$;
revoke all on function enqueue_push(uuid, text, text, text, text, text) from public;

-- 1. Weekly meal plan finished building.
create or replace function trg_meal_plan_ready() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'ready' and (old.status is distinct from 'ready') and coalesce((old.plan->>'building')::boolean, false) then
    perform enqueue_push(new.user_id, 'meal_plan_ready', 'Your week is planned',
      'Meals are set for the trip starting ' || to_char(new.week_start, 'Mon DD') || '. Open the planner to see day one.',
      'planner', 'meal_plan_ready:' || new.week_start::text);
  end if;
  return new;
end $$;
drop trigger if exists meal_plan_ready_push on meal_plans;
create trigger meal_plan_ready_push after update on meal_plans for each row execute function trg_meal_plan_ready();

-- 2. Kudos on one of my activities.
-- The body is deliberately plain description with no encouragement line in it.
-- Dec 1 2026: it used to end "Keep it rolling", and because the comment push
-- above puts the member's OWN words in this same body slot, a kudos read as
-- though the sender had written a message. Chad went hunting the Crew feed for
-- a comment that had never existed. Anything that could pass for a quoted
-- human line does not belong in this field.
create or replace function trg_crew_kudos_push() returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid; who text; what text;
begin
  select user_id, coalesce(title, 'your workout') into owner, what from crew_activities where id = new.activity_id;
  if owner is null or owner = new.user_id then return new; end if;
  select coalesce(callsign, 'A crew member') into who from crew_profiles where user_id = new.user_id;
  perform enqueue_push(owner, 'crew_kudos', who || ' gave you kudos', 'On your ' || what || ' post.', 'crew',
    'kudos:' || new.activity_id::text || ':' || date_trunc('hour', now())::text);
  return new;
end $$;
drop trigger if exists crew_kudos_push on crew_kudos;
create trigger crew_kudos_push after insert on crew_kudos for each row execute function trg_crew_kudos_push();

-- 3. Comment on one of my activities.
create or replace function trg_crew_comment_push() returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid; who text;
begin
  select user_id into owner from crew_activities where id = new.activity_id;
  if owner is null or owner = new.user_id then return new; end if;
  select coalesce(callsign, 'A crew member') into who from crew_profiles where user_id = new.user_id;
  perform enqueue_push(owner, 'crew_comment', who || ' commented', left(coalesce(new.body, ''), 120), 'crew', 'comment:' || new.id::text);
  return new;
end $$;
drop trigger if exists crew_comment_push on crew_comments;
create trigger crew_comment_push after insert on crew_comments for each row execute function trg_crew_comment_push();

-- 4. Poke the sender as soon as something is queued (pg_net, fire and forget).
create or replace function trg_push_outbox_poke() returns trigger language plpgsql security definer set search_path = public, net as $$
begin
  perform net.http_post(
    url := 'https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-push',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"action":"drain","limit":50}'::jsonb,
    timeout_milliseconds := 30000);
  return null;
exception when others then
  return null;
end $$;
drop trigger if exists push_outbox_poke on push_outbox;
create trigger push_outbox_poke after insert on push_outbox for each statement execute function trg_push_outbox_poke();

-- 5. Sweep every 5 minutes for anything the poke missed or that failed once.
select cron.unschedule('fcf-push-drain') where exists (select 1 from cron.job where jobname = 'fcf-push-drain');
select cron.schedule('fcf-push-drain', '*/5 * * * *',
  $cron$select net.http_post(url:='https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-push', headers:='{"Content-Type":"application/json"}'::jsonb, body:='{"action":"drain","limit":50}'::jsonb, timeout_milliseconds:=60000)$cron$);
