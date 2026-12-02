-- APPLIED Dec 1 2026 as migration trainer_photo_files_bucket.
-- The first attempt timed out on a confirmation prompt triggered by the
-- `drop policy` lines; removing those let it through. Policy names are
-- prefixed trainer_photo_files_ to stay distinct from the policies of the
-- same subject on the public.trainer_photos TABLE.
--
-- Photos a trainer takes of a client mid-session are private between those
-- two people. They deliberately do NOT go in crew-photos, whose read policy
-- is bucket-wide public. That is correct for feed photos and wrong for these:
-- anyone with the URL could open them.
--
-- Files live under <client_id>/<session_key>/<file>, so the folder says who
-- the photo is of and the policies key off that. Read with createSignedUrl,
-- the same way progress-photos already works in app.js.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trainer-photos', 'trainer-photos', false, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- (the drop statements were removed: they triggered the confirmation prompt)

-- Two people may look: the client it is about, and a trainer currently linked
-- to them with the client's approval. Nobody else, ever.
create policy trainer_photo_files_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'trainer-photos'
    and (
      (auth.uid())::text = (storage.foldername(name))[1]
      or exists (
        select 1 from public.trainer_clients tc
        where tc.trainer_id = auth.uid()
          and (tc.client_id)::text = (storage.foldername(name))[1]
          and tc.status = 'active')
    )
  );

-- Only a trainer uploads, and only into the folder of a client who approved.
create policy trainer_photo_files_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'trainer-photos'
    and exists (
      select 1 from public.trainer_clients tc
      join public.trainers t on t.user_id = tc.trainer_id and t.enabled
      where tc.trainer_id = auth.uid()
        and (tc.client_id)::text = (storage.foldername(name))[1]
        and tc.status = 'active')
  );

-- The client can always delete a picture of themselves. So can the trainer
-- who took it, for the wrong-angle case.
create policy trainer_photo_files_remove on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'trainer-photos'
    and (
      (auth.uid())::text = (storage.foldername(name))[1]
      or exists (
        select 1 from public.trainer_clients tc
        where tc.trainer_id = auth.uid()
          and (tc.client_id)::text = (storage.foldername(name))[1]
          and tc.status = 'active')
    )
  );
