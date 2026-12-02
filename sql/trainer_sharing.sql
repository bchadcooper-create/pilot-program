-- APPLIED Dec 1 2026 as migration trainer_sharing_controls.
--
-- What a client lets their trainer see, beyond the sessions the trainer ran
-- themselves. Chad wants a trainer able to review diet and counsel on it; the
-- client decides whether that happens.
--
-- Defaults are the argument, not the checkboxes. A trainer cannot program for
-- someone whose training they cannot see, so workouts and body measurements
-- start on. Food and sleep are the intimate ones and start OFF, so a client
-- has to deliberately say yes rather than discover later that their trainer
-- has been reading their dinners. The trainer can ask them to turn it on, and
-- that conversation is healthier than a default nobody noticed.
--
-- Workouts are not a flag: they are the service, and the invitation card says
-- so in plain words before the client accepts.

alter table public.trainer_clients
  add column if not exists share_body  boolean not null default true,
  add column if not exists share_food  boolean not null default false,
  add column if not exists share_sleep boolean not null default false;

comment on column public.trainer_clients.share_food is
'Off by default on purpose. See the note at the top of this file.';

-- No new policy needed: trainer_clients_client_approves already lets the
-- client update their own link row, which is exactly who should own these.

-- Each reader checks the link AND the specific flag. A trainer with an active
-- link but share_food off gets nothing, not an error, so the trainer UI can
-- simply show the section as not shared.

-- Columns are listed explicitly, never to_jsonb(row). weight_log carries
-- systolic_bp, diastolic_bp and fasting_glucose, the figures the FAA medical
-- section reads. A whole-row cast would have handed a client's blood pressure
-- to their trainer under a toggle that defaults ON, and would leak any
-- sensitive column added in future.
create or replace function public.trainer_client_food(p_client uuid, p_days int default 14)
returns table (logged_at timestamptz, meal_type text, meal_data jsonb)
language sql stable security definer set search_path to 'public' as $$
  select ml.logged_at, ml.meal_type, ml.meal_data
  from meal_logs ml
  where ml.user_id = p_client
    and exists (select 1 from trainer_clients tc
                 where tc.trainer_id = auth.uid() and tc.client_id = p_client
                   and tc.status = 'active' and tc.share_food)
    and ml.logged_at > now() - make_interval(days => greatest(coalesce(p_days,14),1))
  order by ml.logged_at desc;
$$;

create or replace function public.trainer_client_body(p_client uuid, p_days int default 180)
returns table (logged_at timestamptz, weight_lb numeric, waist_in numeric)
language sql stable security definer set search_path to 'public' as $$
  select wl.logged_at, wl.weight_lb, wl.waist_in
  from weight_log wl
  where wl.user_id = p_client
    and exists (select 1 from trainer_clients tc
                 where tc.trainer_id = auth.uid() and tc.client_id = p_client
                   and tc.status = 'active' and tc.share_body)
    and wl.logged_at > now() - make_interval(days => greatest(coalesce(p_days,180),1))
  order by wl.logged_at desc;
$$;

create or replace function public.trainer_client_sleep(p_client uuid, p_days int default 30)
returns table (day date, sleep_hours numeric, readiness int)
language sql stable security definer set search_path to 'public' as $$
  select di.date, di.sleep_hours, di.readiness
  from daily_inputs di
  where di.user_id = p_client
    and exists (select 1 from trainer_clients tc
                 where tc.trainer_id = auth.uid() and tc.client_id = p_client
                   and tc.status = 'active' and tc.share_sleep)
    and di.date > (current_date - greatest(coalesce(p_days,30),1))
  order by di.date desc;
$$;

grant execute on function public.trainer_client_food(uuid, int)  to authenticated;
grant execute on function public.trainer_client_body(uuid, int)  to authenticated;
grant execute on function public.trainer_client_sleep(uuid, int) to authenticated;

-- NOT shareable, deliberately absent and never to be added: the FAA medical
-- section. It is local to the device by design and must stay out of every
-- trainer surface, not merely default to off.
