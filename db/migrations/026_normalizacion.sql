-- 026 · Normalización (2FN y 3FN).
--   1) Nombre y cédula del trabajador, y nombre del servicio, pasan a trabajadores y servicios (solo con lo ya registrado).
--   2) aprobaciones y detalle_aprobacion sin novedad_id: sale del trabajador o grupo aprobado.
--   3) cambios y saldos sin tipo: sale de su grupo. Un trigger conserva la regla que daba la llave (grupo_id, tipo).
--   4) novedades sin sede_id: sale de su subzona.   5) adjuntos apunta a su grupo con llave foránea.
-- Todo o nada: si algo no cuadra se lanza una excepción y la base queda como estaba.

LOCK TABLE usuarios, usuario_permisos, sedes, subzonas, coordinadores, novedades, grupos, grupo_servicios, cambios, saldos,
           detalle_aprobacion, aprobaciones, adjuntos, novedad_eventos IN ACCESS EXCLUSIVE MODE;

-- ─── Comprobaciones previas ───
DO $$
DECLARE v text;
BEGIN
  SELECT string_agg(p.proname, ', ') INTO v FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
   WHERE s.nspname = current_schema() AND p.prosrc ~ '\m(trabajador_nombre|trabajador_cedula|servicio_nombre|detalle_aprobacion)\M';
  IF v IS NOT NULL THEN RAISE EXCEPTION '026: hay funciones que usan columnas que se eliminan: %', v; END IF;

  SELECT string_agg(codigo, ', ') INTO v FROM (
    SELECT trabajador_codigo AS codigo
      FROM (SELECT trabajador_codigo, trabajador_nombre FROM cambios UNION ALL SELECT trabajador_codigo, trabajador_nombre FROM saldos) x
     GROUP BY 1 HAVING count(DISTINCT trabajador_nombre) > 1 ORDER BY 1 LIMIT 20) y;
  IF v IS NOT NULL THEN RAISE EXCEPTION '026: códigos de trabajador con nombres distintos (primeros 20): %', v; END IF;

  SELECT string_agg(codigo, ', ') INTO v FROM (
    SELECT trabajador_codigo AS codigo
      FROM (SELECT trabajador_codigo, trabajador_cedula FROM cambios UNION ALL SELECT trabajador_codigo, trabajador_cedula FROM saldos) x
     GROUP BY 1 HAVING count(DISTINCT trabajador_cedula) > 1 ORDER BY 1 LIMIT 20) y;
  IF v IS NOT NULL THEN RAISE EXCEPTION '026: códigos de trabajador con cédulas distintas (primeros 20): %', v; END IF;

  SELECT string_agg(codigo, ', ') INTO v FROM (
    SELECT servicio_codigo AS codigo FROM grupo_servicios GROUP BY 1 HAVING count(DISTINCT servicio_nombre) > 1 ORDER BY 1 LIMIT 20) y;
  IF v IS NOT NULL THEN RAISE EXCEPTION '026: códigos de servicio con nombres distintos (primeros 20): %', v; END IF;

  SELECT string_agg(id::text, ', ') INTO v FROM (
    SELECT a.id FROM adjuntos a
     WHERE NOT EXISTS (SELECT 1 FROM grupos g WHERE g.novedad_id = a.novedad_id AND g.numero = a.grupo_numero) ORDER BY 1 LIMIT 20) y;
  IF v IS NOT NULL THEN RAISE EXCEPTION '026: adjuntos cuyo grupo no existe (primeros 20 id): %', v; END IF;

  IF EXISTS (
    SELECT 1 FROM detalle_aprobacion da
      LEFT JOIN cambios c ON c.id = da.cambio_id LEFT JOIN saldos s ON s.id = da.saldo_id
      LEFT JOIN grupos g ON g.id = COALESCE(da.grupo_id, c.grupo_id, s.grupo_id)
      LEFT JOIN aprobaciones a ON a.detalle_aprobacion_id = da.id
     WHERE g.novedad_id IS DISTINCT FROM da.novedad_id OR (a.novedad_id IS NOT NULL AND a.novedad_id <> da.novedad_id)) THEN
    RAISE EXCEPTION '026: hay aprobaciones cuya novedad no es la de su trabajador o grupo';
  END IF;
