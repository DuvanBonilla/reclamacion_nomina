-- Registro de actividad: accesos (entradas, intentos fallidos, salidas) y cambios sensibles de usuarios y coordinadores.
-- usuario_id puede ser NULL (intento con un usuario que no existe); usuario_texto conserva el nombre de acceso escrito o el del usuario al momento del evento.
CREATE TABLE IF NOT EXISTS actividad (
  id            bigserial PRIMARY KEY,
  fecha         timestamptz NOT NULL DEFAULT now(),
  usuario_id    integer REFERENCES usuarios(id) ON DELETE SET NULL,
  usuario_texto text NOT NULL,
  evento        text NOT NULL,
  detalle       text NOT NULL DEFAULT '',
  ip            text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS actividad_fecha_idx ON actividad (fecha DESC);
CREATE INDEX IF NOT EXISTS actividad_evento_idx ON actividad (evento, fecha DESC);
