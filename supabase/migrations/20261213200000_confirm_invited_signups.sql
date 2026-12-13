-- Invited people no longer have to find a confirmation email.
--
-- Sign-up is by invitation only: a coach types the address on the People page
-- and public.hook_signup_invite_only refuses everyone else. The confirmation
-- email was a second proof of the same address, and it kept getting lost
-- (never opened; most likely filtered by Gmail), leaving new trainees unable
-- to log in until their account was approved by hand.
--
-- From now on an account created with an address that holds a live invite is
-- marked confirmed as it is created. Addresses without a live invite are left
-- exactly as before. Existing accounts are not touched.

create or replace function public.confirm_invited_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is not null
     and new.email_confirmed_at is null
     and exists (select 1 from public.signup_invites i
                  where i.email = lower(btrim(new.email))
                    and i.expires_at > now()) then
    new.email_confirmed_at := now();
  end if;
  return new;
end;
$$;

-- A trigger function: nobody calls it directly.
revoke all on function public.confirm_invited_signup() from public, anon, authenticated;

drop trigger if exists confirm_invited_signup on auth.users;
create trigger confirm_invited_signup
  before insert on auth.users
  for each row execute function public.confirm_invited_signup();
