-- Opción de estatus «Actualizado» (terminación) para los trámites de reporte de bug.
-- Idempotente: solo la agrega si no existe.
update public.tramite_tipo_campos c
set config = jsonb_set(c.config, '{opciones}',
      coalesce(c.config->'opciones', '[]'::jsonb)
      || '[{"slug":"actualizado","label":"Actualizado","clasificacion":"terminacion"}]'::jsonb),
    updated_at = now()
from public.bug_report_config k
where c.tramite_tipo_id = k.tipo_tramite_id
  and c.tipo = 'estatus'
  and not coalesce(c.config->'opciones', '[]'::jsonb) @> '[{"slug":"actualizado"}]'::jsonb;
