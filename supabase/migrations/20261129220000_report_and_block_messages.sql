-- Report and block for coach messages (app store requirement for apps with
-- user-to-user messages).
--  * message_reports: anyone in a thread can report a message from the other
--    side. The owner is alerted (email + push) at once and reviews reports in
--    the app (admin only).
--  * message_blocks: a trainee can block messages in their own thread. While
--    a row exists, nobody can add messages to that thread (coach included);
--    the trainee can unblock by deleting the row. A coach cannot remove it.
-- No new functions are callable from outside (one trigger function only).

create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  -- Set to null (not deleted) if the reporter later deletes their account,
  -- so the report stays as evidence.
  reporter_id uuid default auth.uid() references auth.users(id) on delete set null,
  message_id uuid references public.coach_messages(id) on delete set null,
  trainee_id uuid,
  sender_id uuid,
  message_body text,
  reporter_name text,
  sender_name text,
  reason text check (reason is null or length(reason) <= 500),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

alter table public.message_reports enable row level security;

-- Copies who sent the message and what it said, so the report still means
-- something if the message or the account is deleted later.
create or replace function public.fill_message_report()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  m record;
begin
  select trainee_id, sender_id, body into m from public.coach_messages where id = new.message_id;
  if not found then
    raise exception 'message not found' using errcode = '42501';
  end if;
  new.trainee_id := m.trainee_id;
  new.sender_id := m.sender_id;
  new.message_body := m.body;
  -- Names are copied here because the owner cannot read a coach's profile
  -- row through the normal rules.
  select coalesce(nullif(full_name, ''), email) into new.reporter_name from public.profiles where id = new.reporter_id;
  select coalesce(nullif(full_name, ''), email) into new.sender_name from public.profiles where id = m.sender_id;
  return new;
end;
$$;

revoke all on function public.fill_message_report() from public, anon, authenticated;

-- One report per person per message, so nobody can flood the owner's alerts.
create unique index if not exists message_reports_one_per_reporter
  on public.message_reports (reporter_id, message_id);

drop trigger if exists trg_fill_message_report on public.message_reports;
create trigger trg_fill_message_report before insert on public.message_reports
  for each row execute function public.fill_message_report();

drop policy if exists "report a message in my thread" on public.message_reports;
create policy "report a message in my thread" on public.message_reports
  for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and exists (
      select 1 from public.coach_messages m
      where m.id = message_id
        and m.sender_id <> auth.uid()
        and (m.trainee_id = auth.uid() or public.can_coach(m.trainee_id))
    )
  );

drop policy if exists "read my own reports" on public.message_reports;
create policy "read my own reports" on public.message_reports
  for select to authenticated using (reporter_id = auth.uid());

drop policy if exists "removed people cannot report" on public.message_reports;
create policy "removed people cannot report" on public.message_reports
  as restrictive for insert to authenticated with check (not public.am_removed());

create table if not exists public.message_blocks (
  trainee_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.message_blocks enable row level security;

drop policy if exists "read block on my thread" on public.message_blocks;
create policy "read block on my thread" on public.message_blocks
  for select to authenticated
  using (trainee_id = auth.uid() or public.can_coach(trainee_id));

drop policy if exists "trainee blocks own thread" on public.message_blocks;
create policy "trainee blocks own thread" on public.message_blocks
  for insert to authenticated with check (trainee_id = auth.uid());

drop policy if exists "trainee unblocks own thread" on public.message_blocks;
create policy "trainee unblocks own thread" on public.message_blocks
  for delete to authenticated using (trainee_id = auth.uid());

drop policy if exists "removed people cannot block" on public.message_blocks;
create policy "removed people cannot block" on public.message_blocks
  as restrictive for insert to authenticated with check (not public.am_removed());

-- Same function as before, plus the block. Same signature, so the existing
-- "messages switched off" policy and its grants stay as they are.
create or replace function public.messages_allowed(p_trainee uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  -- Only answers for the trainee or their coach; anyone else gets true (the
  -- other insert policies still decide), so the flag never leaks.
  select not ((auth.uid() = p_trainee or public.can_coach(p_trainee))
    and (coalesce((select messages_off from public.trainee_settings where user_id = p_trainee), false)
         or exists (select 1 from public.message_blocks where trainee_id = p_trainee)));
$$;

-- Same two-step rule the other message policies follow.
drop policy if exists "two-step verification when enabled" on public.message_reports;
create policy "two-step verification when enabled" on public.message_reports
  as restrictive to authenticated
  using ((select public.mfa_satisfied())) with check ((select public.mfa_satisfied()));

drop policy if exists "two-step verification when enabled" on public.message_blocks;
create policy "two-step verification when enabled" on public.message_blocks
  as restrictive to authenticated
  using ((select public.mfa_satisfied())) with check ((select public.mfa_satisfied()));

-- The owner (admin, two-step verified) reads every report and marks it done.
drop policy if exists "owner reads all reports" on public.message_reports;
create policy "owner reads all reports" on public.message_reports
  for select to authenticated using (public.is_admin());

drop policy if exists "owner marks reports reviewed" on public.message_reports;
create policy "owner marks reports reviewed" on public.message_reports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Alert the owner on each new report, the same way record alerts work.
-- Never lets a failed alert stop the report from being saved.
create or replace function public.notify_message_report()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  snippet text := left(coalesce(new.message_body, ''), 200);
begin
  begin
    if public.owner_lang() = 'he' then
      perform public.send_admin_email(
        'דיווח על הודעה ב-Omes',
        '<p dir="rtl">התקבל דיווח על הודעה. יש לבדוק אותו באפליקציה, במסך האנשים.</p><blockquote dir="auto">' || public.html_escape(snippet) || '</blockquote>'
      );
      perform public.send_admin_push('דיווח על הודעה', snippet);
    else
      perform public.send_admin_email(
        'A message was reported in Omes',
        '<p>A message was reported. Review it in the app, on the People screen.</p><blockquote>' || public.html_escape(snippet) || '</blockquote>'
      );
      perform public.send_admin_push('Message reported', snippet);
    end if;
  exception when others then
    raise warning 'message report alert failed: %', sqlerrm;
  end;
  return null;
end;
$$;

revoke all on function public.notify_message_report() from public, anon, authenticated;

drop trigger if exists trg_notify_message_report on public.message_reports;
create trigger trg_notify_message_report after insert on public.message_reports
  for each row execute function public.notify_message_report();

-- Evidence stays as reported: the owner can change only reviewed_at, and
-- nobody can edit or delete a report from the app.
revoke all on public.message_reports from anon, authenticated;
grant select, insert on public.message_reports to authenticated;
grant update (reviewed_at) on public.message_reports to authenticated;
revoke all on public.message_blocks from anon, authenticated;
grant select, insert, delete on public.message_blocks to authenticated;
