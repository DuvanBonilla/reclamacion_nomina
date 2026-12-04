-- Nuevo permiso «gestionar_coordinadores»: administrar la lista de coordinadores sin gestionar usuarios (rol Costos).
ALTER TABLE usuario_permisos DROP CONSTRAINT IF EXISTS usuario_permisos_permiso_ck;
ALTER TABLE usuario_permisos ADD CONSTRAINT usuario_permisos_permiso_ck
  CHECK (permiso IN ('registrar_cambio', 'registrar_faltante', 'registrar_sobrante',
                     'registrar_cambio_valor', 'registrar_pagar_valor', 'registrar_servicios_pagar',
                     'aprobar_costos', 'aprobar_nomina',
                     'editar', 'eliminar', 'reabrir', 'exportar', 'gestionar_usuarios', 'gestionar_coordinadores'));

-- Quien ya administra usuarios (Administrador) y los usuarios con rol Costos reciben el permiso.
INSERT INTO usuario_permisos (usuario_id, permiso)
SELECT DISTINCT up.usuario_id, 'gestionar_coordinadores' FROM usuario_permisos up WHERE up.permiso = 'gestionar_usuarios'
ON CONFLICT DO NOTHING;
INSERT INTO usuario_permisos (usuario_id, permiso)
SELECT u.id, 'gestionar_coordinadores' FROM usuarios u WHERE u.rol = 'costos'
ON CONFLICT DO NOTHING;
