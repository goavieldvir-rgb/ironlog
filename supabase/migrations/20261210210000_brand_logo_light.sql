-- A coach can keep a second logo for trainees who use the light theme (for
-- example a black mark, where the first logo is white). Empty means the first
-- logo is shown in both themes, as before.

alter table public.coach_settings add column if not exists brand_logo_light text;

alter table public.coach_settings drop constraint if exists coach_settings_brand_logo_light_check;
alter table public.coach_settings add constraint coach_settings_brand_logo_light_check
  check (brand_logo_light is null
    or (brand_logo_light ~ '^data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$'
        and char_length(brand_logo_light) < 120000));

-- Same function as before, with the light logo added. Replacing it keeps its
-- owner and who may call it.
create or replace function public.my_brand() returns jsonb
    language sql stable security definer
    set search_path to ''
    as $$
  select coalesce((
    select jsonb_build_object('name', cs.brand_name, 'color', cs.brand_color, 'logo', cs.brand_logo, 'logo_light', cs.brand_logo_light)
    from public.coach_settings cs where cs.coach_id = public.coach_for(auth.uid())), '{}'::jsonb);
$$;
