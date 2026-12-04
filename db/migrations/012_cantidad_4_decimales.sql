-- La cantidad de unidades de pago admite hasta 4 decimales (p. ej. 1000,6667 cajas) y hasta 99.999.999.
-- La vista v_excel_rdt depende de la columna, así que se elimina y se vuelve a crear idéntica.
DROP VIEW v_excel_rdt;
ALTER TABLE detalle_saldos ALTER COLUMN cantidad TYPE numeric(12, 4);
CREATE VIEW v_excel_rdt AS
SELECT m.id_novedad, m.grupo, m.grupo_id, m.tipo, m.movimiento, m.servicio_codigo, m.trabajador_codigo, m.trabajador_cedula,
       m.trabajador_nombre, m.unidad, m.cantidad, m.valor, m.comentario, gs.servicio_nombre
  FROM (
    SELECT g.novedad_id AS id_novedad, g.numero AS grupo, g.id AS grupo_id, 'cambio'::text AS tipo,
           CASE d.sentido WHEN 'sale' THEN 'Sale' ELSE 'Entra' END AS movimiento,
           d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
           NULL::text AS unidad, NULL::numeric AS cantidad, NULL::numeric AS valor, d.comentario
      FROM detalle_cambios d JOIN grupos g ON g.id = d.grupo_id
    UNION ALL
    SELECT g.novedad_id, g.numero, g.id, d.tipo,
           CASE d.tipo WHEN 'faltante' THEN 'Pago' WHEN 'sobrante' THEN 'Descuento' WHEN 'cambio_valor' THEN 'Nuevo valor'
                       WHEN 'pagar_valor' THEN 'Pago pendiente' ELSE 'Servicio a pagar' END,
           d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
           d.unidad, d.cantidad, d.valor, d.comentario
      FROM detalle_saldos d JOIN grupos g ON g.id = d.grupo_id
  ) m
  JOIN grupo_servicios gs ON gs.grupo_id = m.grupo_id AND gs.servicio_codigo = m.servicio_codigo;
