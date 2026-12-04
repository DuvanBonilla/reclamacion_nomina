-- 001 · Esquema inicial de Novedades de nómina (PostgreSQL 17). Versión mínima.
-- Una novedad es un grupo: un ID, un solo tipo, uno o varios servicios y varios trabajadores.
-- Servicios y trabajadores se consultan en la API de Cargoplanner (solo lectura): no hay catálogo
-- local. La novedad guarda el código/cédula y el nombre que devolvió la API al registrarla.
-- La semana, las fechas y autores de aprobación, el tiempo de aprobación y los conteos del Excel
-- no se guardan: se calculan desde la fecha de la novedad y desde novedad_eventos.

-- ─── Zonas ───────────────────────────────────────────────────

CREATE TABLE zonas (
  id     smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre text NOT NULL UNIQUE
);

CREATE TABLE subzonas (
  id      smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  zona_id smallint NOT NULL REFERENCES zonas (id),
  nombre  text NOT NULL,
  UNIQUE (zona_id, nombre),
  UNIQUE (id, zona_id)              -- la subzona de una novedad debe pertenecer a su zona
);

-- ─── Usuarios y permisos ─────────────────────────────────────

-- El rol es la plantilla de permisos inicial. Solo el coordinador tiene zona;
-- los demás roles consultan todas. Las plantillas de cada rol viven en el código.
CREATE TABLE usuarios (
  id                 integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre             text NOT NULL,
  usuario            text NOT NULL,
  correo             text NOT NULL,
  clave_hash         text NOT NULL,                     -- nunca la clave en claro
  rol                text NOT NULL CHECK (rol IN ('administrador', 'coordinador', 'costos', 'nomina')),
  zona_id            smallint REFERENCES zonas (id),
  activo             boolean NOT NULL DEFAULT true,
  debe_cambiar_clave boolean NOT NULL DEFAULT true,
  CONSTRAINT usuarios_zona_solo_coordinador CHECK ((rol = 'coordinador') = (zona_id IS NOT NULL))
);
CREATE UNIQUE INDEX usuarios_usuario_uk ON usuarios (lower(usuario));
CREATE UNIQUE INDEX usuarios_correo_uk  ON usuarios (lower(correo));

CREATE TABLE usuario_permisos (
  usuario_id integer NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  permiso    text    NOT NULL CHECK (permiso IN (
               'registrar_cambio', 'registrar_faltante', 'registrar_sobrante',
               'aprobar_costos', 'aprobar_nomina',
               'editar', 'eliminar', 'reabrir', 'exportar', 'gestionar_usuarios')),
  PRIMARY KEY (usuario_id, permiso)
);

-- Sesiones de inicio de sesión (formato de connect-pg-simple).
CREATE TABLE sesiones (
  sid    varchar PRIMARY KEY,
  sess   json NOT NULL,
  expire timestamp(6) NOT NULL
);
CREATE INDEX sesiones_expire_ix ON sesiones (expire);

-- ─── Novedades (cada fila es un grupo) ──────────────────────

CREATE TABLE novedades (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo           text NOT NULL CHECK (tipo IN ('cambio', 'faltante', 'sobrante')),
  estado         text NOT NULL DEFAULT 'pendiente_costos'
                   CHECK (estado IN ('pendiente_costos', 'pendiente_nomina', 'completada', 'devuelta', 'anulada')),
  fecha_novedad  date NOT NULL,
  zona_id        smallint NOT NULL,
  subzona_id     smallint NOT NULL,
  coordinador_id integer  NOT NULL REFERENCES usuarios (id),
  registrado_por integer  NOT NULL REFERENCES usuarios (id),
  registrado_en  timestamptz NOT NULL DEFAULT now(),
  descripcion    text CHECK (char_length(descripcion) <= 500),
  copia_de       bigint REFERENCES novedades (id),      -- grupo creado a partir de otro
  UNIQUE (id, tipo),                                    -- los detalles exigen el tipo de su novedad
  FOREIGN KEY (subzona_id, zona_id) REFERENCES subzonas (id, zona_id),
  CONSTRAINT novedades_copia_distinta CHECK (copia_de IS NULL OR copia_de <> id)
);
CREATE INDEX novedades_estado_ix      ON novedades (estado);
CREATE INDEX novedades_fecha_ix       ON novedades (fecha_novedad DESC);
CREATE INDEX novedades_zona_ix        ON novedades (zona_id);
CREATE INDEX novedades_coordinador_ix ON novedades (coordinador_id);

