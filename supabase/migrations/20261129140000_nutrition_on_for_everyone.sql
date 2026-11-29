-- Nutrition is no longer a beta: switched on for everyone, existing and new.
-- Coaches can still switch it off for one trainee (PersonDetail toggle).

alter table public.profiles alter column nutrition_enabled set default true;

update public.profiles set nutrition_enabled = true where nutrition_enabled is distinct from true;

-- Same function as before, except new sign-ups start with nutrition on.
CREATE OR REPLACE FUNCTION public.protect_admin_flag() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
begin
  -- Only requests that come through the app's public API (signed in or not)
  -- are checked. The SQL Editor and server-side jobs have no such role.
  if coalesce(auth.jwt() ->> 'role', '') not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.is_admin := false;
    new.nutrition_enabled := true;
    new.is_coach := false;
    new.coach_id := null;
    new.coach_frozen := false;
    new.coach_trainee_limit := null;
    new.removed_at := null;
    new.removed_by := null;
  elsif public.is_admin() then
    -- Nobody becomes owner (or stops being one) through the app; that stays
    -- a SQL Editor change, so the owner can't create a second owner by mistake.
    if new.is_admin is distinct from old.is_admin then
      raise exception 'ADMIN_FLAG_PROTECTED';
    end if;
    -- A coach is nobody's trainee.
    if new.is_coach then
      new.coach_id := null;
    end if;
    -- Limits go through set_coach_limit(), removal through set_removed().
    if new.coach_trainee_limit is distinct from old.coach_trainee_limit
       and coalesce(current_setting('ironlog.set_coach_limit', true), '') <> 'on' then
      raise exception 'COACH_FIELDS_PROTECTED';
    end if;
    if (new.removed_at is distinct from old.removed_at or new.removed_by is distinct from old.removed_by)
       and coalesce(current_setting('ironlog.set_removed', true), '') <> 'on' then
      raise exception 'COACH_FIELDS_PROTECTED';
    end if;
    -- Freezing goes through set_coach_frozen(), never a plain update.
    if new.coach_frozen is distinct from old.coach_frozen
       and coalesce(current_setting('ironlog.set_coach_frozen', true), '') <> 'on' then
      raise exception 'COACH_FIELDS_PROTECTED';
    end if;
    -- A trainee's coach must be the owner or an active (not frozen) coach.
    if new.coach_id is distinct from old.coach_id and new.coach_id is not null and not exists (
      select 1 from public.profiles c where c.id = new.coach_id and (c.is_admin or (c.is_coach and not c.coach_frozen))) then
      raise exception 'NOT_A_COACH';
    end if;
    -- A coach who is removed can't take trainees, nor one at his limit.
    if new.coach_id is distinct from old.coach_id and new.coach_id is not null then
      if exists (select 1 from public.profiles c where c.id = new.coach_id and c.removed_at is not null) then
        raise exception 'NOT_A_COACH';
      end if;
      if not public.coach_has_room(new.coach_id) then
        raise exception 'COACH_LIMIT_REACHED';
      end if;
    end if;
  else
    if new.is_admin is distinct from old.is_admin then
      raise exception 'ADMIN_FLAG_PROTECTED';
    end if;
    -- The one coach-field change a coach may make: return_to_owner() hands
    -- their own trainee back to the owner.
    if coalesce(current_setting('ironlog.return_to_owner', true), '') = 'on'
       and new.is_coach is not distinct from old.is_coach
       and old.coach_id = auth.uid()
       and new.coach_id = (select o.id from public.profiles o where o.is_admin order by o.created_at limit 1)
       and new.coach_frozen is not distinct from old.coach_frozen then
      null;
    elsif new.is_coach is distinct from old.is_coach or new.coach_id is distinct from old.coach_id
       or new.coach_frozen is distinct from old.coach_frozen then
      raise exception 'COACH_FIELDS_PROTECTED';
    end if;
    -- A coach may remove or restore his own trainee, only through set_removed().
    if new.coach_trainee_limit is distinct from old.coach_trainee_limit
       or ((new.removed_at is distinct from old.removed_at or new.removed_by is distinct from old.removed_by)
           and coalesce(current_setting('ironlog.set_removed', true), '') <> 'on') then
      raise exception 'COACH_FIELDS_PROTECTED';
    end if;
    if not public.can_coach(old.id) then
      if new.nutrition_enabled is distinct from old.nutrition_enabled then
        raise exception 'NUTRITION_FLAG_PROTECTED';
      end if;
      new.inactivity_alert_days := old.inactivity_alert_days;
    end if;
    new.email := old.email;
  end if;
  return new;
end;
$$;


