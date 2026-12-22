-- No alerts from 8:30 PM to 7 AM Arizona time. New applications in that window
-- are not sent by the edge function; the first run at 7 AM picks them up here.
create or replace function public.cp_push_quiet(p_at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select (p_at at time zone 'America/Phoenix')::time < time '07:00' or (p_at at time zone 'America/Phoenix')::time >= time '20:30'
$$;
revoke all on function public.cp_push_quiet(timestamptz) from public, anon, authenticated;

create or replace function public.cp_push_remind() returns void
language plpgsql security definer set search_path = '' as $$
declare ids uuid[];
begin
  if public.cp_push_quiet(now()) then return; end if;
  with due as (
    update public.cp_leads set reminders = reminders + 1, reminded_at = now()
    where status = 'New' and received_at > now() - interval '4 days' and reminders < 6
      and ((reminders = 0 and (received_at < now() - interval '1 hour' or public.cp_push_quiet(received_at)))
        or (reminders > 0 and reminded_at < now() - interval '3 hours'))
    returning id)
  select array_agg(id) into ids from due;
  if ids is not null then
    perform public.cp_push_call(jsonb_build_object('action', 'remind', 'lead_ids', to_jsonb(ids)));
  end if;
end $$;
revoke all on function public.cp_push_remind() from public, anon, authenticated;