CREATE TABLE novedad_servicios (
  novedad_id      bigint NOT NULL REFERENCES novedades (id) ON DELETE CASCADE,
  servicio_codigo text   NOT NULL,
  servicio_nombre text   NOT NULL,
  PRIMARY KEY (novedad_id, servicio_codigo)
);

-- Cada pareja saliente → entrante.
CREATE TABLE detalle_cambios (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  novedad_id      bigint NOT NULL,
  tipo            text   NOT NULL DEFAULT 'cambio' CHECK (tipo = 'cambio'),
  referencia      text   NOT NULL,                      -- R01, R02… generada
  servicio_codigo text   NOT NULL,
  saliente_codigo text   NOT NULL,                      -- código Overlord
  saliente_cedula text   NOT NULL CHECK (saliente_cedula ~ '^[0-9]{5,12}$'),
  saliente_nombre text   NOT NULL,
  entrante_codigo text   NOT NULL,
  entrante_cedula text   NOT NULL CHECK (entrante_cedula ~ '^[0-9]{5,12}$'),
  entrante_nombre text   NOT NULL,
  valor_trasladar numeric(14, 2) CHECK (valor_trasladar > 0),   -- opcional
  FOREIGN KEY (novedad_id, tipo) REFERENCES novedades (id, tipo) ON DELETE CASCADE,
  FOREIGN KEY (novedad_id, servicio_codigo) REFERENCES novedad_servicios (novedad_id, servicio_codigo),
  UNIQUE (novedad_id, referencia),
  CONSTRAINT detalle_cambios_personas_distintas CHECK (saliente_cedula <> entrante_cedula)
);

-- Cada trabajador de un saldo faltante (a pagar) o sobrante (a descontar).
CREATE TABLE detalle_saldos (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  novedad_id        bigint NOT NULL,
  tipo              text   NOT NULL CHECK (tipo IN ('faltante', 'sobrante')),
  servicio_codigo   text   NOT NULL,
  trabajador_codigo text   NOT NULL,
  trabajador_cedula text   NOT NULL CHECK (trabajador_cedula ~ '^[0-9]{5,12}$'),
  trabajador_nombre text   NOT NULL,
  unidad            text   NOT NULL CHECK (unidad IN ('Jornal', 'Hora', 'Caja', 'No aplica')),
  cantidad          numeric(10, 2),
  valor             numeric(14, 2) NOT NULL CHECK (valor > 0),     -- COP digitado, sin cálculo
  FOREIGN KEY (novedad_id, tipo) REFERENCES novedades (id, tipo) ON DELETE CASCADE,
  FOREIGN KEY (novedad_id, servicio_codigo) REFERENCES novedad_servicios (novedad_id, servicio_codigo),
  CONSTRAINT detalle_saldos_cantidad_por_unidad CHECK (
    (unidad = 'No aplica' AND cantidad IS NULL) OR (unidad <> 'No aplica' AND cantidad > 0))
);

-- Adjuntos: solo PDF y Excel (.xlsx), máximo 1 MB. El archivo vive en disco.
CREATE TABLE adjuntos (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  novedad_id   bigint NOT NULL REFERENCES novedades (id) ON DELETE CASCADE,
  nombre       text   NOT NULL CHECK (lower(nombre) ~ '\.(pdf|xlsx)$'),
  ruta         text   NOT NULL UNIQUE,
  tamano_bytes integer NOT NULL CHECK (tamano_bytes BETWEEN 1 AND 1048576)
);
CREATE INDEX adjuntos_novedad_ix ON adjuntos (novedad_id);