END $$;

-- ─── Fotos para comparar al final ───
CREATE TEMP TABLE _m026_conteos ON COMMIT DROP AS
SELECT (SELECT count(*) FROM usuarios) AS usuarios, (SELECT count(*) FROM usuario_permisos) AS permisos, (SELECT count(*) FROM sedes) AS sedes,
       (SELECT count(*) FROM subzonas) AS subzonas, (SELECT count(*) FROM coordinadores) AS coordinadores,
       (SELECT count(*) FROM grupos) AS grupos, (SELECT count(*) FROM adjuntos) AS adjuntos, (SELECT count(*) FROM novedad_eventos) AS eventos;
CREATE TEMP TABLE _m026_cuentas ON COMMIT DROP AS
SELECT id, nombre, usuario, correo, clave_hash, rol, sede_id, activo, debe_cambiar_clave FROM usuarios;
CREATE TEMP TABLE _m026_permisos ON COMMIT DROP AS SELECT usuario_id, permiso FROM usuario_permisos;
CREATE TEMP TABLE _m026_novedades ON COMMIT DROP AS
SELECT id, estado, fecha_novedad, sede_id, subzona_id, coordinador_id, registrado_por, registrado_en, descripcion FROM novedades;
CREATE TEMP TABLE _m026_gserv ON COMMIT DROP AS SELECT grupo_id, servicio_codigo, servicio_nombre FROM grupo_servicios;
CREATE TEMP TABLE _m026_cambios ON COMMIT DROP AS
SELECT id, grupo_id, tipo, sentido, servicio_codigo, trabajador_codigo, trabajador_nombre, trabajador_cedula, comentario, valor, vinculo FROM cambios;
CREATE TEMP TABLE _m026_saldos ON COMMIT DROP AS
SELECT id, grupo_id, tipo, servicio_codigo, trabajador_codigo, trabajador_nombre, trabajador_cedula, unidad, cantidad, valor, comentario FROM saldos;
CREATE TEMP TABLE _m026_unidades ON COMMIT DROP AS SELECT id, novedad_id, cambio_id, saldo_id, grupo_id FROM detalle_aprobacion;
CREATE TEMP TABLE _m026_apr ON COMMIT DROP AS SELECT novedad_id, detalle_aprobacion_id, etapa, usuario_id, creado_en FROM aprobaciones;
CREATE TEMP TABLE _m026_rdt ON COMMIT DROP AS SELECT * FROM v_excel_rdt;
CREATE TEMP TABLE _m026_datos ON COMMIT DROP AS SELECT * FROM v_excel_datos;

-- ─── 1) trabajadores y servicios ───
CREATE TABLE trabajadores (
  codigo text PRIMARY KEY,           -- código Overlord
  nombre text NOT NULL,
  cedula text                        -- NULL si Cargoplanner no la ha entregado
);
CREATE TABLE servicios (
  codigo text PRIMARY KEY,
  nombre text NOT NULL
);
-- max() solo elige el único valor que hay: las comprobaciones previas ya descartaron códigos con más de uno.
INSERT INTO trabajadores (codigo, nombre, cedula)
SELECT trabajador_codigo, max(trabajador_nombre), max(trabajador_cedula)
  FROM (SELECT trabajador_codigo, trabajador_nombre, trabajador_cedula FROM cambios
        UNION ALL SELECT trabajador_codigo, trabajador_nombre, trabajador_cedula FROM saldos) x
 GROUP BY trabajador_codigo;
INSERT INTO servicios (codigo, nombre)
SELECT servicio_codigo, max(servicio_nombre) FROM grupo_servicios GROUP BY servicio_codigo;

-- Única diferencia esperada: las filas sin cédula de un trabajador que sí la tiene en otra fila ahora la muestran.
-- Se aplica a las fotos; todo lo demás debe quedar exactamente igual.
CREATE TEMP TABLE _m026_completados ON COMMIT DROP AS
SELECT DISTINCT r.id_novedad, r.grupo FROM _m026_rdt r JOIN trabajadores t ON t.codigo = r.trabajador_codigo
 WHERE r.trabajador_cedula IS NULL AND t.cedula IS NOT NULL;
