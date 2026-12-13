-- Two of trainee Roee's exercises still carry names from before the catalogue
-- started stating the equipment. AVIEL asked (2026-12-13) for them to say
-- which version is meant, so they can't be confused with his cable versions.
-- Only the names change: the rows keep their ids, so every logged workout,
-- record and last-time number stays attached. Each update is pinned to the
-- row's id and its old name, so running it again changes nothing.

update public.exercises
   set name = 'Dumbbell lateral raise', name_he = 'הרחקה צדדית עם דמבלים'
 where id = '85c58ee9-6483-4858-8e50-00eb8f869fa4' and name = 'Lateral raise';

update public.exercises
   set name = 'Machine rear delt fly', name_he = 'פרפר כתף אחורית במכונה'
 where id = '0eccedcc-9bad-493f-a564-92db4465aed7' and name = 'Rear delt fly';
