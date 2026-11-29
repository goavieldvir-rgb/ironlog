-- Lets the owner exempt ONE trainer account (the app reviewer's) from the
-- two-step requirement for coach powers.
--
-- profiles.mfa_exempt can only be changed from the SQL Editor / a migration
-- (the app's public API can never set it, not even the owner's session).
-- The exemption only ever applies to a non-owner coach who is not frozen or
-- removed; the owner keeps the two-step requirement.

alter table public.profiles add column if not exists mfa_exempt boolean not null default false;

create or replace function public.protect_mfa_exempt() returns trigger
  language plpgsql security definer set search_path to ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.mfa_exempt := false;
  elsif new.mfa_exempt is distinct from old.mfa_exempt then
    raise exception 'COACH_FIELDS_PROTECTED';
  end if;
  return new;
end;
$$;
alter function public.protect_mfa_exempt() owner to postgres;
revoke all on function public.protect_mfa_exempt() from public, anon, authenticated;

drop trigger if exists protect_mfa_exempt_trg on public.profiles;
create trigger protect_mfa_exempt_trg before insert or update on public.profiles
  for each row execute function public.protect_mfa_exempt();

create or replace function public.can_coach(target uuid) returns boolean
  language sql stable security definer set search_path to ''
as $$
  select exists (
    select 1 from public.profiles me
    join public.profiles t on t.id = target
    where me.id = auth.uid() and me.removed_at is null
      and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
           or (me.mfa_exempt and me.is_coach and not me.is_admin))
      and (me.is_admin or (me.is_coach and not me.coach_frozen))
      and (
        (me.is_admin and t.id = me.id)
        or (t.id <> me.id and not t.is_admin and not t.is_coach
            and (t.coach_id = me.id or (me.is_admin and t.coach_id is null)))
      )
  );
$$;

create or replace function public.is_coach() returns boolean
  language sql stable security definer set search_path to ''
as $$
  select coalesce((
    select case
      when is_admin then coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      else is_coach and not coach_frozen and removed_at is null
           and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2' or mfa_exempt)
    end
    from public.profiles where id = auth.uid()
  ), false);
$$;

-- The reviewer account: "Review Tester". A trainer of the owner's, exempt
-- from two-step, with a small trainee limit the owner can change in the app.
update public.profiles
   set is_coach = true, coach_id = null, mfa_exempt = true, coach_trainee_limit = 3
 where id = '21bc12c1-8b60-469b-baa0-7d3f7f60f878'
   and email = 'ironlog-review-20260923@example.com'
   and not is_admin;
