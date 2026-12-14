-- A coach can add progress photos for their own trainee, but only while that
-- trainee has progress photos switched on (the trainee's own consent), has
-- accepted the training terms, and never signed up as under 18: the same
-- three conditions photos_allowed() applies to the trainee themself.
-- Switching photos on stays something only the trainee can do.
--
-- The existing restrictive rules still apply on top of these: two-step
-- verification when enabled, and removed people cannot add.

create or replace function public.can_add_photos_for(target uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select public.can_coach(target)
  and coalesce((
    select c.variant = 'granted' from public.consents c
    where c.user_id = target and c.doc_key = 'progress-photos'
    order by c.accepted_at desc limit 1
  ), false)
  and exists (
    select 1 from public.consents c where c.user_id = target and c.doc_key = 'training-terms'
  )
  and not exists (
    select 1 from public.consents c
    where c.user_id = target and c.doc_key = 'training-terms' and c.variant = 'minor'
  );
$$;

-- Same check for a storage path: the first folder is the trainee's id
-- (lowercase only, the way ids are written in photo paths).
create or replace function public.can_add_photos_for_folder(folder text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select case
    when folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.can_add_photos_for(folder::uuid)
    else false
  end;
$$;

revoke all on function public.can_add_photos_for(uuid) from public, anon;
revoke all on function public.can_add_photos_for_folder(text) from public, anon;
grant execute on function public.can_add_photos_for(uuid) to authenticated;
grant execute on function public.can_add_photos_for_folder(text) to authenticated;

drop policy if exists "coach adds trainee photos when allowed" on public.progress_photos;
create policy "coach adds trainee photos when allowed" on public.progress_photos
  as permissive for insert to authenticated
  with check (public.can_add_photos_for(user_id));

drop policy if exists "progress photos: coach adds for trainee when allowed" on storage.objects;
create policy "progress photos: coach adds for trainee when allowed" on storage.objects
  as permissive for insert to authenticated
  with check (
    bucket_id = 'progress-photos'
    and public.can_add_photos_for_folder((storage.foldername(name))[1])
  );
