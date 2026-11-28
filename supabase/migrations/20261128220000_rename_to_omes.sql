-- The app is now called Omes. Three database functions still carried the old
-- name in text people see:
--   send_admin_email  : the sender name on emails to the owner
--   run_coach_tasks   : the title of the owner's phone alert for new To do items
--   app_owner_name    : the fallback name when the owner has no name set
-- Each function is re-created from its current definition with only the
-- capitalised word swapped. The lowercase 'ironlog.' setting names used as
-- internal flags are not touched (the replace is case-sensitive).
do $$
declare
  f regprocedure;
  def text;
begin
  foreach f in array array[
    'public.send_admin_email(text, text)'::regprocedure,
    'public.run_coach_tasks()'::regprocedure,
    'public.app_owner_name()'::regprocedure
  ] loop
    def := pg_get_functiondef(f);
    if position('Ironlog' in def) > 0 then
      execute replace(def, 'Ironlog', 'Omes');
    end if;
  end loop;
end $$;
