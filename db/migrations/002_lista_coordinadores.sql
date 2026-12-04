-- 002 · El coordinador de una novedad sale de una lista propia (no de las cuentas de usuario).
-- Así se puede registrar sin que cada coordinador tenga cuenta ni zona. El rol Coordinador sigue
-- existiendo para cuando tengan acceso; su visibilidad sigue limitada a su zona.

CREATE TABLE coordinadores (
  id     smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre text    NOT NULL,
  activo boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX coordinadores_nombre_uk ON coordinadores (lower(nombre));

INSERT INTO coordinadores (nombre) VALUES
  ('Hector Marino Mosquera'), ('Andres Sierra'), ('Rosalino Rodriguez'), ('Yordi Jimenez'),
  ('Jader Naranjo'), ('Costos Logistica'), ('Nomina');

-- Novedades ya registradas: conservar su coordinador pasándolo a la lista.
INSERT INTO coordinadores (nombre)
SELECT DISTINCT u.nombre FROM novedades n JOIN usuarios u ON u.id = n.coordinador_id
ON CONFLICT DO NOTHING;

DROP TRIGGER novedades_coordinador ON novedades;
DROP FUNCTION validar_coordinador();
ALTER TABLE novedades DROP CONSTRAINT novedades_coordinador_id_fkey;
UPDATE novedades n SET coordinador_id = c.id
  FROM usuarios u JOIN coordinadores c ON lower(c.nombre) = lower(u.nombre) WHERE u.id = n.coordinador_id;
ALTER TABLE novedades ADD FOREIGN KEY (coordinador_id) REFERENCES coordinadores (id);

CREATE OR REPLACE VIEW v_excel_datos AS
SELECT n.id                              AS id_novedad,
       n.fecha_novedad,
       extract(isoyear FROM n.fecha_novedad)::int AS anio,
       extract(week FROM n.fecha_novedad)::int    AS semana,
       z.nombre                          AS zona,
       s.nombre                          AS zona_especifica,
       c.nombre                          AS coordinador,
       n.tipo,
       (SELECT string_agg(ns.servicio_codigo || ' · ' || ns.servicio_nombre, ', ' ORDER BY ns.servicio_codigo)
          FROM novedad_servicios ns WHERE ns.novedad_id = n.id) AS servicios,
       (SELECT count(*) FROM novedad_servicios ns WHERE ns.novedad_id = n.id) AS cantidad_servicios,
       (SELECT count(*) FROM detalle_cambios d WHERE d.novedad_id = n.id)
         + (SELECT count(*) FROM detalle_saldos d WHERE d.novedad_id = n.id) AS cantidad_hombres,
       (SELECT count(DISTINCT p) FROM (
          SELECT saliente_cedula AS p FROM detalle_cambios WHERE novedad_id = n.id
          UNION ALL SELECT entrante_cedula FROM detalle_cambios WHERE novedad_id = n.id
          UNION ALL SELECT trabajador_cedula FROM detalle_saldos WHERE novedad_id = n.id) x) AS personas_involucradas,
       (SELECT sum(d.valor) FROM detalle_saldos d WHERE d.novedad_id = n.id) AS valor_total,
       n.estado,
       n.registrado_en, f.aprobada_costos_en, f.aprobada_nomina_en,
       n.copia_de,
       n.descripcion
FROM novedades n
JOIN zonas z    ON z.id = n.zona_id
JOIN subzonas s ON s.id = n.subzona_id
JOIN coordinadores c ON c.id = n.coordinador_id
LEFT JOIN v_novedad_fechas f ON f.novedad_id = n.id;