UPDATE _m026_rdt     x SET trabajador_cedula = t.cedula FROM trabajadores t WHERE t.codigo = x.trabajador_codigo AND x.trabajador_cedula IS NULL AND t.cedula IS NOT NULL;
UPDATE _m026_cambios x SET trabajador_cedula = t.cedula FROM trabajadores t WHERE t.codigo = x.trabajador_codigo AND x.trabajador_cedula IS NULL AND t.cedula IS NOT NULL;
UPDATE _m026_saldos  x SET trabajador_cedula = t.cedula FROM trabajadores t WHERE t.codigo = x.trabajador_codigo AND x.trabajador_cedula IS NULL AND t.cedula IS NOT NULL;
UPDATE _m026_datos d
   SET personas_involucradas = (SELECT count(DISTINCT r.trabajador_cedula) FROM _m026_rdt r WHERE r.id_novedad = d.id_novedad AND r.grupo = d.grupo)
  FROM _m026_completados k WHERE k.id_novedad = d.id_novedad AND k.grupo = d.grupo;

DROP VIEW v_excel_datos;
DROP VIEW v_excel_rdt;

ALTER TABLE grupo_servicios DROP COLUMN servicio_nombre;
ALTER TABLE grupo_servicios ADD CONSTRAINT grupo_servicios_servicio_fkey FOREIGN KEY (servicio_codigo) REFERENCES servicios (codigo);

-- ─── 1 y 3) cambios y saldos: sin datos del trabajador ni tipo ───
ALTER TABLE cambios DROP COLUMN trabajador_nombre, DROP COLUMN trabajador_cedula, DROP COLUMN tipo;   -- también quita la llave (grupo_id, tipo)
ALTER TABLE saldos  DROP COLUMN trabajador_nombre, DROP COLUMN trabajador_cedula, DROP COLUMN tipo;
ALTER TABLE cambios ADD CONSTRAINT cambios_grupo_fkey FOREIGN KEY (grupo_id) REFERENCES grupos (id) ON DELETE CASCADE;
ALTER TABLE saldos  ADD CONSTRAINT saldos_grupo_fkey  FOREIGN KEY (grupo_id) REFERENCES grupos (id) ON DELETE CASCADE;
ALTER TABLE cambios ADD CONSTRAINT cambios_trabajador_fkey FOREIGN KEY (trabajador_codigo) REFERENCES trabajadores (codigo);
ALTER TABLE saldos  ADD CONSTRAINT saldos_trabajador_fkey  FOREIGN KEY (trabajador_codigo) REFERENCES trabajadores (codigo);
ALTER TABLE grupos DROP CONSTRAINT grupos_id_tipo_key;                 -- solo servía a las llaves (grupo_id, tipo)

-- DROP COLUMN tipo también quitó saldos_valor_ck (usaba esa columna): se repone la parte del valor y el trigger valida el tipo.
ALTER TABLE saldos ADD CONSTRAINT saldos_valor_ck CHECK (valor > 0);

-- cambios solo en grupos «cambio» y saldos solo en los demás tipos (antes lo garantizaba la llave con el tipo repetido).
CREATE FUNCTION validar_tipo_grupo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_tipo text;
BEGIN
  IF TG_TABLE_NAME = 'grupos' THEN
    IF (NEW.tipo = 'cambio' AND EXISTS (SELECT 1 FROM saldos WHERE grupo_id = NEW.id))
       OR (NEW.tipo <> 'cambio' AND EXISTS (SELECT 1 FROM cambios WHERE grupo_id = NEW.id))
       OR (NEW.tipo <> 'cambio_valor' AND EXISTS (SELECT 1 FROM saldos WHERE grupo_id = NEW.id AND valor IS NULL)) THEN
      RAISE EXCEPTION 'El grupo % tiene trabajadores que no corresponden al tipo %', NEW.id, NEW.tipo USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  SELECT tipo INTO v_tipo FROM grupos WHERE id = NEW.grupo_id FOR SHARE;   -- que nadie cambie el tipo mientras se agrega
  IF FOUND AND (v_tipo = 'cambio') <> (TG_TABLE_NAME = 'cambios') THEN
    RAISE EXCEPTION 'Un grupo de tipo % no admite filas en %', v_tipo, TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  IF TG_TABLE_NAME = 'saldos' THEN   -- solo «Cambiar valor» admite saldos sin valor en pesos
    IF FOUND AND NEW.valor IS NULL AND v_tipo <> 'cambio_valor' THEN
      RAISE EXCEPTION 'Un grupo de tipo % exige un valor en pesos', v_tipo USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;                                                             -- si el grupo no existe, lo rechaza la llave foránea
