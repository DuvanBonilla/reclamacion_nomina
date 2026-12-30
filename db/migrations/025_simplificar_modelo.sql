-- 025 · Simplificación del modelo.
--   1) detalle_cambios -> cambios, detalle_saldos -> saldos; aprobaciones apunta a detalle_aprobacion (con llaves foráneas reales).
--   2) Se elimina novedades.version: el control de edición simultánea usa el id del último evento de la novedad.
--   3) cambios.par -> vinculo.   4) Se elimina zonas: subzonas, novedades y usuarios apuntan a sedes.   5) Se elimina novedades.copia_de.
-- Todo o nada: si algo no cuadra se lanza una excepción y la base queda como estaba.

LOCK TABLE usuarios, zonas, subzonas, novedades, grupos, detalle_cambios, detalle_saldos, aprobaciones, novedad_eventos IN ACCESS EXCLUSIVE MODE;

-- ─── Comprobaciones previas ───
DO $$
DECLARE v text;
BEGIN
  SELECT string_agg(p.proname, ', ') INTO v FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
   WHERE s.nspname = current_schema()
     AND p.prosrc ~ '\m(zonas|zona_id|detalle_cambios|detalle_saldos|fila_tipo|fila_id|copia_de)\M';
  IF v IS NOT NULL THEN RAISE EXCEPTION '025: hay funciones que usan tablas o columnas que se eliminan: %', v; END IF;

  -- Unir varias zonas en una sede solo se permite si nadie las usa (base recién creada).
  IF EXISTS (SELECT 1 FROM zonas GROUP BY sede_id HAVING count(*) > 1)
     AND (EXISTS (SELECT 1 FROM novedades) OR EXISTS (SELECT 1 FROM usuarios WHERE zona_id IS NOT NULL)) THEN
    RAISE EXCEPTION '025: hay sedes con más de una zona y datos registrados; al pasar a sedes se perdería la zona';
  END IF;

  -- Toda aprobación debe apuntar a una fila que existe y que es de su misma novedad.
  IF EXISTS (
    SELECT 1 FROM aprobaciones a
      LEFT JOIN detalle_cambios c ON a.fila_tipo = 'c' AND c.id = a.fila_id
      LEFT JOIN detalle_saldos  s ON a.fila_tipo = 's' AND s.id = a.fila_id
      LEFT JOIN grupos g ON g.id = CASE a.fila_tipo WHEN 'c' THEN c.grupo_id WHEN 's' THEN s.grupo_id ELSE a.fila_id END
     WHERE g.id IS NULL OR g.novedad_id <> a.novedad_id) THEN
    RAISE EXCEPTION '025: hay aprobaciones sin su trabajador o grupo, o de otra novedad';
  END IF;
END $$;

-- ─── Fotos para comparar al final ───
CREATE TEMP TABLE _m025_conteos ON COMMIT DROP AS
SELECT (SELECT count(*) FROM detalle_cambios) AS cambios, (SELECT count(*) FROM detalle_saldos) AS saldos,
       (SELECT count(*) FROM novedades) AS novedades, (SELECT count(*) FROM subzonas) AS subzonas,
       (SELECT count(*) FROM usuarios) AS usuarios, (SELECT count(*) FROM usuarios WHERE zona_id IS NOT NULL) AS usuarios_zona;
CREATE TEMP TABLE _m025_cuentas ON COMMIT DROP AS
SELECT id, nombre, usuario, correo, clave_hash, rol, activo, debe_cambiar_clave FROM usuarios;
CREATE TEMP TABLE _m025_apr ON COMMIT DROP AS
SELECT novedad_id, fila_tipo, fila_id, etapa, usuario_id, creado_en FROM aprobaciones;
CREATE TEMP TABLE _m025_rdt ON COMMIT DROP AS SELECT * FROM v_excel_rdt;
CREATE TEMP TABLE _m025_datos ON COMMIT DROP AS SELECT * FROM v_excel_datos;
UPDATE _m025_datos d SET zona = s.nombre FROM zonas z JOIN sedes s ON s.id = z.sede_id WHERE z.nombre = d.zona;
ALTER TABLE _m025_datos DROP COLUMN copia_de;

