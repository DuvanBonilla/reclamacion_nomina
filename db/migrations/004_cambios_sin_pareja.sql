-- 004 · Cambio de personal sin emparejar: quien sale y quien entra son movimientos independientes.
-- Puede salir 1 de 2 trabajadores sin reemplazo, o entrar alguien sin que salga nadie.
-- Cada fila de detalle_cambios pasa a ser UN trabajador con su sentido (sale o entra).
-- Lo ya registrado se conserva: cada pareja anterior se convierte en dos filas.

DROP VIEW v_excel_rdt;
DROP VIEW v_excel_datos;

CREATE TABLE detalle_cambios_n (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  grupo_id          bigint NOT NULL,
  tipo              text   NOT NULL DEFAULT 'cambio' CHECK (tipo = 'cambio'),
  sentido           text   NOT NULL CHECK (sentido IN ('sale', 'entra')),
  servicio_codigo   text   NOT NULL,
  trabajador_codigo text   NOT NULL,
  trabajador_cedula text   NOT NULL CHECK (trabajador_cedula ~ '^[0-9]{5,12}$'),
  trabajador_nombre text   NOT NULL,
  FOREIGN KEY (grupo_id, tipo) REFERENCES grupos (id, tipo) ON DELETE CASCADE,
  FOREIGN KEY (grupo_id, servicio_codigo) REFERENCES grupo_servicios (grupo_id, servicio_codigo),
  UNIQUE (grupo_id, trabajador_codigo)          -- un trabajador no puede salir y entrar en el mismo grupo
);

INSERT INTO detalle_cambios_n (grupo_id, sentido, servicio_codigo, trabajador_codigo, trabajador_cedula, trabajador_nombre)
SELECT grupo_id, 'sale', servicio_codigo, saliente_codigo, saliente_cedula, saliente_nombre FROM detalle_cambios ORDER BY id;
INSERT INTO detalle_cambios_n (grupo_id, sentido, servicio_codigo, trabajador_codigo, trabajador_cedula, trabajador_nombre)
SELECT grupo_id, 'entra', servicio_codigo, entrante_codigo, entrante_cedula, entrante_nombre FROM detalle_cambios ORDER BY id;

DROP TABLE detalle_cambios;
ALTER TABLE detalle_cambios_n RENAME TO detalle_cambios;

-- Hoja Datos: una fila por grupo.
CREATE VIEW v_excel_datos AS
SELECT n.id                              AS id_novedad,
       g.numero                          AS grupo,
       n.fecha_novedad,
       extract(isoyear FROM n.fecha_novedad)::int AS anio,
       extract(week FROM n.fecha_novedad)::int    AS semana,
       z.nombre                          AS zona,
       s.nombre                          AS zona_especifica,
       c.nombre                          AS coordinador,
       g.tipo,
       (SELECT string_agg(gs.servicio_codigo || ' · ' || gs.servicio_nombre, ', ' ORDER BY gs.servicio_codigo)
          FROM grupo_servicios gs WHERE gs.grupo_id = g.id) AS servicios,
       (SELECT count(*) FROM grupo_servicios gs WHERE gs.grupo_id = g.id) AS cantidad_servicios,
       (SELECT count(*) FROM detalle_cambios d WHERE d.grupo_id = g.id)
         + (SELECT count(*) FROM detalle_saldos d WHERE d.grupo_id = g.id) AS cantidad_hombres,
       (SELECT count(DISTINCT p) FROM (
          SELECT trabajador_cedula AS p FROM detalle_cambios WHERE grupo_id = g.id
          UNION ALL SELECT trabajador_cedula FROM detalle_saldos WHERE grupo_id = g.id) x) AS personas_involucradas,
       (SELECT sum(d.valor) FROM detalle_saldos d WHERE d.grupo_id = g.id) AS valor_total,
       n.estado,
       n.registrado_en, f.aprobada_costos_en, f.aprobada_nomina_en,
       n.copia_de,
       n.descripcion
FROM novedades n
JOIN grupos g   ON g.novedad_id = n.id
JOIN zonas z    ON z.id = n.zona_id
JOIN subzonas s ON s.id = n.subzona_id
JOIN coordinadores c ON c.id = n.coordinador_id
LEFT JOIN v_novedad_fechas f ON f.novedad_id = n.id;

-- Hoja RDT: una fila por trabajador movido. "movimiento" dice si sale, entra, se paga o se descuenta.
CREATE VIEW v_excel_rdt AS
SELECT m.*, gs.servicio_nombre
FROM (
  SELECT g.novedad_id AS id_novedad, g.numero AS grupo, g.id AS grupo_id, 'cambio' AS tipo,
         CASE d.sentido WHEN 'sale' THEN 'Sale' ELSE 'Entra' END AS movimiento,
         d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
         NULL::numeric AS valor
  FROM detalle_cambios d JOIN grupos g ON g.id = d.grupo_id
  UNION ALL
  SELECT g.novedad_id, g.numero, g.id, d.tipo,
         CASE d.tipo WHEN 'faltante' THEN 'Pago' ELSE 'Descuento' END,
         d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
         d.valor
  FROM detalle_saldos d JOIN grupos g ON g.id = d.grupo_id
) m
JOIN grupo_servicios gs ON gs.grupo_id = m.grupo_id AND gs.servicio_codigo = m.servicio_codigo;