END $$;
CREATE TRIGGER cambios_tipo_grupo BEFORE INSERT OR UPDATE OF grupo_id ON cambios FOR EACH ROW EXECUTE FUNCTION validar_tipo_grupo();
CREATE TRIGGER saldos_tipo_grupo  BEFORE INSERT OR UPDATE OF grupo_id, valor ON saldos  FOR EACH ROW EXECUTE FUNCTION validar_tipo_grupo();
CREATE TRIGGER grupos_tipo        BEFORE UPDATE OF tipo ON grupos FOR EACH ROW EXECUTE FUNCTION validar_tipo_grupo();

-- ─── 2) aprobaciones sin novedad_id (también quita sus índices y llaves a novedades) ───
ALTER TABLE aprobaciones       DROP COLUMN novedad_id;
ALTER TABLE detalle_aprobacion DROP COLUMN novedad_id;

-- ─── 4) novedades sin sede_id (también quita su índice y la llave (subzona_id, sede_id)) ───
ALTER TABLE novedades DROP COLUMN sede_id;
ALTER TABLE novedades ADD CONSTRAINT novedades_subzona_fkey FOREIGN KEY (subzona_id) REFERENCES subzonas (id);
ALTER TABLE subzonas DROP CONSTRAINT subzonas_id_sede_uk;              -- solo servía a esa llave

-- ─── 5) adjuntos -> su grupo ───
-- Diferida: al editar, los grupos se borran y se reinsertan en la misma transacción; se comprueba al confirmar.
ALTER TABLE adjuntos ADD CONSTRAINT adjuntos_grupo_fkey FOREIGN KEY (novedad_id, grupo_numero)
  REFERENCES grupos (novedad_id, numero) DEFERRABLE INITIALLY DEFERRED;

-- ─── Vistas: mismas columnas, en el mismo orden ───
CREATE VIEW v_excel_datos AS
SELECT n.id AS id_novedad, g.numero AS grupo, n.fecha_novedad,
       EXTRACT(isoyear FROM n.fecha_novedad)::integer AS anio,
       EXTRACT(week FROM n.fecha_novedad)::integer AS semana,
       z.nombre AS zona, s.nombre AS zona_especifica, c.nombre AS coordinador, g.tipo,
       (SELECT string_agg(sv.codigo || ' · ' || sv.nombre, ', ' ORDER BY sv.codigo)
          FROM grupo_servicios gs JOIN servicios sv ON sv.codigo = gs.servicio_codigo WHERE gs.grupo_id = g.id) AS servicios,
       (SELECT count(*) FROM grupo_servicios gs WHERE gs.grupo_id = g.id) AS cantidad_servicios,
       (SELECT count(*) FROM cambios d WHERE d.grupo_id = g.id) + (SELECT count(*) FROM saldos d WHERE d.grupo_id = g.id) AS cantidad_hombres,
       (SELECT count(DISTINCT t.cedula) FROM (SELECT trabajador_codigo FROM cambios WHERE grupo_id = g.id
                                              UNION ALL SELECT trabajador_codigo FROM saldos WHERE grupo_id = g.id) x
          JOIN trabajadores t ON t.codigo = x.trabajador_codigo) AS personas_involucradas,
       (SELECT sum(d.valor) FROM saldos d WHERE d.grupo_id = g.id) AS valor_total,
       n.estado, n.registrado_en, f.aprobada_costos_en, f.aprobada_nomina_en, n.descripcion,
       g.observacion
  FROM novedades n
  JOIN grupos g ON g.novedad_id = n.id
  JOIN subzonas s ON s.id = n.subzona_id
  JOIN sedes z ON z.id = s.sede_id
  JOIN coordinadores c ON c.id = n.coordinador_id
  LEFT JOIN v_novedad_fechas f ON f.novedad_id = n.id;

