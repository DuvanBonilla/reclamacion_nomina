-- 015 · Aprobación por trabajador (fila), por grupo y por novedad.
-- Cada unidad aprobable es un trabajador (fila de detalle_cambios 'c' o detalle_saldos 's') o, en un grupo sin trabajadores,
-- el grupo mismo ('g'). Una fila por etapa aprobada: Costos primero y luego Nómina. El estado de la novedad se calcula
-- con estas filas (todas aprobadas por Costos -> Pendiente Nómina; todas por Nómina -> Completada).
CREATE TABLE aprobaciones (
  novedad_id bigint  NOT NULL REFERENCES novedades (id) ON DELETE CASCADE,
  fila_tipo  text    NOT NULL CHECK (fila_tipo IN ('c', 's', 'g')),
  fila_id    bigint  NOT NULL,
  etapa      text    NOT NULL CHECK (etapa IN ('costos', 'nomina')),
  usuario_id integer NOT NULL REFERENCES usuarios (id),
  creado_en  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fila_tipo, fila_id, etapa)
);
CREATE INDEX aprobaciones_novedad_ix ON aprobaciones (novedad_id);
CREATE INDEX aprobaciones_usuario_ix ON aprobaciones (usuario_id);

-- Nuevas acciones del historial: aprobación parcial de una etapa.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'novedad_eventos'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%registrada%'
  LOOP
    EXECUTE format('ALTER TABLE novedad_eventos DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE novedad_eventos ADD CONSTRAINT novedad_eventos_accion_ck CHECK (accion IN (
  'registrada', 'editada', 'aprobada_costos', 'aprobada_nomina', 'aprobada_parcial_costos', 'aprobada_parcial_nomina',
  'devuelta_costos', 'devuelta_nomina', 'reenviada', 'anulada', 'reabierta'));

-- Lo ya aprobado se conserva: toda novedad que pasó por Costos tiene sus unidades aprobadas por Costos; si está completada, también por Nómina.
INSERT INTO aprobaciones (novedad_id, fila_tipo, fila_id, etapa, usuario_id, creado_en)
WITH unidades AS (
  SELECT g.novedad_id, 'c'::text AS t, d.id AS fid FROM detalle_cambios d JOIN grupos g ON g.id = d.grupo_id
  UNION ALL SELECT g.novedad_id, 's', d.id FROM detalle_saldos d JOIN grupos g ON g.id = d.grupo_id
  UNION ALL SELECT g.novedad_id, 'g', g.id FROM grupos g
    WHERE NOT EXISTS (SELECT 1 FROM detalle_cambios d WHERE d.grupo_id = g.id) AND NOT EXISTS (SELECT 1 FROM detalle_saldos d WHERE d.grupo_id = g.id)
), ev AS (
  SELECT DISTINCT ON (novedad_id, accion) novedad_id, accion, usuario_id, creado_en
    FROM novedad_eventos WHERE accion IN ('aprobada_costos', 'aprobada_nomina') ORDER BY novedad_id, accion, creado_en DESC
)
SELECT u.novedad_id, u.t, u.fid, 'costos', e.usuario_id, e.creado_en
  FROM unidades u JOIN novedades n ON n.id = u.novedad_id JOIN ev e ON e.novedad_id = u.novedad_id AND e.accion = 'aprobada_costos'
 WHERE n.estado IN ('pendiente_nomina', 'completada')
UNION ALL
SELECT u.novedad_id, u.t, u.fid, 'nomina', e.usuario_id, e.creado_en
  FROM unidades u JOIN novedades n ON n.id = u.novedad_id JOIN ev e ON e.novedad_id = u.novedad_id AND e.accion = 'aprobada_nomina'
 WHERE n.estado = 'completada';
