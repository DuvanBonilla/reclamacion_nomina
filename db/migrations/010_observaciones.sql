-- Observación general de cada grupo (todos los tipos) y comentario por movimiento en cambio de personal.
ALTER TABLE grupos          ADD COLUMN observacion text CHECK (char_length(observacion) <= 500);
ALTER TABLE detalle_cambios ADD COLUMN comentario  text CHECK (char_length(comentario)  <= 200);

-- v_excel_datos: misma vista que antes + la observación del grupo al final (CREATE OR REPLACE solo permite agregar columnas al final).
CREATE OR REPLACE VIEW v_excel_datos AS
SELECT n.id AS id_novedad, g.numero AS grupo, n.fecha_novedad,
       EXTRACT(isoyear FROM n.fecha_novedad)::integer AS anio,
       EXTRACT(week FROM n.fecha_novedad)::integer AS semana,
       z.nombre AS zona, s.nombre AS zona_especifica, c.nombre AS coordinador, g.tipo,
       (SELECT string_agg(gs.servicio_codigo || ' · ' || gs.servicio_nombre, ', ' ORDER BY gs.servicio_codigo) FROM grupo_servicios gs WHERE gs.grupo_id = g.id) AS servicios,
       (SELECT count(*) FROM grupo_servicios gs WHERE gs.grupo_id = g.id) AS cantidad_servicios,
       (SELECT count(*) FROM detalle_cambios d WHERE d.grupo_id = g.id) + (SELECT count(*) FROM detalle_saldos d WHERE d.grupo_id = g.id) AS cantidad_hombres,
       (SELECT count(DISTINCT x.p) FROM (SELECT trabajador_cedula AS p FROM detalle_cambios WHERE grupo_id = g.id
                                          UNION ALL SELECT trabajador_cedula FROM detalle_saldos WHERE grupo_id = g.id) x) AS personas_involucradas,
       (SELECT sum(d.valor) FROM detalle_saldos d WHERE d.grupo_id = g.id) AS valor_total,
       n.estado, n.registrado_en, f.aprobada_costos_en, f.aprobada_nomina_en, n.copia_de, n.descripcion,
       g.observacion
  FROM novedades n
  JOIN grupos g ON g.novedad_id = n.id
  JOIN zonas z ON z.id = n.zona_id
  JOIN subzonas s ON s.id = n.subzona_id
  JOIN coordinadores c ON c.id = n.coordinador_id
  LEFT JOIN v_novedad_fechas f ON f.novedad_id = n.id;

-- v_excel_rdt: mismas columnas; el comentario de cambio de personal deja de ser siempre NULL.
CREATE OR REPLACE VIEW v_excel_rdt AS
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