DROP VIEW v_excel_datos;   -- lee zonas y copia_de; se vuelve a crear abajo

-- ─── 1 y 3) cambios, saldos y vinculo ───
ALTER TABLE detalle_cambios RENAME COLUMN par TO vinculo;
ALTER TABLE detalle_cambios RENAME TO cambios;
ALTER TABLE detalle_saldos  RENAME TO saldos;

-- Constraints, índices y secuencias: detalle_cambios_[n_]x -> cambios_x, detalle_saldos_[g_]x -> saldos_x, y «par» -> «vinculo».
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tabla, c.conname AS viejo,
           regexp_replace(regexp_replace(c.conname::text, '^detalle_(cambios|saldos)_([ng]_)?', '\1_'), '^cambios_par_', 'cambios_vinculo_') AS nuevo
      FROM pg_constraint c
     WHERE c.conrelid IN ('cambios'::regclass, 'saldos'::regclass) AND c.conname ~ '^detalle_(cambios|saldos)_'
  LOOP
    EXECUTE format('ALTER TABLE %s RENAME CONSTRAINT %I TO %I', r.tabla, r.viejo, r.nuevo);
  END LOOP;
  FOR r IN
    SELECT CASE c.relkind WHEN 'S' THEN 'SEQUENCE' ELSE 'INDEX' END AS clase, c.relname AS viejo,
           regexp_replace(c.relname::text, '^detalle_(cambios|saldos)_([ng]_)?', '\1_') AS nuevo
      FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
     WHERE s.nspname = current_schema() AND c.relkind IN ('i', 'S') AND c.relname ~ '^detalle_(cambios|saldos)_'
  LOOP
    EXECUTE format('ALTER %s %I RENAME TO %I', r.clase, r.viejo, r.nuevo);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'cambios'::regclass AND conname = 'cambios_vinculo_valor') THEN
    RAISE EXCEPTION '025: falta la restricción cambios_vinculo_valor (antes detalle_cambios_par_valor)';
  END IF;
END $$;

-- Unidad aprobada: un trabajador de cambios, uno de saldos, o un grupo sin trabajadores (exactamente uno de los tres).
CREATE TABLE detalle_aprobacion (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  novedad_id bigint NOT NULL REFERENCES novedades (id) ON DELETE CASCADE,
  cambio_id  bigint REFERENCES cambios (id) ON DELETE CASCADE,
  saldo_id   bigint REFERENCES saldos  (id) ON DELETE CASCADE,
  grupo_id   bigint REFERENCES grupos  (id) ON DELETE CASCADE,
  CONSTRAINT detalle_aprobacion_una_unidad CHECK (num_nonnulls(cambio_id, saldo_id, grupo_id) = 1),
  CONSTRAINT detalle_aprobacion_cambio_uk UNIQUE (cambio_id),
  CONSTRAINT detalle_aprobacion_saldo_uk  UNIQUE (saldo_id),
  CONSTRAINT detalle_aprobacion_grupo_uk  UNIQUE (grupo_id)
);
CREATE INDEX detalle_aprobacion_novedad_ix ON detalle_aprobacion (novedad_id);

INSERT INTO detalle_aprobacion (novedad_id, cambio_id, saldo_id, grupo_id)
SELECT DISTINCT novedad_id, CASE WHEN fila_tipo = 'c' THEN fila_id END,
       CASE WHEN fila_tipo = 's' THEN fila_id END, CASE WHEN fila_tipo = 'g' THEN fila_id END
  FROM aprobaciones;

ALTER TABLE aprobaciones ADD COLUMN detalle_aprobacion_id bigint;
UPDATE aprobaciones a SET detalle_aprobacion_id = da.id
  FROM detalle_aprobacion da
 WHERE (a.fila_tipo = 'c' AND da.cambio_id = a.fila_id)
    OR (a.fila_tipo = 's' AND da.saldo_id  = a.fila_id)
    OR (a.fila_tipo = 'g' AND da.grupo_id  = a.fila_id);
