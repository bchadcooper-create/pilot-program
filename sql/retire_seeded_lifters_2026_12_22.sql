-- Dec 22 2026. Chad: shut down the fake leaderboard lifters and hide them.
-- 10 made-up members (seed_batches) plus the QA account were 11 of 17 people
-- on the boards. Nothing is deleted. To undo: set the job active again and
-- set the three policies back to using (true).
select cron.alter_job(jobid, active := false) from cron.job where jobname = 'fcf-seed-users-batch-check';
create or replace function public.is_house_account(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = p_user and lower(coalesce(u.email,'')) like '%@flightcrew.fit') $$;
revoke execute on function public.is_house_account(uuid) from public, anon;
grant execute on function public.is_house_account(uuid) to authenticated;
alter policy "anyone can read boards" on public.leaderboard_entries using (user_id = (select auth.uid()) or not public.is_house_account(user_id));
alter policy "anyone can read run log" on public.running_log using (user_id = (select auth.uid()) or not public.is_house_account(user_id));
alter policy "anyone can read run pr board" on public.running_pr_entries using (user_id = (select auth.uid()) or not public.is_house_account(user_id));
