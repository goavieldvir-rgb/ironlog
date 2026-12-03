-- Sugar, saturated fat and sodium, as printed on a food label, next to the
-- macros and fiber already stored. Sugar and saturated fat are grams, sodium
-- is milligrams; on foods the values are per 100 g, on food_logs they are for
-- the amount logged. All optional: null means the food doesn't list it.
-- No new access rules are needed: the existing row rules cover new columns.

alter table public.foods
  add column if not exists sugar numeric check (sugar >= 0 and sugar <= 100),
  add column if not exists sat_fat numeric check (sat_fat >= 0 and sat_fat <= 100),
  add column if not exists sodium numeric check (sodium >= 0 and sodium <= 40000);

alter table public.food_logs
  add column if not exists sugar numeric check (sugar >= 0),
  add column if not exists sat_fat numeric check (sat_fat >= 0),
  add column if not exists sodium numeric check (sodium >= 0);
