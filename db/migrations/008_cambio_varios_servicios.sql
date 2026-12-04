-- 008 · Cambio de personal: un mismo trabajador puede estar en varios servicios del grupo.
-- Antes: UNIQUE (grupo_id, trabajador_codigo). Ahora: UNIQUE (grupo_id, servicio_codigo, trabajador_codigo),
-- es decir, no se repite en el mismo servicio (ni como sale y entra a la vez), pero sí puede aparecer en servicios distintos.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'detalle_cambios'::regclass AND contype = 'u'
             AND pg_get_constraintdef(oid) = 'UNIQUE (grupo_id, trabajador_codigo)'
  LOOP
    EXECUTE format('ALTER TABLE detalle_cambios DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE detalle_cambios ADD CONSTRAINT detalle_cambios_grupo_servicio_trabajador_uk UNIQUE (grupo_id, servicio_codigo, trabajador_codigo);
