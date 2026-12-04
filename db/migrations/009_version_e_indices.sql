-- Control de cambios simultáneos: cada edición o cambio de estado suma 1 a `version`.
-- El cliente envía la versión que vio; si ya cambió, el servidor avisa en vez de pisar el trabajo de otra persona.
-- Además se agregan índices que faltaban (solo aceleran consultas; no cambian datos).
ALTER TABLE novedades ADD COLUMN version integer NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS detalle_saldos_grupo_ix     ON detalle_saldos (grupo_id);
CREATE INDEX IF NOT EXISTS novedades_registrado_por_ix ON novedades (registrado_por);
CREATE INDEX IF NOT EXISTS novedad_eventos_usuario_ix  ON novedad_eventos (usuario_id);
