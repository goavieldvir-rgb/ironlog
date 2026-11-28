-- Per-coach link banners. A coach can pick a link name (for example "dana");
-- their link is then omes.app/c/dana, and a nightly job builds a link-preview
-- banner for it from the coach's brand name and colour.
--   coach_settings.link_name : optional, 3 to 30 lowercase letters, digits or
--                              hyphens, unique across coaches.
--   public_coach_banners()   : the only public read. It lists, for coaches who
--                              chose a link name, that name, the brand name
--                              (or full name) and the brand colour. Nothing else.

alter table public.coach_settings add column if not exists link_name text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'coach_link_name_format') then
    alter table public.coach_settings
      add constraint coach_link_name_format
      check (link_name is null or link_name ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$');
  end if;
end $$;

create unique index if not exists coach_settings_link_name_key
  on public.coach_settings (link_name) where link_name is not null;

create or replace function public.public_coach_banners()
returns table (link_name text, name text, color text)
language sql stable security definer
set search_path = ''
as $$
  select cs.link_name,
         coalesce(nullif(btrim(cs.brand_name), ''), nullif(btrim(p.full_name), '')),
         cs.brand_color
  from public.coach_settings cs
  join public.profiles p on p.id = cs.coach_id
  where cs.link_name is not null
    and (p.is_admin or p.is_coach)
    and not coalesce(p.coach_frozen, false)
    and p.removed_at is null;
$$;

revoke all on function public.public_coach_banners() from public;
grant execute on function public.public_coach_banners() to anon, authenticated, service_role;
