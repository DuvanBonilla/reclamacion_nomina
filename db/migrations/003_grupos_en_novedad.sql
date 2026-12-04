-- 003 · Una novedad reúne varios grupos. Los datos generales (fecha, zona, coordinador, descripción)
-- se registran una vez; cada grupo tiene su propio tipo, sus servicios y su personal.
-- Lo ya registrado pasa a ser una novedad con un solo grupo.

DROP VIEW v_excel_rdt;
DROP VIEW v_excel_datos;

CREATE TABLE grupos (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  novedad_id bigint   NOT NULL REFERENCES novedades (id) ON DELETE CASCADE,
  numero     smallint NOT NULL CHECK (numero > 0),
  tipo       text     NOT NULL CHECK (tipo IN ('cambio', 'faltante', 'sobrante')),
  UNIQUE (novedad_id, numero),
  UNIQUE (id, tipo)                                   -- los detalles exigen el tipo de su grupo
);
INSERT INTO grupos (novedad_id, numero, tipo) SELECT id, 1, tipo FROM novedades;

-- Servicios por grupo.
CREATE TABLE grupo_servicios (
  grupo_id        bigint NOT NULL REFERENCES grupos (id) ON DELETE CASCADE,
  servicio_codigo text   NOT NULL,
  servicio_nombre text   NOT NULL,
  PRIMARY KEY (grupo_id, servicio_codigo)
);
INSERT INTO grupo_servicios (grupo_id, servicio_codigo, servicio_nombre)
SELECT g.id, s.servicio_codigo, s.servicio_nombre FROM novedad_servicios s JOIN grupos g ON g.novedad_id = s.novedad_id;

-- Detalles: pasan a colgar del grupo.
CREATE TABLE detalle_cambios_g (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  grupo_id        bigint NOT NULL,
  tipo            text   NOT NULL DEFAULT 'cambio' CHECK (tipo = 'cambio'),
  referencia      text   NOT NULL,
  servicio_codigo text   NOT NULL,
  saliente_codigo text   NOT NULL,
  saliente_cedula text   NOT NULL CHECK (saliente_cedula ~ '^[0-9]{5,12}$'),
  saliente_nombre text   NOT NULL,
  entrante_codigo text   NOT NULL,
  entrante_cedula text   NOT NULL CHECK (entrante_cedula ~ '^[0-9]{5,12}$'),
  entrante_nombre text   NOT NULL,
  valor_trasladar numeric(14, 2) CHECK (valor_trasladar > 0),
  FOREIGN KEY (grupo_id, tipo) REFERENCES grupos (id, tipo) ON DELETE CASCADE,
  FOREIGN KEY (grupo_id, servicio_codigo) REFERENCES grupo_servicios (grupo_id, servicio_codigo),
  UNIQUE (grupo_id, referencia),
  CONSTRAINT detalle_cambios_personas_distintas CHECK (saliente_cedula <> entrante_cedula)
);
INSERT INTO detalle_cambios_g (grupo_id, referencia, servicio_codigo, saliente_codigo, saliente_cedula, saliente_nombre,
                               entrante_codigo, entrante_cedula, entrante_nombre, valor_trasladar)
SELECT g.id, d.referencia, d.servicio_codigo, d.saliente_codigo, d.saliente_cedula, d.saliente_nombre,
       d.entrante_codigo, d.entrante_cedula, d.entrante_nombre, d.valor_trasladar
FROM detalle_cambios d JOIN grupos g ON g.novedad_id = d.novedad_id ORDER BY d.id;

CREATE TABLE detalle_saldos_g (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  grupo_id          bigint NOT NULL,
  tipo              text   NOT NULL CHECK (tipo IN ('faltante', 'sobrante')),
  servicio_codigo   text   NOT NULL,
  trabajador_codigo text   NOT NULL,
  trabajador_cedula text   NOT NULL CHECK (trabajador_cedula ~ '^[0-9]{5,12}$'),
  trabajador_nombre text   NOT NULL,
  unidad            text   NOT NULL CHECK (unidad IN ('Jornal', 'Hora', 'Caja', 'No aplica')),
  cantidad          numeric(10, 2),
  valor             numeric(14, 2) NOT NULL CHECK (valor > 0),
  FOREIGN KEY (grupo_id, tipo) REFERENCES grupos (id, tipo) ON DELETE CASCADE,
  FOREIGN KEY (grupo_id, servicio_codigo) REFERENCES grupo_servicios (grupo_id, servicio_codigo),
  CONSTRAINT detalle_saldos_cantidad_por_unidad CHECK (
    (unidad = 'No aplica' AND cantidad IS NULL) OR (unidad <> 'No aplica' AND cantidad > 0))
);
INSERT INTO detalle_saldos_g (grupo_id, tipo, servicio_codigo, trabajador_codigo, trabajador_cedula, trabajador_nombre, unidad, cantidad, valor)
SELECT g.id, d.tipo, d.servicio_codigo, d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre, d.unidad, d.cantidad, d.valor
FROM detalle_saldos d JOIN grupos g ON g.novedad_id = d.novedad_id ORDER BY d.id;

DROP TABLE detalle_cambios;
DROP TABLE detalle_saldos;
DROP TABLE novedad_servicios;
ALTER TABLE detalle_cambios_g RENAME TO detalle_cambios;
ALTER TABLE detalle_saldos_g RENAME TO detalle_saldos;
ALTER TABLE novedades DROP COLUMN tipo;

-- Hoja Datos: una fila por grupo (cada grupo tiene su tipo, servicios y conteos).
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
          SELECT saliente_cedula AS p FROM detalle_cambios WHERE grupo_id = g.id
          UNION ALL SELECT entrante_cedula FROM detalle_cambios WHERE grupo_id = g.id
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

-- Hoja RDT: una fila por movimiento, unida a Datos por id_novedad y grupo.
CREATE VIEW v_excel_rdt AS
SELECT m.*, gs.servicio_nombre
FROM (
  SELECT g.novedad_id AS id_novedad, g.numero AS grupo, g.id AS grupo_id, 'cambio' AS tipo, d.servicio_codigo, d.referencia,
         d.saliente_codigo, d.saliente_cedula, d.saliente_nombre,
         d.entrante_codigo, d.entrante_cedula, d.entrante_nombre,
         NULL::text AS trabajador_codigo, NULL::text AS trabajador_cedula, NULL::text AS trabajador_nombre,
         NULL::text AS unidad, NULL::numeric AS cantidad, d.valor_trasladar AS valor
  FROM detalle_cambios d JOIN grupos g ON g.id = d.grupo_id
  UNION ALL
  SELECT g.novedad_id, g.numero, g.id, d.tipo, d.servicio_codigo, NULL,
         NULL, NULL, NULL, NULL, NULL, NULL,
         d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
         d.unidad, d.cantidad, d.valor
  FROM detalle_saldos d JOIN grupos g ON g.id = d.grupo_id
) m
JOIN grupo_servicios gs ON gs.grupo_id = m.grupo_id AND gs.servicio_codigo = m.servicio_codigo;