-- Historial. De aquí salen las fechas y los autores de aprobación, devolución y anulación.
CREATE TABLE novedad_eventos (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  novedad_id  bigint NOT NULL REFERENCES novedades (id) ON DELETE CASCADE,
  accion      text   NOT NULL CHECK (accion IN (
                'registrada', 'editada', 'aprobada_costos', 'aprobada_nomina',
                'devuelta_costos', 'devuelta_nomina', 'reenviada', 'anulada', 'reabierta')),
  usuario_id  integer NOT NULL REFERENCES usuarios (id),
  observacion text,
  creado_en   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT eventos_observacion_obligatoria CHECK (
    accion NOT IN ('devuelta_costos', 'devuelta_nomina', 'anulada', 'reabierta') OR coalesce(btrim(observacion), '') <> '')
);
CREATE INDEX novedad_eventos_novedad_ix ON novedad_eventos (novedad_id, creado_en);

-- El coordinador de una novedad debe tener rol coordinador y ser de la misma zona.
CREATE FUNCTION validar_coordinador() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM usuarios u
                 WHERE u.id = NEW.coordinador_id AND u.rol = 'coordinador' AND u.zona_id = NEW.zona_id) THEN
    RAISE EXCEPTION 'El coordinador % no pertenece a la zona % o no tiene rol coordinador', NEW.coordinador_id, NEW.zona_id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER novedades_coordinador BEFORE INSERT OR UPDATE OF coordinador_id, zona_id ON novedades
  FOR EACH ROW EXECUTE FUNCTION validar_coordinador();

-- ─── Vistas para el Excel ───────────────────────────────────

-- Fechas de cada etapa, tomadas del historial (la última vez que ocurrió cada acción).
CREATE VIEW v_novedad_fechas AS
SELECT novedad_id,
       max(creado_en) FILTER (WHERE accion = 'aprobada_costos') AS aprobada_costos_en,
       max(creado_en) FILTER (WHERE accion = 'aprobada_nomina') AS aprobada_nomina_en
FROM novedad_eventos GROUP BY novedad_id;

-- Hoja Datos: una fila por novedad.
CREATE VIEW v_excel_datos AS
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
JOIN usuarios c ON c.id = n.coordinador_id
LEFT JOIN v_novedad_fechas f ON f.novedad_id = n.id;

-- Hoja RDT: una fila por movimiento, unida a Datos por id_novedad; cada movimiento lleva su servicio.
CREATE VIEW v_excel_rdt AS
SELECT m.*, ns.servicio_nombre
FROM (
  SELECT d.novedad_id AS id_novedad, 'cambio' AS tipo, d.servicio_codigo, d.referencia,
         d.saliente_codigo, d.saliente_cedula, d.saliente_nombre,
         d.entrante_codigo, d.entrante_cedula, d.entrante_nombre,
         NULL::text AS trabajador_codigo, NULL::text AS trabajador_cedula, NULL::text AS trabajador_nombre,
         NULL::text AS unidad, NULL::numeric AS cantidad, d.valor_trasladar AS valor
  FROM detalle_cambios d
  UNION ALL
  SELECT d.novedad_id, d.tipo, d.servicio_codigo, NULL,
         NULL, NULL, NULL, NULL, NULL, NULL,
         d.trabajador_codigo, d.trabajador_cedula, d.trabajador_nombre,
         d.unidad, d.cantidad, d.valor
  FROM detalle_saldos d
) m
JOIN novedad_servicios ns ON ns.novedad_id = m.id_novedad AND ns.servicio_codigo = m.servicio_codigo;

-- ─── Datos base ─────────────────────────────────────────────

INSERT INTO zonas (nombre) VALUES ('Santa Marta'), ('Uniban Zungo'), ('Colonia');

INSERT INTO subzonas (zona_id, nombre)
SELECT z.id, s.nombre
FROM (VALUES
  ('Santa Marta', 'Patio Smitco'), ('Santa Marta', 'Patio Satelite'), ('Santa Marta', 'SPSM buque'),
  ('Santa Marta', 'Cuarto Frio'), ('Santa Marta', 'Smitco csf'),
  ('Uniban Zungo', 'Muelle 2'), ('Uniban Zungo', 'Patio Contenedores'), ('Uniban Zungo', 'Zona Aduanera'),
  ('Uniban Zungo', 'Carton Uniban'),
  ('Colonia', 'Banacol N1'), ('Colonia', 'Banacol N2')
) AS s (zona, nombre)
JOIN zonas z ON z.nombre = s.zona;