ALTER TABLE aprobaciones ALTER COLUMN detalle_aprobacion_id SET NOT NULL;
ALTER TABLE aprobaciones DROP COLUMN fila_tipo, DROP COLUMN fila_id;   -- también quita la llave primaria anterior y su CHECK
ALTER TABLE aprobaciones ADD CONSTRAINT aprobaciones_pkey PRIMARY KEY (detalle_aprobacion_id, etapa);
ALTER TABLE aprobaciones ADD CONSTRAINT aprobaciones_detalle_fkey
  FOREIGN KEY (detalle_aprobacion_id) REFERENCES detalle_aprobacion (id) ON DELETE CASCADE;

-- ─── 4) zonas -> sedes ───
ALTER TABLE subzonas  ADD COLUMN sede_id smallint REFERENCES sedes (id);
ALTER TABLE novedades ADD COLUMN sede_id smallint;
ALTER TABLE usuarios  ADD COLUMN sede_id smallint REFERENCES sedes (id);
UPDATE subzonas  x SET sede_id = z.sede_id FROM zonas z WHERE z.id = x.zona_id;
UPDATE novedades x SET sede_id = z.sede_id FROM zonas z WHERE z.id = x.zona_id;
UPDATE usuarios  x SET sede_id = z.sede_id FROM zonas z WHERE z.id = x.zona_id;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM subzonas WHERE sede_id IS NULL) OR EXISTS (SELECT 1 FROM novedades WHERE sede_id IS NULL)
     OR EXISTS (SELECT 1 FROM usuarios WHERE zona_id IS NOT NULL AND sede_id IS NULL) THEN
    RAISE EXCEPTION '025: hay registros cuya zona no corresponde a ninguna sede';
  END IF;
END $$;

ALTER TABLE novedades DROP COLUMN zona_id;                             -- quita su índice y la llave (subzona_id, zona_id)
ALTER TABLE usuarios  DROP CONSTRAINT usuarios_zona_solo_coordinador;
ALTER TABLE usuarios  DROP COLUMN zona_id;
ALTER TABLE subzonas  DROP COLUMN zona_id;                             -- quita sus dos UNIQUE
DROP TABLE zonas;                                                      -- sin CASCADE: si algo más depende de ella, aborta

ALTER TABLE subzonas ALTER COLUMN sede_id SET NOT NULL;
ALTER TABLE subzonas ADD CONSTRAINT subzonas_sede_nombre_uk UNIQUE (sede_id, nombre);
ALTER TABLE subzonas ADD CONSTRAINT subzonas_id_sede_uk UNIQUE (id, sede_id);   -- la subzona de una novedad debe ser de su sede
ALTER TABLE novedades ALTER COLUMN sede_id SET NOT NULL;
ALTER TABLE novedades ADD CONSTRAINT novedades_subzona_sede_fkey FOREIGN KEY (subzona_id, sede_id) REFERENCES subzonas (id, sede_id);
CREATE INDEX novedades_sede_ix ON novedades (sede_id);
ALTER TABLE usuarios ADD CONSTRAINT usuarios_sede_solo_coordinador CHECK ((rol = 'coordinador') = (sede_id IS NOT NULL));

-- ─── 2 y 5) version y copia_de ───
ALTER TABLE novedades DROP COLUMN version, DROP COLUMN copia_de;       -- también quita novedades_copia_distinta y su llave foránea

