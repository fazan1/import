-- IMPORT CALCULATOR: put the Winvar (acrylic sheet) costing back into the saved list from the archive.
-- Safe to re-run (a second run adds nothing). Deletes nothing. Run on the MAIN Supabase project only.
WITH put_back AS (
  INSERT INTO public.import_calculations
    (id, user_id, customer_name, reference, config, lines, total_landed, total_sell, total_profit, created_at, updated_at)
  SELECT DISTINCT ON (a.id)
         a.id, a.user_id, a.customer_name, a.reference, a.config, a.lines, a.total_landed, a.total_sell, a.total_profit, a.created_at, a.updated_at
  FROM public.import_calculations_archive a
  WHERE a.customer_name ILIKE 'winvar%'
    AND jsonb_array_length(a.lines) > 0
    AND NOT EXISTS (SELECT 1 FROM public.import_calculations c
                    WHERE c.id = a.id OR (c.customer_name ILIKE 'winvar%' AND round(c.total_landed) = round(a.total_landed)))
  ORDER BY a.id, a.archived_at DESC
  RETURNING id
)
SELECT (SELECT count(*) FROM put_back) AS put_back_now,
       (SELECT count(*) FROM public.import_calculations WHERE customer_name ILIKE 'winvar%') + (SELECT count(*) FROM put_back) AS winvar_in_list_after;
