-- 005 · Cada trabajador de un saldo (faltante o sobrante) puede llevar un comentario opcional.
ALTER TABLE detalle_saldos ADD COLUMN comentario text CHECK (char_length(comentario) <= 200);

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
         CASE d.tipo WHEN 'faltante' THEN 'Pago' ELSE 'Descuento' END,
         d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
         d.unidad, d.cantidad, d.valor, d.comentario
  FROM detalle_saldos d JOIN grupos g ON g.id = d.grupo_id
) m
JOIN grupo_servicios gs ON gs.grupo_id = m.grupo_id AND gs.servicio_codigo = m.servicio_codigo;
