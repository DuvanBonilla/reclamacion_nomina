-- 006 · Los adjuntos pertenecen a un grupo de la novedad (cada grupo lleva los suyos, opcionales).
-- Se guarda el número del grupo (no su id) para conservar los archivos cuando se edita la novedad.
-- Lo ya registrado pasa al grupo 1. La descripción general ya no se usa en la interfaz.
ALTER TABLE adjuntos ADD COLUMN grupo_numero smallint;
UPDATE adjuntos SET grupo_numero = 1;
ALTER TABLE adjuntos ALTER COLUMN grupo_numero SET NOT NULL;
ALTER TABLE adjuntos ADD CONSTRAINT adjuntos_grupo_numero_ck CHECK (grupo_numero > 0);
DROP INDEX adjuntos_novedad_ix;
CREATE INDEX adjuntos_novedad_grupo_ix ON adjuntos (novedad_id, grupo_numero);