CREATE VIEW v_excel_rdt AS
SELECT m.id_novedad, m.grupo, m.grupo_id, m.tipo, m.movimiento, m.servicio_codigo, m.trabajador_codigo, t.cedula AS trabajador_cedula,
       t.nombre AS trabajador_nombre, m.unidad, m.cantidad, m.valor, m.comentario, sv.nombre AS servicio_nombre
  FROM (
    SELECT g.novedad_id AS id_novedad, g.numero AS grupo, g.id AS grupo_id, g.tipo,
           CASE d.sentido WHEN 'sale' THEN 'Sale' ELSE 'Entra' END AS movimiento,
           d.servicio_codigo, d.trabajador_codigo, NULL::text AS unidad, NULL::numeric AS cantidad,
           CASE d.sentido WHEN 'sale' THEN -d.valor ELSE d.valor END AS valor, d.comentario
      FROM cambios d JOIN grupos g ON g.id = d.grupo_id
    UNION ALL
    SELECT g.novedad_id, g.numero, g.id, g.tipo,
           CASE g.tipo WHEN 'faltante' THEN 'Pago' WHEN 'sobrante' THEN 'Descuento' WHEN 'cambio_valor' THEN 'Nuevo valor'
                       WHEN 'pagar_valor' THEN 'Pago pendiente' ELSE 'Servicio a pagar' END,
           d.servicio_codigo, d.trabajador_codigo, d.unidad, d.cantidad, d.valor, d.comentario
      FROM saldos d JOIN grupos g ON g.id = d.grupo_id
  ) m
  JOIN trabajadores t ON t.codigo = m.trabajador_codigo
  JOIN servicios sv ON sv.codigo = m.servicio_codigo;

