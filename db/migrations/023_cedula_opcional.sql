-- La cédula ya no se consulta (de Cargoplanner solo se usan el nombre y el código del trabajador): deja de ser obligatoria.
-- Los registros anteriores conservan la que tenían; los nuevos la guardan vacía (NULL). La columna se mantiene porque las vistas la leen.
ALTER TABLE detalle_cambios ALTER COLUMN trabajador_cedula DROP NOT NULL;
ALTER TABLE detalle_saldos  ALTER COLUMN trabajador_cedula DROP NOT NULL;
ALTER TABLE detalle_cambios DROP CONSTRAINT IF EXISTS detalle_cambios_n_trabajador_cedula_check;
ALTER TABLE detalle_saldos  DROP CONSTRAINT IF EXISTS detalle_saldos_g_trabajador_cedula_check;