-- ─── v_excel_datos: igual que la de 010, sin copia_de; «zona» es ahora el nombre de la sede ───
CREATE VIEW v_excel_datos AS
SELECT n.id AS id_novedad, g.numero AS grupo, n.fecha_novedad,
       EXTRACT(isoyear FROM n.fecha_novedad)::integer AS anio,
       EXTRACT(week FROM n.fecha_novedad)::integer AS semana,
       z.nombre AS zona, s.nombre AS zona_especifica, c.nombre AS coordinador, g.tipo,
       (SELECT string_agg(gs.servicio_codigo || ' · ' || gs.servicio_nombre, ', ' ORDER BY gs.servicio_codigo) FROM grupo_servicios gs WHERE gs.grupo_id = g.id) AS servicios,
       (SELECT count(*) FROM grupo_servicios gs WHERE gs.grupo_id = g.id) AS cantidad_servicios,
       (SELECT count(*) FROM cambios d WHERE d.grupo_id = g.id) + (SELECT count(*) FROM saldos d WHERE d.grupo_id = g.id) AS cantidad_hombres,
       (SELECT count(DISTINCT x.p) FROM (SELECT trabajador_cedula AS p FROM cambios WHERE grupo_id = g.id
                                          UNION ALL SELECT trabajador_cedula FROM saldos WHERE grupo_id = g.id) x) AS personas_involucradas,
       (SELECT sum(d.valor) FROM saldos d WHERE d.grupo_id = g.id) AS valor_total,
       n.estado, n.registrado_en, f.aprobada_costos_en, f.aprobada_nomina_en, n.descripcion,
       g.observacion
  FROM novedades n
  JOIN grupos g ON g.novedad_id = n.id
  JOIN sedes z ON z.id = n.sede_id
  JOIN subzonas s ON s.id = n.subzona_id
  JOIN coordinadores c ON c.id = n.coordinador_id
  LEFT JOIN v_novedad_fechas f ON f.novedad_id = n.id;
-- v_excel_rdt y v_novedad_fechas no se recrean: PostgreSQL sigue el cambio de nombre de las tablas.

-- ─── Verificación final ───
DO $$
DECLARE a _m025_conteos%ROWTYPE;
BEGIN
  SELECT * INTO a FROM _m025_conteos;
  IF a.cambios <> (SELECT count(*) FROM cambios) OR a.saldos <> (SELECT count(*) FROM saldos)
     OR a.novedades <> (SELECT count(*) FROM novedades) OR a.subzonas <> (SELECT count(*) FROM subzonas)
     OR a.usuarios <> (SELECT count(*) FROM usuarios) OR a.usuarios_zona <> (SELECT count(*) FROM usuarios WHERE sede_id IS NOT NULL) THEN
    RAISE EXCEPTION '025: cambió la cantidad de registros de alguna tabla';
  END IF;
  -- Las cuentas (usuario, clave, rol y estado) deben quedar intactas: nadie puede perder el acceso por esta migración.
  IF EXISTS (SELECT * FROM _m025_cuentas EXCEPT ALL
             SELECT id, nombre, usuario, correo, clave_hash, rol, activo, debe_cambiar_clave FROM usuarios) THEN
    RAISE EXCEPTION '025: cambiaron las cuentas de usuario';
  END IF;
  IF (SELECT count(*) FROM _m025_apr) <> (SELECT count(*) FROM aprobaciones)
     OR EXISTS (SELECT * FROM _m025_apr EXCEPT ALL
                SELECT p.novedad_id, CASE WHEN da.cambio_id IS NOT NULL THEN 'c' WHEN da.saldo_id IS NOT NULL THEN 's' ELSE 'g' END,
                       COALESCE(da.cambio_id, da.saldo_id, da.grupo_id), p.etapa, p.usuario_id, p.creado_en
                  FROM aprobaciones p JOIN detalle_aprobacion da ON da.id = p.detalle_aprobacion_id AND da.novedad_id = p.novedad_id) THEN
    RAISE EXCEPTION '025: las aprobaciones no quedaron iguales';
  END IF;
  IF (SELECT count(*) FROM _m025_datos) <> (SELECT count(*) FROM v_excel_datos)
     OR EXISTS (SELECT * FROM _m025_datos EXCEPT ALL SELECT * FROM v_excel_datos) THEN
    RAISE EXCEPTION '025: v_excel_datos no devuelve lo mismo que antes';
  END IF;
  IF (SELECT count(*) FROM _m025_rdt) <> (SELECT count(*) FROM v_excel_rdt)
     OR EXISTS (SELECT * FROM _m025_rdt EXCEPT ALL SELECT * FROM v_excel_rdt) THEN
    RAISE EXCEPTION '025: v_excel_rdt no devuelve lo mismo que antes';
  END IF;
END $$;