-- ─── Verificación final (mismo número de filas + ninguna fila distinta = contenido igual) ───
DO $$
DECLARE a _m026_conteos%ROWTYPE;
BEGIN
  SELECT * INTO a FROM _m026_conteos;
  IF a.usuarios <> (SELECT count(*) FROM usuarios) OR a.permisos <> (SELECT count(*) FROM usuario_permisos)
     OR a.sedes <> (SELECT count(*) FROM sedes) OR a.subzonas <> (SELECT count(*) FROM subzonas)
     OR a.coordinadores <> (SELECT count(*) FROM coordinadores) OR a.grupos <> (SELECT count(*) FROM grupos)
     OR a.adjuntos <> (SELECT count(*) FROM adjuntos) OR a.eventos <> (SELECT count(*) FROM novedad_eventos) THEN
    RAISE EXCEPTION '026: cambió la cantidad de registros de alguna tabla';
  END IF;
  -- Las cuentas (usuario, clave, rol, sede y estado) y sus permisos deben quedar intactos.
  IF EXISTS (SELECT * FROM _m026_cuentas EXCEPT ALL
             SELECT id, nombre, usuario, correo, clave_hash, rol, sede_id, activo, debe_cambiar_clave FROM usuarios)
     OR EXISTS (SELECT * FROM _m026_permisos EXCEPT ALL SELECT usuario_id, permiso FROM usuario_permisos) THEN
    RAISE EXCEPTION '026: cambiaron las cuentas de usuario o sus permisos';
  END IF;
  IF (SELECT count(*) FROM _m026_novedades) <> (SELECT count(*) FROM novedades)
     OR EXISTS (SELECT * FROM _m026_novedades EXCEPT ALL
                SELECT n.id, n.estado, n.fecha_novedad, s.sede_id, n.subzona_id, n.coordinador_id, n.registrado_por, n.registrado_en, n.descripcion
                  FROM novedades n JOIN subzonas s ON s.id = n.subzona_id) THEN
    RAISE EXCEPTION '026: las novedades (o su sede) no quedaron iguales';
  END IF;
  IF (SELECT count(*) FROM _m026_gserv) <> (SELECT count(*) FROM grupo_servicios)
     OR EXISTS (SELECT * FROM _m026_gserv EXCEPT ALL
                SELECT gs.grupo_id, gs.servicio_codigo, sv.nombre FROM grupo_servicios gs JOIN servicios sv ON sv.codigo = gs.servicio_codigo) THEN
    RAISE EXCEPTION '026: los servicios de los grupos no quedaron iguales';
  END IF;
  IF (SELECT count(*) FROM _m026_cambios) <> (SELECT count(*) FROM cambios)
     OR EXISTS (SELECT * FROM _m026_cambios EXCEPT ALL
                SELECT d.id, d.grupo_id, g.tipo, d.sentido, d.servicio_codigo, d.trabajador_codigo, t.nombre, t.cedula, d.comentario, d.valor, d.vinculo
                  FROM cambios d JOIN grupos g ON g.id = d.grupo_id JOIN trabajadores t ON t.codigo = d.trabajador_codigo) THEN
    RAISE EXCEPTION '026: cambios no quedó igual';
  END IF;
  IF (SELECT count(*) FROM _m026_saldos) <> (SELECT count(*) FROM saldos)
     OR EXISTS (SELECT * FROM _m026_saldos EXCEPT ALL
                SELECT d.id, d.grupo_id, g.tipo, d.servicio_codigo, d.trabajador_codigo, t.nombre, t.cedula, d.unidad, d.cantidad, d.valor, d.comentario
                  FROM saldos d JOIN grupos g ON g.id = d.grupo_id JOIN trabajadores t ON t.codigo = d.trabajador_codigo) THEN
    RAISE EXCEPTION '026: saldos no quedó igual';
  END IF;
  IF (SELECT count(*) FROM _m026_unidades) <> (SELECT count(*) FROM detalle_aprobacion)
     OR EXISTS (SELECT * FROM _m026_unidades EXCEPT ALL
                SELECT da.id, g.novedad_id, da.cambio_id, da.saldo_id, da.grupo_id
                  FROM detalle_aprobacion da LEFT JOIN cambios c ON c.id = da.cambio_id LEFT JOIN saldos s ON s.id = da.saldo_id
                  JOIN grupos g ON g.id = COALESCE(da.grupo_id, c.grupo_id, s.grupo_id))
     OR (SELECT count(*) FROM _m026_apr) <> (SELECT count(*) FROM aprobaciones)
     OR EXISTS (SELECT * FROM _m026_apr EXCEPT ALL
                SELECT g.novedad_id, p.detalle_aprobacion_id, p.etapa, p.usuario_id, p.creado_en
                  FROM aprobaciones p JOIN detalle_aprobacion da ON da.id = p.detalle_aprobacion_id
                  LEFT JOIN cambios c ON c.id = da.cambio_id LEFT JOIN saldos s ON s.id = da.saldo_id
                  JOIN grupos g ON g.id = COALESCE(da.grupo_id, c.grupo_id, s.grupo_id)) THEN
    RAISE EXCEPTION '026: las aprobaciones no quedaron iguales';
  END IF;
  IF (SELECT count(*) FROM _m026_datos) <> (SELECT count(*) FROM v_excel_datos)
     OR EXISTS (SELECT * FROM _m026_datos EXCEPT ALL SELECT * FROM v_excel_datos) THEN
    RAISE EXCEPTION '026: v_excel_datos no devuelve lo mismo que antes';
  END IF;
  IF (SELECT count(*) FROM _m026_rdt) <> (SELECT count(*) FROM v_excel_rdt)
     OR EXISTS (SELECT * FROM _m026_rdt EXCEPT ALL SELECT * FROM v_excel_rdt) THEN
    RAISE EXCEPTION '026: v_excel_rdt no devuelve lo mismo que antes';
  END IF;
END $$;
