-- 007 · Tres tipos de novedad nuevos que comparten la estructura de los saldos
-- (unidad de pago / cantidad / valor / comentario por trabajador):
--   cambio_valor     · cambia la tarifa de pago de un mismo servicio para uno o varios trabajadores
--   pagar_valor      · trabajadores con pagos pendientes por pagar
--   servicios_pagar  · servicios pendientes por pagar a los trabajadores

-- Se quitan los CHECK que limitaban los tipos y los permisos (sus nombres automáticos no son fijos).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tabla, c.conname
    FROM pg_constraint c
    WHERE c.contype = 'c'
      AND c.conrelid IN ('grupos'::regclass, 'detalle_saldos'::regclass, 'usuario_permisos'::regclass)
      AND (pg_get_constraintdef(c.oid) LIKE '%''faltante''%' OR pg_get_constraintdef(c.oid) LIKE '%registrar_cambio%')
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tabla, r.conname);
  END LOOP;
END $$;

ALTER TABLE grupos ADD CONSTRAINT grupos_tipo_ck
  CHECK (tipo IN ('cambio', 'faltante', 'sobrante', 'cambio_valor', 'pagar_valor', 'servicios_pagar'));
ALTER TABLE detalle_saldos ADD CONSTRAINT detalle_saldos_tipo_ck
  CHECK (tipo IN ('faltante', 'sobrante', 'cambio_valor', 'pagar_valor', 'servicios_pagar'));
ALTER TABLE usuario_permisos ADD CONSTRAINT usuario_permisos_permiso_ck
  CHECK (permiso IN ('registrar_cambio', 'registrar_faltante', 'registrar_sobrante',
                     'registrar_cambio_valor', 'registrar_pagar_valor', 'registrar_servicios_pagar',
                     'aprobar_costos', 'aprobar_nomina',
                     'editar', 'eliminar', 'reabrir', 'exportar', 'gestionar_usuarios'));

-- Quien ya registra cambios de personal (Administrador, Costos, Nómina) recibe los permisos nuevos.
INSERT INTO usuario_permisos (usuario_id, permiso)
SELECT up.usuario_id, p.permiso
FROM usuario_permisos up
CROSS JOIN (VALUES ('registrar_cambio_valor'), ('registrar_pagar_valor'), ('registrar_servicios_pagar')) AS p(permiso)
WHERE up.permiso = 'registrar_cambio'
ON CONFLICT DO NOTHING;

-- Columna "Movimiento" del RDT para los tipos nuevos.
DROP VIEW v_excel_rdt;
CREATE VIEW v_excel_rdt AS
SELECT m.*, gs.servicio_nombre
FROM (
  SELECT g.novedad_id AS id_novedad, g.numero AS grupo, g.id AS grupo_id, 'cambio' AS tipo,
         CASE d.sentido WHEN 'sale' THEN 'Sale' ELSE 'Entra' END AS movimiento,
         d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
         NULL::text AS unidad, NULL::numeric AS cantidad, NULL::numeric AS valor, NULL::text AS comentario
  FROM detalle_cambios d JOIN grupos g ON g.id = d.grupo_id
  UNION ALL
  SELECT g.novedad_id, g.numero, g.id, d.tipo,
         CASE d.tipo WHEN 'faltante' THEN 'Pago'
                     WHEN 'sobrante' THEN 'Descuento'
                     WHEN 'cambio_valor' THEN 'Nuevo valor'
                     WHEN 'pagar_valor' THEN 'Pago pendiente'
                     ELSE 'Servicio a pagar' END,
         d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
         d.unidad, d.cantidad, d.valor, d.comentario
  FROM detalle_saldos d JOIN grupos g ON g.id = d.grupo_id
) m
JOIN grupo_servicios gs ON gs.grupo_id = m.grupo_id AND gs.servicio_codigo = m.servicio_codigo;
