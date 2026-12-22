-- Dec 22 2026 security pass. Applied as migration lockdown_2026_12_22.
-- 1. enqueue_push was callable with the public key: anyone could send any
--    text to any member's phone. push_outbox.sql revoked it from PUBLIC only,
--    and Supabase grants anon and authenticated by name.
revoke execute on function public.enqueue_push(uuid,text,text,text,text,text) from public, anon, authenticated;
-- 2. Trigger functions are never called directly. Triggers still fire.
revoke execute on function public.trg_crew_comment_push(), public.trg_crew_kudos_push(), public.trg_meal_plan_ready(),
  public.trg_push_outbox_poke(), public.trg_trainer_invite_push(), public.crew_profiles_protect_founding(),
  public.subscriptions_grant_founding() from public, anon, authenticated;
-- 3. Trainer Mode calls are for signed-in members only.
revoke execute on function public.client_respond_invite(uuid,boolean), public.my_trainer_invites(), public.my_trainers(),
  public.trainer_client_body(uuid,integer), public.trainer_client_food(uuid,integer), public.trainer_client_history(uuid,integer),
  public.trainer_client_sleep(uuid,integer), public.trainer_invite_client(text), public.trainer_roster(),
  public.trainer_save_session(uuid,text,jsonb,text) from public, anon;
grant execute on function public.client_respond_invite(uuid,boolean), public.my_trainer_invites(), public.my_trainers(),
  public.trainer_client_body(uuid,integer), public.trainer_client_food(uuid,integer), public.trainer_client_history(uuid,integer),
  public.trainer_client_sleep(uuid,integer), public.trainer_invite_client(text), public.trainer_roster(),
  public.trainer_save_session(uuid,text,jsonb,text) to authenticated;
-- 4. A trainer could insert an already-approved link to any member and read
--    their workouts and weight. An invitation is always pending.
alter policy trainer_clients_invite on public.trainer_clients with check (
  (select auth.uid()) = trainer_id and status = 'pending' and approved_at is null
  and not share_food and not share_sleep
  and exists (select 1 from public.trainers t where t.user_id = (select auth.uid()) and t.enabled));
-- 5. Only the team account's own job writes team posts.
alter policy crew_activities_ins on public.crew_activities with check ((select auth.uid()) = user_id and kind <> 'team');
alter policy crew_activities_upd on public.crew_activities with check ((select auth.uid()) = user_id and kind <> 'team');
-- 6. A meal plan cannot be handed to another member.
alter policy "users can update own meal plans" on public.meal_plans using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
-- 7. Fixed search paths, and the missing indexes.
alter function public.trainer_media_expiry(text) set search_path = '';
alter function public.trainer_media_set_expiry() set search_path = '';
create index if not exists app_diag_user_idx on public.app_diag(user_id);
create index if not exists crew_photos_user_idx on public.crew_photos(user_id);
create index if not exists crew_routes_user_idx on public.crew_routes(user_id);
create index if not exists trainer_clients_client_idx on public.trainer_clients(client_id);
create index if not exists trainer_photos_trainer_idx on public.trainer_photos(trainer_id);
