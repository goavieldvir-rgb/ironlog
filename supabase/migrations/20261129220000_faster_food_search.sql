-- Food search and the on-device food list were timing out (8 s limit).
-- The read rule on foods called nutrition_allowed() once for every one of
-- the ~18,000 rows, so each request took about 2 s on its own and several at
-- once ran past the limit. Wrapping the per-request checks in a sub-select
-- makes Postgres work them out once per request (about 0.1 s). Who may read
-- which food is unchanged.

alter policy "foods readable" on public.foods using (
  (select public.nutrition_allowed())
  and (
    verified
    or source = any (array['moh'::text, 'usda'::text, 'off'::text])
    or created_by = (select auth.uid())
    or (select public.is_admin())
    or public.can_coach(created_by)
  )
);
